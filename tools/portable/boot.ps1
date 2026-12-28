& {
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$oldEncoding=[Console]::OutputEncoding
$oldOpts=$env:NODE_OPTIONS
$oldPath=$env:NODE_PATH
$h='%%SHA256%%'
$url='%%URL%%'
$cache=[Environment]::GetFolderPath('LocalApplicationData')
if ($env:XDG_CACHE_HOME -match '^[A-Za-z]:[\\/]') { $cache=$env:XDG_CACHE_HOME }
$d=Join-Path $cache 'Atelier\%%VERSION%%'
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
  # Keep host discovery inline so an installed Node works without .ps1 execution.
  function Get-CodexRoots {
    # PowerShell bundled in the active Primary Runtime also identifies its root
    # when the sandbox has no access to the Appx module.
    if ($PSHOME -match '^([A-Za-z]:\\Program Files\\WindowsApps\\OpenAI\.CodexPrimaryRuntime\.[\w.-]+__3k8sg7r9htsxt)\\dependencies\\native\\powershell$') {
      $Matches[1]
    }
    try {
      $apps=Appx\Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime.*' -WarningAction SilentlyContinue -ErrorAction Stop
      foreach ($app in ($apps | Sort-Object { [version]$_.Version } -Descending)) {
        if ($app.PublisherId -eq '3k8sg7r9htsxt' -and $app.InstallLocation) { $app.InstallLocation }
      }
    } catch { }
    $profileRoot=[Environment]::GetFolderPath('UserProfile')
    if ($profileRoot) { Join-Path $profileRoot '.cache\codex-runtimes\codex-primary-runtime' }
  }
  function Test-AtelierNode($file) {
    if ($file -notmatch '^[A-Za-z]:[\\/]' -or ![IO.File]::Exists($file)) { return $false }
    try {
      $item=Get-Item -LiteralPath $file -Force
      $cwd=(Get-Location).ProviderPath.TrimEnd('\')+'\'
      if ($item.FullName.StartsWith($cwd,[StringComparison]::OrdinalIgnoreCase) -or
          $item.FullName -match '\\node_modules\\') { return $false }
      # A junction in any ancestor can move a seemingly safe path into a project.
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
      for ($part=$item.Directory; $part; $part=$part.Parent) {
        if ($part.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
      }
      $ok=& $file -e "const [a,b]=process.versions.node.split('.').map(Number);if(a>18||a===18&&b>=18)console.log('ok')" 2>$null
      return ($LASTEXITCODE -eq 0 -and $ok -ceq 'ok')
    } catch { return $false }
  }
  function Find-AtelierNode {
    if ($env:ATELIER_PORTABLE_NODE -ne '1') {
      foreach ($base in (Get-CodexRoots | Select-Object -Unique)) {
        foreach ($rel in @('dependencies\node\bin\node.exe','dependencies\bin\node.exe')) {
          $file=Join-Path $base $rel
          if (Test-AtelierNode $file) { return @{Path=$file; Source='codex'} }
        }
      }
      foreach ($base in @($env:ProgramFiles,${env:ProgramFiles(x86)})) {
        if (!$base) { continue }
        $file=Join-Path $base 'nodejs\node.exe'
        if (Test-AtelierNode $file) { return @{Path=$file; Source='system'} }
      }
    }
    & (Join-Path $w 'ensure-node.ps1') $d
  }
  $selection=Find-AtelierNode
  & $selection.Path (Join-Path $w 'start.cjs') $h $source $selection.Source
  if ($LASTEXITCODE) { throw 'Atelier verification failed' }
} finally {
  $env:NODE_OPTIONS=$oldOpts
  $env:NODE_PATH=$oldPath
  [Console]::OutputEncoding=$oldEncoding
  [IO.Directory]::Delete($w,$true)
}
}
