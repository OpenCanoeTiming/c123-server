# Smoke test of the Windows installer, run by the build-installer job of release.yml
# right after the installer is compiled. Six steps; the first failure fails the job.
#
#   1. install silently into a temporary directory
#   2. start it the way the Start Menu shortcut does (wscript.exe launcher.vbs), tray enabled
#   3. the routes answer within 60 s; onsite.log exists in the data dir; the installer file name, the name and version Windows
#      registered and the /api/discover version agree (scripts/installer-version.mjs); with C123_BUILD_CHANNEL set, the
#      file is a build of that channel
#   4. end the child process: the routes answer again within 30 s, with the same eventId
#   5. run the installer again over the running server: it finishes, no process of the old run
#      is left, and a new start serves again
#   6. uninstall silently: install dir and firewall rule are gone, the data dir is still there
#
# Logs for the artifact upload are copied to $LogDir (finally block).

[CmdletBinding()]
param(
  [string]$Installer = '',
  [string]$LogDir = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $Installer) {
  $found = Get-ChildItem (Join-Path $root 'installer\Output') -Filter 'c123-server-setup-*.exe' | Select-Object -First 1
  if (-not $found) { throw 'no installer found in installer\Output' }
  $Installer = $found.FullName
}
$temp = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP }
if (-not $LogDir) { $LogDir = Join-Path $temp 'smoke-logs' }
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$installDir = Join-Path $temp 'c123-smoke-install'
$dataDir = Join-Path $env:APPDATA 'c123-server\onsite'
$base = 'http://localhost:27123'
$firewallRule = 'C123 Server'
# The uninstall entry Inno Setup writes for AppId {B5C9F3E1-...} (installer/c123-server.iss); 64-bit install, admin.
$uninstallKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{B5C9F3E1-7A2D-4B5E-9F8C-1A3B4D5E6F7A}_is1'

function Step($n, $text) { Write-Host "::group::Step $n - $text"; Write-Host "STEP $n - $text" }
function EndStep { Write-Host '::endgroup::' }
function Fail($msg) { throw "SMOKE TEST FAILED: $msg" }

function Get-InstallProcesses {
  # Every process started from the install directory (supervisor, its child, anything else).
  # The fragment is matched case-insensitively against the command line, not a regex.
  Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -and $_.CommandLine.IndexOf($installDir, [StringComparison]::OrdinalIgnoreCase) -ge 0
  }
}
function Get-Supervisor { Get-InstallProcesses | Where-Object { $_.CommandLine -like '*dist\cli.js*' } | Select-Object -First 1 }
function Get-Child { Get-InstallProcesses | Where-Object { $_.CommandLine -like '*onsite\main.js*' } | Select-Object -First 1 }

