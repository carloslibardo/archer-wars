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

# Visual evidence: capture a full-screen PNG every 20s while the game runs.
# Requires the interactive session (same reason the whole script does).
$shots = "C:\aw-shots"
New-Item -ItemType Directory -Force -Path $shots | Out-Null
Remove-Item "$shots\*.png" -Force -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  try {
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $bmp.Save((Join-Path $shots ("shot_{0:d3}s.png" -f $elapsed)))
    $gfx.Dispose(); $bmp.Dispose()
  } catch { "screenshot failed at ${elapsed}s: $_" | Add-Content $result }
}
"screenshots: $((Get-ChildItem $shots -Filter *.png).Count)" | Add-Content $result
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

  "--- PROGRESSION ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[PROG\]" | ForEach-Object { $_.Line }) | Add-Content $result

  "--- CLASS SELECT ---" | Add-Content $result
  ($lines | Select-String -Pattern "ClassSelect:" | ForEach-Object { $_.Line }) | Add-Content $result

  "--- GAMERULES STATE ---" | Add-Content $result
  ($lines | Select-String -Pattern "entering state 'DOTA_GAMERULES" | ForEach-Object { $_.Line }) | Add-Content $result
} else {
  "NO console.log produced (launch may have failed)" | Add-Content $result
}
"smoke done $(Get-Date -Format o)" | Add-Content $result
