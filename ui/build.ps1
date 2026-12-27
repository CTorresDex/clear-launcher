# Build the Windows UI only. No changes to the Rust project or its configuration.
param([string]$SdkPath, [string]$BundleDirectory)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$version='1.0.4443.33'
if (!$SdkPath) {
    $SdkPath = Join-Path $PSScriptRoot ".sdk\$version"
    if (!(Test-Path "$SdkPath\lib\net462\Microsoft.Web.WebView2.Core.dll")) {
        [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
        New-Item -ItemType Directory -Path $SdkPath -Force | Out-Null
        $zip="$SdkPath\webview.zip"
        Invoke-WebRequest -UseBasicParsing "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $zip
        if ((Get-FileHash $zip).Hash -ne "A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B") { throw 'Invalid WebView2 SDK hash' }
        Expand-Archive $zip -DestinationPath $SdkPath -Force
    }
}
$out = 'bin'
$flags = @()
if ($BundleDirectory) {
    $out = $BundleDirectory
    $flags += '/define:BUNDLED'
}
New-Item -ItemType Directory -Path $out -Force | Out-Null
foreach ($file in @('lib\net462\Microsoft.Web.WebView2.Core.dll','lib\net462\Microsoft.Web.WebView2.WinForms.dll','runtimes\win-x64\native\WebView2Loader.dll','LICENSE.txt','NOTICE.txt')) {
    Copy-Item (Join-Path $SdkPath $file) $out -Force
}
$flags += @('/nologo','/target:winexe','/platform:x64','/optimize+','/win32icon:clear.ico',
    "/out:$out\Clear Launcher.exe", '/r:System.Web.Extensions.dll',
    "/r:$out\Microsoft.Web.WebView2.Core.dll", "/r:$out\Microsoft.Web.WebView2.WinForms.dll")
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags Window.cs
if($LASTEXITCODE){ throw "Compilation failed" }
