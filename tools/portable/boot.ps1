& {
$ErrorActionPreference='Stop'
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
  $a=Join-Path $d "$h.tar.gz"
  $source='cache'
  if (!(Test-Path -LiteralPath $a)) {
    $source='download'
    $tmp=Join-Path $w 'data'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tmp -MaximumRedirection 0 -TimeoutSec 90
    if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $h) { throw 'Atelier download SHA256 mismatch' }
    try { [IO.File]::Move($tmp,$a) } catch { if (![IO.File]::Exists($a)) { throw } }
  }
  if ((Get-FileHash -LiteralPath $a -Algorithm SHA256).Hash -ne $h) { throw "Atelier cache SHA256 mismatch: $a" }
  & "$env:SystemRoot\System32\tar.exe" -xzf $a -C $w
  if ($LASTEXITCODE) { throw 'Atelier unpack failed' }
  $n=& (Join-Path $w 'ensure-node.ps1') $d
  & $n (Join-Path $w 'start.cjs') $h $source
  if ($LASTEXITCODE) { throw 'Atelier verification failed' }
} finally { [IO.Directory]::Delete($w,$true) }
}
