$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
$env:PYTHONNOUSERSITE='1'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:PYTHONPATH=$null
$python=Join-Path $root '.venv\Scripts\python.exe'
foreach($line in Get-Content -LiteralPath '.env.example'){
    if($line -match '^(\w+)=(.*)$'){
        $name=$Matches[1]
        $value=$Matches[2]
        if(Test-Path .env){
            foreach($local in Get-Content -LiteralPath .env){
                if($local -match "^$name=(.+)$"){$value=$Matches[1]}
            }
        }
        if(![Environment]::GetEnvironmentVariable($name)){[Environment]::SetEnvironmentVariable($name,$value)}
    }
}
function Resolve-LocalDir([string]$path){
    if([IO.Path]::IsPathRooted($path)){return $path}
    return Join-Path $root $path
}
$outDir=Resolve-LocalDir $env:MRI_OUTPUT_DIR
function Invoke-Checked([string]$exe,[string[]]$parameters){
    & $exe @parameters
    if($LASTEXITCODE -ne 0){throw "$exe failed with exit code $LASTEXITCODE"}
}
function Test-Weights {
    $hashes=Get-Content docs/baseline.json -Raw|ConvertFrom-Json
    foreach($item in $hashes.psobject.Properties){
        $file=Join-Path $root $item.Name
        if($item.Name.StartsWith('checkpoints/')){$file=Join-Path (Resolve-LocalDir $env:MRI_CHECKPOINT_DIR) $item.Name.Substring(12)}
        if($item.Name.StartsWith('configs/')){$file=Join-Path (Resolve-LocalDir $env:MRI_CONFIG_DIR) $item.Name.Substring(8)}
        if(!(Test-Path -LiteralPath $file -PathType Leaf)){throw "Missing $file. See docs/CHECKPOINTS.md"}
        if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $item.Value){throw "SHA-256 mismatch for $file"}
        Write-Host "Verified $($item.Name)"
    }
}
function Initialize-Node {
    if(Test-Path '.tools/node/bin/node.exe'){
        $script:node=(Resolve-Path '.tools/node/bin/node.exe').Path
        $script:npm=(Resolve-Path '.tools/npm/bin/npm-cli.js').Path
    }else{
        $script:node=(Get-Command node.exe -ErrorAction Stop).Source
        $script:npm=$null
        if(!(Get-Command npm.cmd -ErrorAction SilentlyContinue)){throw 'Install Node 24 with npm 11 or run setup.ps1 -LocalNode'}
    }
    $env:Path="$(Split-Path $script:node);$env:Path"
}
function Invoke-Npm([string[]]$parameters){
    if($npm){Invoke-Checked $node (@($npm)+$parameters)}else{Invoke-Checked 'npm.cmd' $parameters}
}
