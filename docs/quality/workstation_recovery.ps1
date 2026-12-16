# Exercise the actual server and supervisor with an empty isolated DB and no market credentials.
# Run from PowerShell 7. Evidence stays under the ignored data/ directory.
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot\..\..").Path
$case=Join-Path $root ('data\.runtime test '+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $case | Out-Null
Write-Output "Test directory $case"
$socket=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$socket.Start()
$port=$socket.LocalEndpoint.Port
$socket.Stop()
if ($port -eq 3014) { throw 'Refusing to run on workstation port' }
$ctl=Join-Path $case 'workstation.ps1'
$source=Get-Content -LiteralPath "$root\workstation.ps1" -Raw
$source=$source.Replace('InvestmentOS-V4\deepseek.xml','InvestmentOS-V4\unused-ds-test.xml').Replace('$port=3014',"`$port=$port").Replace('InvestmentOS-V4\ts.xml','InvestmentOS-V4\unused-test.xml')
if ($source.Contains('$port=3014') -or !$source.Contains("`$port=$port")) { throw 'Wrong port' }
Set-Content -LiteralPath $ctl -Value $source -Encoding utf8
foreach ($name in 'server.ts','package.json','tsconfig.json','src','dist') { Copy-Item -LiteralPath (Join-Path $root $name) -Destination $case -Recurse }
$base="http://127.0.0.1:$port"
function Test-Ready {
  $status=Invoke-RestMethod "$base/api/system/status" -TimeoutSec 4 -NoProxy
  if ($status.projectName -ne 'Investment OS' -or $status.tradingAuthorization.status -ne 'DISABLED' -or $status.tushareConfigured -or $status.deepseekConfigured) { throw 'Unexpected response' }
  if ((Invoke-WebRequest "$base/" -TimeoutSec 4 -NoProxy).Content -notmatch 'id="root"') { throw 'Missing frontend' }
}
$prior=@{}
foreach ($key in 'TUSHARE_TOKEN','DEEPSEEK_API_KEY','NODE_ENV') { $prior[$key]=[Environment]::GetEnvironmentVariable($key); [Environment]::SetEnvironmentVariable($key,$null) }
$env:NODE_ENV='production'
try {
  & $ctl start
  Test-Ready
  $server=[int](Get-Content -LiteralPath "$case\data\workstation.pid" -Raw)
  $watch=[int](Get-Content -LiteralPath "$case\data\workstation-watch.pid" -Raw)
  & $ctl start
  if ($server -ne [int](Get-Content "$case\data\workstation.pid") -or $watch -ne [int](Get-Content "$case\data\workstation-watch.pid")) { throw 'Duplicate start' }
  $node=Get-CimInstance Win32_Process -Filter "ProcessId=$server"
  if ($node.Name -ne 'node.exe' -or !$node.CommandLine.EndsWith(" --import tsx `"$case\server.ts`"")) { throw 'Not isolated server' }
  $elapsed=[Diagnostics.Stopwatch]::StartNew()
  Stop-Process -Id $server -ErrorAction Stop
  do {
    Start-Sleep -Milliseconds 500
    $newId=[int](Get-Content "$case\data\workstation.pid")
    if ($newId -ne $server) { try { Test-Ready; break } catch {} }
    if ($elapsed.Elapsed.TotalSeconds -ge 45) { throw 'Server did not recover' }
  } while ($true)
  Write-Output "Recovered $server -> $newId in $($elapsed.Elapsed.TotalSeconds) s"
  & $ctl status
  & $ctl restart
  Test-Ready
  if ($newId -eq [int](Get-Content "$case\data\workstation.pid")) { throw 'Restart failed' }
} finally {
  foreach ($key in $prior.Keys) { [Environment]::SetEnvironmentVariable($key,$prior[$key]) }
  & $ctl stop
}
Start-Sleep -Seconds 16
if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains $port) { throw 'Restarted after stop' }
if ((& $ctl status) -ne 'Stopped (watch=off)') { throw 'Watch survived stop' }
Write-Output 'PASS start / duplicate start / recovery / restart / intentional stop'
