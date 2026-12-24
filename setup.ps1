param([ValidateSet('cpu','cu132')]$Build='cpu',[switch]$LocalNode,[string]$CacheDir)
. "$PSScriptRoot\scripts\common.ps1"
Test-Weights
if($CacheDir){$CacheDir=(Resolve-Path $CacheDir).Path}
if(!(Test-Path $python)){
    if(Get-Command py.exe -ErrorAction SilentlyContinue){$launcher='py.exe';$prefix=@('-3.11')}
    else{$launcher='python.exe';$prefix=@()}
    Invoke-Checked $launcher ($prefix+@('-c','import sys; assert sys.version_info[:2]==(3,11) and sys.maxsize>2**32, "Install 64-bit Python 3.11"'))
    Invoke-Checked $launcher ($prefix+@('-m','venv','.venv'))
}
Invoke-Checked $python @('-c','import sys; print(sys.version); assert sys.version_info[:2]==(3,11) and sys.prefix!=sys.base_prefix')
if($LocalNode){
    function Install-Tool($name,$uri,$hash){
        $dir=".tools/$name"
        if(Test-Path "$dir/package.json"){return}
        New-Item -Type Directory -Force $dir|Out-Null
        $archive=".tools/$name.tgz"
        if($CacheDir){$archive=Join-Path $CacheDir "$name.tgz"}
        elseif(!(Test-Path $archive)){Invoke-WebRequest -UseBasicParsing $uri -OutFile $archive}
        if((Get-FileHash $archive).Hash -ne $hash){throw "Unverified $name archive"}
        Invoke-Checked 'tar.exe' @('-xzf',$archive,'--strip-components=1','-C',$dir)
    }
    Install-Tool node 'https://registry.npmjs.org/node-win-x64/-/node-win-x64-24.24.0.tgz' '63D831A5FFF0B793B459B5ABCFAA7AB58D36956630AE0674D2A58012A70BA7F1'
    Install-Tool npm 'https://registry.npmjs.org/npm/-/npm-11.11.0.tgz' 'CBCF4CC03148CCDB586A8BF2093C952F093FB43D5CBC97593C98B67EF8C003B0'
}
Initialize-Node
Invoke-Checked $node @('-e','if(process.versions.node.split(".")[0]!="24") throw Error("Use Node 24"); console.log(process.version)')
$nv=Invoke-Npm @('--version')
if($nv -notmatch '^11\.'){throw 'Use npm 11'}
Write-Host "npm $nv"
$install=@('-m','pip','install','--disable-pip-version-check','--only-binary=:all:')
if($CacheDir){$install+=@('--no-index','--find-links',$CacheDir)}
$flavor=@("torch==2.14.1+$Build","torchvision==0.29.1+$Build")
if(!$CacheDir){Invoke-Checked $python ($install+@('--no-deps','--index-url',"https://download.pytorch.org/whl/$Build")+$flavor)}
Invoke-Checked $python ($install+@('-r','requirements.txt')+$flavor)
Invoke-Checked $python @('-m','pip','check')
Invoke-Checked $python @('-c',"import torch,torchvision; print(torch.__version__,torchvision.__version__,'CUDA available',torch.cuda.is_available()); assert '$Build'=='cpu' or torch.cuda.is_available(),'Check GPU driver or select -Build cpu'")
Push-Location frontend
try{Invoke-Npm @('ci','--prefer-offline','--no-audit','--no-fund')}finally{Pop-Location}
Write-Host 'Setup complete. Run .\verify.ps1 then .\start.ps1.'

