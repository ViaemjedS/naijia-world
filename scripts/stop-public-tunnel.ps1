$Root = Split-Path -Parent $PSScriptRoot
$Runtime = Join-Path $Root '.runtime'
$pidPath = Join-Path $Runtime 'tunnel.pid'
if (Test-Path -LiteralPath $pidPath) {
  $tunnelPid = [int](Get-Content -LiteralPath $pidPath -ErrorAction SilentlyContinue)
  if ($tunnelPid -gt 0) {
    $process = Get-Process -Id $tunnelPid -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'ssh') {
      Stop-Process -Id $tunnelPid -Force
      Write-Host "Stopped public tunnel process $tunnelPid."
    }
  }
}
