param([switch]$Live,[int]$ApiPort,[int]$UiPort)
. "$PSScriptRoot\scripts\common.ps1"
if($ApiPort){$env:VITE_API_BASE_URL="http://127.0.0.1:$ApiPort"}
if($UiPort){$env:MRI_UI_PORT="$UiPort"}
Test-Weights
if(!(Test-Path $python)){throw 'Run setup.ps1 first.'}
Initialize-Node
Invoke-Checked $python @('-m','pip','check')
Invoke-Checked $python @('-m','scripts.check')
Invoke-Checked $python @('-m','unittest','discover','-s','backend/tests')
Push-Location frontend
try{
    Invoke-Npm @('run','lint')
    Invoke-Npm @('test')
    Invoke-Npm @('run','build')
}finally{Pop-Location}
if($Live){
    $env:UI_URL="http://localhost:$env:MRI_UI_PORT"
    $env:MRI_OUTPUT_DIR=$outDir
    Invoke-Checked $python @('-m','backend.tests.test_dicom')
    Invoke-Checked $python @('-m','scripts.smoke')
    Invoke-Checked $node @('tests/dicom.cjs')
    Invoke-Checked $node @('tests/segmentation.cjs')
}
Write-Host 'Verification passed.'
