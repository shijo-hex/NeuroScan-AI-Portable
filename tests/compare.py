"""Compare local servers using explicitly provided, authorized validation JPEGs."""
import sys
import json
import hashlib
from pathlib import Path
from scripts.smoke import predict, TOL
from ensemble.validate_probabilities import OUTPUT_DIR

source, portable, *inputs=sys.argv[1:]
assert inputs
rows=[]
for item in inputs:
    data=Path(item).read_bytes()
    assert data.startswith(b"\xff\xd8")
    a,b=[predict(url,data,"image/jpeg") for url in (source,portable)]
    diffs=[max(abs(x-y) for x,y in zip(p,q)) for p,q in zip(a["vectors"],b["vectors"])]
    assert max(diffs)<=TOL and a["target"]==b["target"]
    rows.append(dict(sha256=hashlib.sha256(data).hexdigest(),max_abs_error=diffs,
                     identical_overlays=a["overlays"]==b["overlays"],target_matches=True))
OUTPUT_DIR.mkdir(parents=True,exist_ok=True)
with (OUTPUT_DIR/"comparison.json").open("x") as f:
    json.dump(dict(atol=TOL,rows=rows),f,indent=2)
print(len(rows),"validation comparisons passed")

