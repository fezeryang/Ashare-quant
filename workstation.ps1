# Windows local workstation. The supervisor owns no account or trading state.
param([ValidateSet('start','stop','restart','status','supervise','enable-autostart','disable-autostart','autostart-status')][string]$Action='start')
$ErrorActionPreference='Stop'
$port=3014
$url="http://127.0.0.1:$port"
$state=Join-Path $PSScriptRoot 'data'
$entry=Join-Path $PSScriptRoot 'server.ts'
$pidFile=Join-Path $state 'workstation.pid'
$log=Join-Path $state 'workstation-watch.log'
New-Item -ItemType Directory -Force -Path $state | Out-Null
$guardFile=Join-Path $state 'workstation-watch.pid'
$channel="Local\InvestmentOS-$port"
$stopEvent=[Threading.EventWaitHandle]::new($false,'ManualReset',"$channel-stop")

function Get-WorkstationProcess($file, $program, $arguments) {
  if (!(Test-Path -LiteralPath $file)) { return }
  $number=0
  if (![int]::TryParse([IO.File]::ReadAllText($file).Trim(),[ref]$number) -or $number -le 0) { return }
  $item=Get-CimInstance Win32_Process -Filter "ProcessId=$number"
  if ($item.Name -eq $program -and $item.CommandLine.EndsWith($arguments,[StringComparison]::OrdinalIgnoreCase)) { return $item }
}
function Get-ServerProcess { Get-WorkstationProcess $pidFile 'node.exe' " --import tsx `"$entry`"" }
$watchArgs="-NoProfile -NonInteractive -File `"$PSCommandPath`" supervise"
# A bundled shell may change its versioned WindowsApps path between sessions.
$ps7=Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
if (!(Test-Path -LiteralPath $ps7)) { $ps7=Join-Path $PSHOME 'pwsh.exe' }
function Get-WatchProcess { Get-WorkstationProcess $guardFile 'pwsh.exe' " $watchArgs" }
function Get-ServerHealth {
  try {
    $s=Invoke-RestMethod "$url/api/system/status" -TimeoutSec 4 -MaximumRedirection 0 -NoProxy
    if ($s.projectName -eq 'Investment OS' -and $s.operationMode -eq 'RESEARCH_AND_RISK_CONTROL' -and
        $s.tradingAuthorization.status -eq 'DISABLED' -and $null -ne $s.overviewMetrics.instrumentsCount) { return $s }
  } catch { return }
}
function Write-WatchLog($message) {
  Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) $message" -Encoding UTF8
}
function Start-ServerProcess {
  if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port) {
    throw 'Port in use'
  }
  $oldPort=$env:PORT
  $oldToken=$env:TUSHARE_TOKEN
  $oldDeepSeek=$env:DEEPSEEK_API_KEY
  $oldEndpoint=$env:DEEPSEEK_BASE_URL
  try {
    $credential=Join-Path $env:LOCALAPPDATA 'InvestmentOS-V4\ts.xml'
    if (!$oldToken -and (Test-Path -LiteralPath $credential)) {
      $env:TUSHARE_TOKEN=[System.Net.NetworkCredential]::new('',(Import-Clixml -LiteralPath $credential)).Password
    }
    $dsFile=Join-Path $env:LOCALAPPDATA 'InvestmentOS-V4\deepseek.xml'
    if (!$oldDeepSeek -and (Test-Path -LiteralPath $dsFile)) {
      $protectedKey=Import-Clixml -LiteralPath $dsFile
      try {
        $env:DEEPSEEK_API_KEY=[System.Net.NetworkCredential]::new('', $protectedKey).Password
        $env:DEEPSEEK_BASE_URL='https://api.deepseek.com'
      } finally { $protectedKey.Dispose() }
    }
    $env:PORT="$port"
    foreach ($file in 'workstation.log','workstation-errors.log') {
      $path=Join-Path $state $file
      if (Test-Path -LiteralPath $path) { Copy-Item -LiteralPath $path -Destination "$path.previous.log" -Force }
    }
    $node=Start-Process node -ArgumentList "--import tsx `"$entry`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput "$state\workstation.log" -RedirectStandardError "$state\workstation-errors.log"
    [IO.File]::WriteAllText($pidFile,"$($node.Id)")
    Write-WatchLog "started node=$($node.Id)"
  } finally {
    $env:TUSHARE_TOKEN=$oldToken; $env:PORT=$oldPort
    $env:DEEPSEEK_API_KEY=$oldDeepSeek; $env:DEEPSEEK_BASE_URL=$oldEndpoint
  }
}
function Watch-Workstation {
  $owner=[Threading.Mutex]::new($false,"$channel-owner")
  try { $locked=$owner.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked=$true }
  if (!$locked) { $owner.Dispose(); return }
  try {
    [IO.File]::WriteAllText($guardFile,"$PID")
    Write-WatchLog "watching pid=$PID"
    $delay=3
    $previous=''
    while (!$stopEvent.WaitOne(0)) {
      $wait=15
      try {
        $node=Get-ServerProcess
        if (!$node) {
          if ($stopEvent.WaitOne(0)) { break }
          Start-ServerProcess
          $current='starting'
          $wait=$delay
          $delay=[Math]::Min(120,$delay*2)
        } elseif (Get-ServerHealth) {
          $current="healthy node=$($node.ProcessId)"
          $delay=3
        } else {
          # An HTTP timeout alone must never kill a live process or interrupt SQLite writes.
          $current="degraded node=$($node.ProcessId)"
        }
      } catch {
        $current="retry $($_.Exception.GetType().Name)"
        $wait=$delay
        $delay=[Math]::Min(120,$delay*2)
      }
      if ($current -ne $previous) { Write-WatchLog $current; $previous=$current }
      if ($stopEvent.WaitOne(1000*$wait)) { break }
    }
    Write-WatchLog 'stopped'
  } finally { $owner.ReleaseMutex(); $owner.Dispose() }
}
function Show-Workstation {
  $service=Get-ServerProcess
  $watch=Get-WatchProcess
  $label=if ($watch) { "watch=$($watch.ProcessId)" } else { 'watch=off' }
  if (!$service) { Write-Output "Stopped ($label)"; return }
  $health=Get-ServerHealth
  if (!$health) { Write-Output "DEGRADED $url/ (PID $($service.ProcessId), $label)"; return }
  Write-Output "READY $url/ (PID $($service.ProcessId), $label, Tushare configured=$($health.tushareConfigured), DeepSeek configured=$($health.deepseekConfigured), trading=$($health.tradingAuthorization.status))"
}
# An ordinary current-user login shortcut. No elevated task, stored argument
# secrets or browser. A manual stop stays in effect until the next login.
if ($Action -in @('enable-autostart','disable-autostart','autostart-status')) {
  $shortcut=Join-Path ([Environment]::GetFolderPath('Startup')) 'Investment OS workstation.lnk'
  $target=$ps7
  $arguments="-NoProfile -NonInteractive -WindowStyle Hidden -File `"$PSCommandPath`" start"
  $shell=New-Object -ComObject WScript.Shell
  $link=$shell.CreateShortcut($shortcut)
  $appRoot=[regex]::Escape((Join-Path $env:ProgramFiles 'WindowsApps'))
  $legacy=$link.TargetPath -match ("^"+$appRoot+'\\OpenAI\.CodexPrimaryRuntime\.[\w.-]+__3k8sg7r9htsxt\\dependencies\\native\\powershell\\pwsh\.exe$') -and
    $link.WorkingDirectory -eq $PSScriptRoot -and $link.Description -eq 'Start the local Investment OS market data workstation'
  if ((Test-Path -LiteralPath $shortcut) -and ($link.Arguments -ne $arguments -or ($link.TargetPath -ne $target -and !$legacy))) {
    throw 'A different login shortcut already exists. No changes made.'
  }
  if ($Action -eq 'enable-autostart') {
    $link.TargetPath=$target
    $link.Arguments=$arguments
    $link.WorkingDirectory=$PSScriptRoot
    $link.Description='Start the local Investment OS market data workstation'
    $link.Save()
  } elseif ($Action -eq 'disable-autostart' -and (Test-Path -LiteralPath $shortcut)) {
    Remove-Item -LiteralPath $shortcut
  }
  $enabled=Test-Path -LiteralPath $shortcut
  Write-Output "Investment OS login startup enabled=$enabled"
  if ($enabled) {
    Write-Output "PowerShell target present=$(Test-Path -LiteralPath $link.TargetPath) preferred=$($link.TargetPath -eq $target)"
  }
  return
}
if ($Action -eq 'supervise') { Watch-Workstation; return }
if ($Action -eq 'status') { Show-Workstation; return }
$control=[Threading.Mutex]::new($false,"$channel-control")
try { $locked=$control.WaitOne(30000) } catch [Threading.AbandonedMutexException] { $locked=$true }
if (!$locked) { throw 'Workstation control busy' }
try {
  if ($Action -in @('stop','restart')) {
    $watch=Get-WatchProcess
    if ($watch) {
      [void]$stopEvent.Set()
      Wait-Process -Id $watch.ProcessId -Timeout 15 -ErrorAction SilentlyContinue
      if (Get-WatchProcess) { throw 'Watch has not stopped. No server action taken.' }
    }
    $service=Get-ServerProcess
    if ($service) {
      Stop-Process -Id $service.ProcessId
      Wait-Process -Id $service.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
      if (Get-ServerProcess) { throw 'Server has not stopped' }
    }
    if ($Action -eq 'stop') { Show-Workstation; return }
  }
  $service=Get-ServerProcess
  if (!$service -and [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port) {
    throw "Port $port is in use by an unmanaged process"
  }
  if (!(Get-WatchProcess)) {
    [void]$stopEvent.Reset()
    $watcher=Start-Process -FilePath $ps7 -ArgumentList $watchArgs -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardError "$state\workstation-watch-errors.log"
  }
  foreach ($i in 1..40) {
    if ($watcher -and $watcher.HasExited) { throw "Supervisor failed. Check $state\workstation-watch-errors.log" }
    if ((Get-WatchProcess) -and (Get-ServerProcess) -and (Get-ServerHealth)) { Show-Workstation; return }
    Start-Sleep -Milliseconds 500
  }
  throw "Readiness not confirmed. Check $log and run ./workstation.ps1 status before retrying."
} finally { $control.ReleaseMutex(); $control.Dispose(); $stopEvent.Dispose() }