function Stop-Install {
  # Supervisor first (else it restarts the child), then whatever is left.
  Get-Supervisor | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  Get-InstallProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Invoke-Setup($name, [string[]]$extra) {
  $log = Join-Path $LogDir "$name.log"
  $argv = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/DIR=`"$installDir`"", "/LOG=`"$log`"") + $extra
  $p = Start-Process -FilePath $Installer -ArgumentList $argv -PassThru
  if (-not $p.WaitForExit(240000)) { Stop-Process -Id $p.Id -Force; Fail "$name did not finish in 240 s" }
  if ($p.ExitCode -ne 0) { Fail "$name exited with $($p.ExitCode)" }
}

function Get-Json($path) {
  try { Invoke-RestMethod -Uri "$base$path" -TimeoutSec 3 } catch { $null }
}
function Wait-Serving($seconds, $notPid) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    $child = Get-Child
    if ($child -and $child.ProcessId -ne $notPid) {
      $d = Get-Json '/api/discover'
      if ($d -and $d.service -eq 'c123-server') { return $true }
    }
    Start-Sleep -Milliseconds 500
  }
  return $false
}
function Start-LikeShortcut {
  # What the Start Menu shortcut runs; no --no-tray, the runner has no desktop.
  Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wscript.exe') -ArgumentList "`"$(Join-Path $installDir 'launcher.vbs')`"" -WorkingDirectory $installDir
}
function Test-Firewall {
  & netsh.exe advfirewall firewall show rule name="$firewallRule" *> $null
  return ($LASTEXITCODE -eq 0)
}

try {
  # ---------------------------------------------------------------- 1
  Step 1 'install silently'
  Invoke-Setup 'installer-1' @()
  # runtime\LICENSE is the Node.js licence that must travel with node.exe; docs\ is the runbook, because the venue network has no internet
  foreach ($f in 'launcher.vbs', 'runtime\node.exe', 'runtime\LICENSE', 'app\dist\cli.js', 'README.txt', 'docs\RUNBOOK.md', 'docs\RUNBOOK.cs.md') {
    if (-not (Test-Path (Join-Path $installDir $f))) { Fail "$f missing after install" }
  }
  if (-not (Test-Firewall)) { Fail 'firewall rule missing after install' }
  EndStep

  # ---------------------------------------------------------------- 2
  Step 2 'start like the Start Menu shortcut'
  Start-LikeShortcut
  EndStep

  # ---------------------------------------------------------------- 3
  Step 3 'routes answer within 60 s'
  if (-not (Wait-Serving 60 0)) { Fail '/api/discover did not answer as c123-server within 60 s' }
  $root1 = Invoke-WebRequest -Uri "$base/" -UseBasicParsing -TimeoutSec 5
  if ($root1.StatusCode -ne 200 -or $root1.Content -notmatch '<html') { Fail '/ is not the admin page' }
  $css = Invoke-WebRequest -Uri "$base/admin-ui/vendor/timing.css" -UseBasicParsing -TimeoutSec 5
  if ($css.StatusCode -ne 200) { Fail '/admin-ui/vendor/timing.css is not 200' }
  $xml = Get-Json '/api/config/xml'
  if (-not $xml -or $xml.isWindows -ne $true) { Fail '/api/config/xml does not report isWindows: true' }
  if ($xml.mode -ne 'auto-offline') { Fail "/api/config/xml mode is '$($xml.mode)', not the default auto-offline" }
  if (-not (Test-Path (Join-Path $dataDir 'onsite.log'))) { Fail "onsite.log missing in $dataDir" }
  $entry = Get-ItemProperty -LiteralPath $uninstallKey -ErrorAction SilentlyContinue
  if (-not $entry) { Fail "no uninstall entry at $uninstallKey" }
  $discover = Get-Json '/api/discover'
  $checkArgs = @((Join-Path $root 'scripts\installer-version.mjs'), 'check',
    '--file', (Split-Path -Leaf $Installer),
    '--display-name', "$($entry.DisplayName)",
    '--display-version', "$($entry.DisplayVersion)",
    '--discover', "$($discover.version)")
  if ($env:C123_BUILD_CHANNEL) { $checkArgs += @('--channel', $env:C123_BUILD_CHANNEL) }
  & node @checkArgs
  if ($LASTEXITCODE -ne 0) { Fail 'installer file name, Windows entry and /api/discover disagree (see above)' }
  $event1 = (Get-Json '/api/events/current').event.eventId
  if (-not $event1) { Fail 'no eventId at /api/events/current' }
  Write-Host "eventId $event1"
  EndStep

  # ---------------------------------------------------------------- 4
  Step 4 'end the child; the supervisor brings it back'
  $child1 = Get-Child
  if (-not $child1) { Fail 'no child process found' }
  Stop-Process -Id $child1.ProcessId -Force
  if (-not (Wait-Serving 30 $child1.ProcessId)) { Fail 'routes did not answer again within 30 s after the child ended' }
  $event2 = (Get-Json '/api/events/current').event.eventId
  if ($event2 -ne $event1) { Fail "eventId changed from $event1 to $event2" }
  EndStep

  # ---------------------------------------------------------------- 5
  Step 5 'install again over the running server'
  $old = @(Get-InstallProcesses | ForEach-Object { $_.ProcessId })
  if ($old.Count -eq 0) { Fail 'no process of the running server found before the upgrade' }
  Invoke-Setup 'installer-2' @()
  Start-Sleep -Seconds 2
  $left = @(Get-InstallProcesses | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" })
  if ($left.Count -gt 0) { Fail ("processes of the old run are left after the upgrade:`n" + ($left -join "`n")) }
  if (Get-Json '/api/discover') { Fail 'the old server still answers after the upgrade' }
  Start-LikeShortcut
  if (-not (Wait-Serving 60 0)) { Fail 'the upgraded server did not serve within 60 s' }
  EndStep

  # ---------------------------------------------------------------- 6
  Step 6 'uninstall silently'
  Stop-Install
  Start-Sleep -Seconds 2
  $unins = Join-Path $installDir 'unins000.exe'
  if (-not (Test-Path $unins)) { Fail 'unins000.exe missing' }
  $u = Start-Process -FilePath $unins -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=`"$(Join-Path $LogDir 'uninstall.log')`"") -PassThru
  if (-not $u.WaitForExit(240000)) { Stop-Process -Id $u.Id -Force; Fail 'uninstall did not finish in 240 s' }
  if ($u.ExitCode -ne 0) { Fail "uninstall exited with $($u.ExitCode)" }
  # the uninstaller removes its own files through a helper process; give it a moment
  $deadline = (Get-Date).AddSeconds(30)
  while ((Test-Path $installDir) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (Test-Path $installDir) { Fail "install directory still exists: $((Get-ChildItem $installDir -Recurse -Name | Select-Object -First 10) -join ', ')" }
  if (Test-Firewall) { Fail 'firewall rule still exists after uninstall' }
  if (-not (Test-Path (Join-Path $dataDir 'onsite.log'))) { Fail 'data dir was touched by uninstall' }
  EndStep

  Write-Host 'SMOKE TEST PASSED'
  # a native command above (netsh) leaves its exit code behind; pwsh would hand it to the job
  $global:LASTEXITCODE = 0
}
finally {
  Stop-Install
  foreach ($n in 'onsite.log', 'supervisor.log') {
    $src = Join-Path $dataDir $n
    if (Test-Path $src) { Copy-Item $src (Join-Path $LogDir $n) -Force }
  }
}
