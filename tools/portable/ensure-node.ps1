# Returns one path on stdout. No administrator access or system PATH edits.
param([Parameter(Mandatory = $true, Position = 0)][string]$CacheRoot)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($CacheRoot -notmatch '^[A-Za-z]:[\\/]') { throw 'Expected an absolute local cache directory.' }
$current = (Get-Location).ProviderPath
$check = "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>18||a===18&&b>=18?0:1)"
foreach ($candidate in (Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue)) {
    $path = $candidate.Path
    if ([IO.Path]::GetDirectoryName($path) -eq $current) { continue }
    try {
        & $path -e $check > $null 2> $null
        if ($LASTEXITCODE -eq 0) { Write-Output $path; return }
    } catch { continue }
}

# Archive hashes from https://nodejs.org/dist/v22.24.0/SHASUMS256.txt.
# Each executable digest was computed from that verified archive.
$arch = $env:PROCESSOR_ARCHITEW6432
if (-not $arch) { $arch = $env:PROCESSOR_ARCHITECTURE }
switch ($arch) {
    'AMD64' {
        $base = 'node-v22.24.0-win-x64'
        $archiveHash = '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
        $binaryHash = 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825'
    }
    'ARM64' {
        $base = 'node-v22.24.0-win-arm64'
        $archiveHash = '05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61'
        $binaryHash = '9f698fb1ce34f5441dda74f36bc1cc3a8ccc0b602117db17fc6c96544d6ed0ac'
    }
    default { throw 'Install Node.js >=18.18 for this platform.' }
}
function Confirm-AtelierHash([string]$File, [string]$Expected) {
    $item = Get-Item -LiteralPath $File -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -ne $Expected) {
        throw 'Unsafe or modified Node.js file. Check the private cache.'
    }
}
$root = Get-Item -LiteralPath $CacheRoot -Force
if (!$root.PSIsContainer -or ($root.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected a private cache directory, not a link.'
}
$target = Join-Path $root.FullName "$base.exe"
if (!(Test-Path -LiteralPath $target)) {
    [Console]::Error.WriteLine("Fetching verified portable Node.js 22.24.0 ($arch)...")
    $stage = Join-Path $root.FullName ('.node.' + [Guid]::NewGuid().ToString('N'))
    $archive = Join-Path $stage 'node.zip'
    $exe = Join-Path $stage 'node.exe'
    $null = New-Item -ItemType Directory -Path $stage
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v22.24.0/$base.zip" -OutFile $archive -MaximumRedirection 0 -TimeoutSec 180
        Confirm-AtelierHash $archive $archiveHash
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($archive)
        try {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry("$base/node.exe"), $exe, $false)
        } finally { $zip.Dispose() }
        Confirm-AtelierHash $exe $binaryHash
        # Atomic same-volume move, refusing to replace an existing destination.
        try { [IO.File]::Move($exe, $target) }
        catch [IO.IOException] { if (!(Test-Path -LiteralPath $target)) { throw } }
    } finally {
        [IO.File]::Delete($archive)
        [IO.File]::Delete($exe)
        [IO.Directory]::Delete($stage)
    }
}
Confirm-AtelierHash $target $binaryHash
if ((& $target --version) -ne 'v22.24.0' -or $LASTEXITCODE -ne 0) {
    throw 'Portable Node.js is incompatible with this host.'
}
Write-Output $target
