import { useEffect, useState } from 'react'
import {
  Plus,
  UploadCloud,
  Trash2,
  RefreshCw,
  ScanLine,
  LoaderCircle,
  Info,
  Check,
  Split,
  FileText,
} from 'lucide-react'
import { type Scan, type Entry, type Info as ModelInfo } from './api'
import { categories, labels, pct, models, names } from './config'
import { Switch } from './ui/Switch'
import Viewer from './Viewer'
function usePreview(file?: File) {
  const [preview, setPreview] = useState<{ file: File; url: string }>()
  useEffect(() => {
    if (!file) {
      setPreview(undefined)
      return
    }
    const src = URL.createObjectURL(file)
    setPreview({ file, url: src })
    return () => URL.revokeObjectURL(src)
  }, [file])
  return preview && preview.file === file ? preview.url : ''
}
type Props = {
  entry?: Entry
  scan?: Scan
  error: string
  busy: boolean
  reading: boolean
  browse: () => void
  upload: (f: File) => void
  reset: () => void
  cancel: () => void
  analyze: () => void
  cam: boolean
  setCam: (v: boolean) => void
  device: string
  models?: ModelInfo
}
export function Workspace(p: Props) {
  const [drag, setDrag] = useState(false)
  const image = usePreview(p.scan?.file)
  const [pdf, setPdf] = useState(''),
    [why, setWhy] = useState('')
  const { entry, scan } = p
  async function download(e: Entry) {
    setPdf(e.result.request_id)
    setWhy('')
    try {
      const { report } = await import('./report')
      await report(e, image)
    } catch {
      setWhy('Could not generate the PDF. Please retry.')
    } finally {
      setPdf('')
    }
  }
  if (entry)
    return (
      <>
        <div className="between wrap">
          <h2>Research analysis result</h2>
          <div className="actions">
            <button onClick={p.reset}>
              <RefreshCw />
              Reset analysis
            </button>
            <button
              className="primary"
              disabled={!!pdf || !image}
              onClick={() => download(entry)}
            >
              <FileText />
              {pdf ? 'Preparing…' : 'Download PDF'}
            </button>
          </div>
        </div>
        {why && <p role="alert">{why}</p>}
        <Results entry={entry} />
        <Viewer key={entry.result.request_id} entry={entry} image={image} />
      </>
    )
  return (
    <section className="card upload">
      <h2>{scan ? 'Review MRI' : 'Upload a brain MRI'}</h2>
      <p>
        Use an original JPEG or PNG image. Uploads stay within this research
        session.
      </p>
      {scan ? (
        <>
          <div className="preview">
            <img src={image || undefined} alt="Original MRI preview" />
          </div>
          <div className="between wrap">
            <div className="filename">
              <strong>{scan.file.name}</strong>
              <small>
                {(scan.file.size / 1024).toFixed(1)} KB · {scan.width} ×{' '}
                {scan.height} px
              </small>
            </div>
            <div className="actions">
              <button onClick={p.browse}>
                <RefreshCw />
                Replace
              </button>
              <button onClick={p.reset}>
                <Trash2 />
                Remove
              </button>
            </div>
          </div>
        </>
      ) : (
        <button
          className={'drop ' + (drag ? 'drag' : '')}
          onClick={p.browse}
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            if (e.dataTransfer.files[0]) p.upload(e.dataTransfer.files[0])
          }}
        >
          <UploadCloud />
          <strong>
            {p.reading ? 'Checking image…' : 'Drop an MRI here or browse files'}
          </strong>
          <span>
            JPG, JPEG, PNG · Up to {(p.models?.max_bytes ?? 10485760) / 1048576}{' '}
            MiB
          </span>
          <small>RGB or 8-bit grayscale · Single frame</small>
        </button>
      )}
      {p.error && (
        <div role="alert" className="alert">
          {p.error}
        </div>
      )}
      <p className="notice">
        <Info />
        The classifier expects brain MRI images and cannot verify whether an
        upload is a brain MRI.
      </p>
      <div className="between wrap">
        <label className="inline-flex items-center gap-3">
          <Switch
            checked={p.cam}
            disabled={p.busy}
            onCheckedChange={p.setCam}
          />
          Include Grad-CAM
        </label>
        <div className="actions">
          {p.busy && <button onClick={p.cancel}>Cancel</button>}
          <button
            className="primary"
            disabled={!scan || !p.device || p.busy || p.reading}
            onClick={p.analyze}
          >
            {p.busy ? (
              <>
                <LoaderCircle className="animate-spin" />
                Analyzing…
              </>
            ) : (
              <>
                <ScanLine />
                Analyze MRI
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  )
}
function Results({ entry }: { entry: Entry }) {
  const a = entry.result,
    p = a.prediction
  return (
    <>
      <div className="dashgrid">
        <section className="card">
          <p>AI-predicted category · Model probability</p>
          <h2 className="result">
            {labels[p.class_name]} <span>{pct(p.confidence)}</span>
          </h2>
          {p.confidence >= 0.99995 && (
            <p>
              Scores near 1 are shown as &gt;99.99%. The model can still be
              wrong.
            </p>
          )}
          {categories.map((k) => (
            <div
              className={'prob ' + (p.class_name === k ? 'best' : '')}
              key={k}
            >
              <div className="between">
                {labels[k]}
                <b>{pct(p.probabilities[k])}</b>
              </div>
              <div className="track">
                <i style={{ width: 100 * p.probabilities[k] + '%' }} />
              </div>
            </div>
          ))}
        </section>
        <section className="card">
          <h2>Model comparison</h2>
          <p className="notice">
            {a.ensemble.models_agree ? (
              <>
                <Check />
                Models agree
              </>
            ) : (
              <>
                <Split />
                Models disagree
              </>
            )}
          </p>
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Prediction</th>
                <th>Probability</th>
              </tr>
            </thead>
            <tbody>
              {[...models, 'ensemble' as const].map((m) => {
                const v = m === 'ensemble' ? p : a.individual_models[m]
                return (
                  <tr key={m}>
                    <td>
                      {m === 'ensemble' ? 'Ensemble' : names[m]}
                      <small>
                        {m === 'ensemble' ? 'Weighted' : '50% weight'}
                      </small>
                    </td>
                    <td>{labels[v.class_name]}</td>
                    <td>{pct(v.confidence)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <small>
            {a.processing_time_ms.toFixed(1)} ms · Request {a.request_id}
          </small>
        </section>
      </div>
      <p>
        This score compares four categories for one image. It is not dataset
        accuracy or a measure of medical certainty.
      </p>
    </>
  )
}
export function Explanation({
  entry,
  start,
}: {
  entry?: Entry
  start: () => void
}) {
  const image = usePreview(entry?.scan.file)
  return (
    <>
      <section className="card prose">
        <h2>Understanding Grad-CAM</h2>
        <p>
          Grad-CAM highlights features that influence each network’s score for
          the ensemble prediction. Gradients weight the final convolutional
          features. The two maps are normalized separately, with padding removed
          before alignment to the original scan.
        </p>
        <p>
          Compare the highlighted regions even when the models disagree. There
          are no spatial reference annotations. A bright region cannot verify
          tumor location or outline.
        </p>
        <button onClick={start}>
          <Plus />
          New MRI Analysis
        </button>
      </section>
      {entry ? (
        <Viewer entry={entry} image={image} />
      ) : (
        <p>Run an analysis with Grad-CAM enabled to compare your scan here.</p>
      )}
    </>
  )
}
