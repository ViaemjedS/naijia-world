param(
  [int]$LocalPort = 4173
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Runtime = Join-Path $Root '.runtime'
New-Item -ItemType Directory -Force -Path $Runtime | Out-Null

function Test-LocalSite {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$LocalPort/api/health"
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

if (-not (Test-LocalSite)) {
  Write-Host 'Local server is not running. Starting node server.mjs ...'
  $serverLog = Join-Path $Runtime 'server.log'
  $serverErr = Join-Path $Runtime 'server.err.log'
  $server = Start-Process -FilePath 'node' -ArgumentList 'server.mjs' -WorkingDirectory $Root -WindowStyle Hidden -RedirectStandardOutput $serverLog -RedirectStandardError $serverErr -PassThru
  Set-Content -LiteralPath (Join-Path $Runtime 'server.pid') -Value $server.Id -Encoding ascii
  $ready = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 300
    if (Test-LocalSite) { $ready = $true; break }
  }
  if (-not $ready) { throw 'Local server failed to start. See .runtime/server.err.log' }
}

$pidPath = Join-Path $Runtime 'tunnel.pid'
if (Test-Path -LiteralPath $pidPath) {
  $oldPid = [int](Get-Content -LiteralPath $pidPath -ErrorAction SilentlyContinue)
  if ($oldPid -gt 0) {
    $old = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
    if ($old -and $old.ProcessName -eq 'ssh') { Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue }
  }
}

function Start-TunnelProvider {
  param(
    [string]$Name,
    [string[]]$SshArgs,
    [string]$UrlPattern,
    [int]$WaitSeconds = 25
  )

  $stdout = Join-Path $Runtime "$Name.out.log"
  $stderr = Join-Path $Runtime "$Name.err.log"
  Remove-Item -LiteralPath $stdout,$stderr -Force -ErrorAction SilentlyContinue
  $process = Start-Process -FilePath 'ssh.exe' -ArgumentList $SshArgs -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru

  for ($i = 0; $i -lt ($WaitSeconds * 2); $i++) {
    Start-Sleep -Milliseconds 500
    $text = ''
    if (Test-Path -LiteralPath $stdout) { $text += Get-Content -LiteralPath $stdout -Raw -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $stderr) { $text += Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue }
    $urls = @([regex]::Matches($text, $UrlPattern) | ForEach-Object { $_.Value.TrimEnd('.', ',', ')', ']') } | Select-Object -Unique)
    if ($urls.Count -gt 0) {
      return @{ Process = $process; Urls = $urls; Name = $Name; Logs = @($stdout, $stderr) }
    }
    if ($process.HasExited) { break }
  }

  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
  return $null
}

$common = @('-T', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=NUL', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=30', '-o', 'ExitOnForwardFailure=yes')

# localhost.run has been more reachable from mainland networks. Pinggy is the fallback.
$result = Start-TunnelProvider -Name 'localhostrun' -UrlPattern 'https://[a-z0-9-]+\.app\.lhr\.life' -SshArgs ($common + @('-R', "80:127.0.0.1:$LocalPort", 'localhost.run')) -WaitSeconds 60
if (-not $result) {
  $result = Start-TunnelProvider -Name 'pinggy' -UrlPattern 'https://[^\s]+' -SshArgs ($common + @('-p', '443', "-R0:127.0.0.1:$LocalPort", 'a.pinggy.io')) -WaitSeconds 30
}

if (-not $result) {
  throw 'Both free tunnels are temporarily unavailable. Retry later or deploy to Render/Cloudflare with an account.'
}

Set-Content -LiteralPath $pidPath -Value $result.Process.Id -Encoding ascii
$result.Urls | Set-Content -LiteralPath (Join-Path $Runtime 'public-urls.txt') -Encoding utf8
Write-Host ''
Write-Host "Public HTTPS URL created ($($result.Name)):"
$result.Urls | ForEach-Object { Write-Host "  $_" }
Write-Host ''
Write-Host 'Anonymous tunnels may be rate-limited, rotate domains, or expire. The URL stops when this PC sleeps or SSH closes.'
Write-Host 'Run this script again for a new URL. See DEPLOYMENT.md for a permanent cloud deployment.'
