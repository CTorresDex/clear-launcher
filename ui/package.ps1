# Build a portable ZIP and wrap the same ZIP in a single Windows GUI executable.
param([string]$SdkPath)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dist = Join-Path $PSScriptRoot '.release'
$target = 'x86_64-pc-windows-msvc'
$base = Join-Path $dist 'ClearLauncher-Windows-x64'
$stage = Join-Path $dist ([guid]::NewGuid().ToString('N'))
$originalFlags = $env:CARGO_ENCODED_RUSTFLAGS
try {
    # Do not leak account names or local checkout paths into panic messages.
    $flags = @('-C', 'target-feature=+crt-static', "--remap-path-prefix=$HOME=home",
        "--remap-path-prefix=$(Split-Path $PSScriptRoot)=clear-launcher")
    $env:CARGO_ENCODED_RUSTFLAGS = $flags -join [char]31
    cargo build --manifest-path ../build/Cargo.toml --target $target --target-dir "$dist/cargo" --features bundled --locked --release
    if ($LASTEXITCODE) { throw 'Could not compile the bundled CLI.' }
} finally {
    $env:CARGO_ENCODED_RUSTFLAGS = $originalFlags
}

& "$PSScriptRoot/build.ps1" -SdkPath $SdkPath -BundleDirectory $stage
Copy-Item -LiteralPath "$dist/cargo/$target/release/clear-launcher.exe" -Destination $stage
New-Item -ItemType Directory -Path "$stage/web/assets" | Out-Null
$assets = @('index.html','app.js','commands.js','art.js','icons.js','style.css',
    'assets/valley.png','assets/lucide-LICENSE.txt')
foreach ($file in $assets) {
    Copy-Item -LiteralPath "web/$file" -Destination "$stage/web/$file"
}
& "$stage/clear-launcher.exe" --help | Out-Null
if ($LASTEXITCODE) { throw 'The packaged CLI failed its startup check.' }

$zip = "$stage.zip"
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip)
Move-Item -LiteralPath $zip -Destination "$base.zip" -Force
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /platform:x64 /optimize+ /win32icon:clear.ico "/out:$base.exe" "/resource:$base.zip,app.zip" /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll Start.cs
if ($LASTEXITCODE) { throw 'Could not create the single-file launcher.' }
Get-FileHash -Algorithm SHA256 -LiteralPath "$base.exe","$base.zip" |
    ForEach-Object { $_.Hash.ToLowerInvariant() + '  ' + (Split-Path $_.Path -Leaf) } |
    Set-Content -Encoding ASCII -LiteralPath "$dist/SHA256SUMS.txt"
Get-Content "$dist/SHA256SUMS.txt"
