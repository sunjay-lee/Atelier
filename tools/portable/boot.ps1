& {
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$oldEncoding=[Console]::OutputEncoding
$oldOpts=$env:NODE_OPTIONS
$oldPath=$env:NODE_PATH
$h='%%SHA256%%'
$url='%%URL%%'
$d=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Atelier\%%VERSION%%'
$nonce=[Guid]::NewGuid().ToString('N')
try { $w=[IO.Directory]::CreateDirectory((Join-Path $d $nonce)).FullName }
catch {
  $d=Join-Path ([IO.Path]::GetTempPath()) 'Atelier\%%VERSION%%'
  $w=[IO.Directory]::CreateDirectory((Join-Path $d $nonce)).FullName
}
try {
  [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
  $env:NODE_OPTIONS=$null
  $env:NODE_PATH=$null
  $a=Join-Path $d "$h.tar.gz"
  $source='cache'
  if (!(Test-Path -LiteralPath $a)) {
    if ($env:ATELIER_OFFLINE -eq '1') { throw 'Atelier offline: runtime cache missing' }
    $source='download'
    $tmp=Join-Path $w 'data'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tmp -MaximumRedirection 0 -TimeoutSec 90
    if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $h) { throw 'Atelier download SHA256 mismatch' }
    try { [IO.File]::Move($tmp,$a) } catch { if (![IO.File]::Exists($a)) { throw } }
  }
  if ((Get-FileHash -LiteralPath $a -Algorithm SHA256).Hash -ne $h) { throw "Atelier cache SHA256 mismatch: $a" }
  Push-Location -LiteralPath $d
  try {
    & "$env:SystemRoot\System32\tar.exe" -xzf "$h.tar.gz" -C $nonce
    if ($LASTEXITCODE) { throw 'Atelier unpack failed' }
  } finally { Pop-Location }
  $n=$null
  foreach ($base in @($env:ProgramFiles,${env:ProgramFiles(x86)})) {
    if (!$base -or $env:ATELIER_PORTABLE_NODE -eq '1') { continue }
    $path=Join-Path $base 'nodejs\node.exe'
    if (![IO.File]::Exists($path)) { continue }
    $item=Get-Item -LiteralPath $path
    if (($item.Attributes -bor $item.Directory.Attributes) -band [IO.FileAttributes]::ReparsePoint) { continue }
    & $path -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>18||a===18&&b>=18?0:1)"
    if ($LASTEXITCODE -eq 0) { $n=$path; break }
  }
  if (!$n) { $n=& (Join-Path $w 'ensure-node.ps1') $d }
  & $n (Join-Path $w 'start.cjs') $h $source
  if ($LASTEXITCODE) { throw 'Atelier verification failed' }
} finally {
  $env:NODE_OPTIONS=$oldOpts
  $env:NODE_PATH=$oldPath
  [Console]::OutputEncoding=$oldEncoding
  [IO.Directory]::Delete($w,$true)
}
}
