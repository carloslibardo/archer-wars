# Headless e2e smoke: compile addon resources, launch Dota in -tools mode with
# the bot harness engaged, let bots play the FFA loop, then scan the console log
# for script errors and the [E2E] win marker. Best autonomous approximation of a
# real playtest (no human in the client).
#
# Must run INSIDE the active console session (session 1) so the datacenter GPU
# initializes a DX11 device — drive it via a scheduled task with an Interactive
# principal, not directly over SSH (session 0 has no display head).
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$Kills     = 5,      # e2e win threshold override (bounded smoke run)
  [int]$LoadSeconds = 360   # GPU/asset warmup (~2min) + time for bots to reach $Kills
)
$ErrorActionPreference = "Continue"
$win64  = Join-Path $Dota "game\bin\win64"
$log    = Join-Path $Dota "game\dota\console.log"
$result = "C:\aw-smoke-result.txt"

"smoke start $(Get-Date -Format o)" | Out-File $result -Encoding utf8

# fresh console log
if (Test-Path $log) { Remove-Item $log -Force }

# 1) resource compile the addon (maps/particles/panorama)
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 10 | Out-String | Add-Content $result

# 2) launch tools mode, headless-rendered, auto-load the custom game with the
#    bot harness engaged and a bounded win threshold.
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-w","1280","-h","720",
  "+archer_wars_e2e","1","+archer_wars_e2e_kills","$Kills",
  "+dota_launch_custom_game","$Addon","$Addon"
)
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru
Start-Sleep -Seconds $LoadSeconds
"process alive at kill: $(-not $proc.HasExited)" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }

# 3) scan console log
if (Test-Path $log) {
  $lines = Get-Content $log
  "console.log lines: $($lines.Count)" | Add-Content $result

  "--- SCRIPT ERRORS ---" | Add-Content $result
  ($lines | Select-String -Pattern "Script Error|attempt to|nil value|stack traceback|ERROR_FILEOPEN" | ForEach-Object { $_.Line }) | Add-Content $result

  "--- E2E MARKERS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[E2E\]" | ForEach-Object { $_.Line }) | Add-Content $result

  "--- GAMERULES STATE ---" | Add-Content $result
  ($lines | Select-String -Pattern "entering state 'DOTA_GAMERULES" | ForEach-Object { $_.Line }) | Add-Content $result
} else {
  "NO console.log produced (launch may have failed)" | Add-Content $result
}
"smoke done $(Get-Date -Format o)" | Add-Content $result
