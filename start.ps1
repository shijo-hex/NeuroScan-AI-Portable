param([int]$ApiPort,[int]$UiPort,[ValidateSet('auto','cuda','cpu')]$Device)
. "$PSScriptRoot\scripts\common.ps1"
if(!(Test-Path $python) -or !(Test-Path frontend/node_modules/vite/bin/vite.js)){throw 'Run setup.ps1 first. See README.md.'}
Initialize-Node
if($ApiPort){$env:VITE_API_BASE_URL="http://127.0.0.1:$ApiPort"}
if($UiPort){$env:MRI_UI_PORT="$UiPort"}
if($Device){$env:MRI_DEVICE=$Device}
Invoke-Checked $python @('-u','-m','scripts.serve',$node)
