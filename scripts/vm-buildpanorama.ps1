# scripts/vm-buildpanorama.ps1 -- compile the Panorama UI (layout/styles/scripts)
# from content/ into the game/ tree's *.vxml_c / *.vcss_c / *.vjs_c.
#
# WHY THIS EXISTS: a normally-launched (non -tools) addon serves COMPILED
# panorama from game/dota_addons/<addon>/panorama/*.v*_c. scripts/sync-mac.sh
# copies the raw content/panorama SOURCE into the Mac addon, but Dota never
# reads that at runtime -- so every Mac-side Panorama edit (shop panel, kit
# card, camera clamp, css) stayed invisible until this compile ran (root cause
# of the 2026-07-08 "hotkeys/shop panel still stale" report). Panorama is
# compiled on the VM exactly like the map vpk; the fresh game/panorama is then
# pulled back into the Mac live addon.
#
# Runs headless over SSH. Assumes content/dota_addons/<addon> is junctioned to
# the repo content/ (scripts/vm-link.ps1).
param(
  [string]$Dota  = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon = "archer_wars"
)
# Continue, not Stop: native resourcecompiler stderr lines (via 2>&1) wrap as
# terminating NativeCommandError under Stop and abort before the exit-code gate.
$ErrorActionPreference = "Continue"
$win64  = Join-Path $Dota "game\bin\win64"
$result = "C:\aw-buildpanorama-result.txt"
$content = Join-Path $Dota "content\dota_addons\$Addon"
$gamePan = Join-Path $Dota "game\dota_addons\$Addon\panorama"
"buildpanorama start $(Get-Date -Format o)" | Out-File $result -Encoding utf8

$rc = Join-Path $win64 "resourcecompiler.exe"
# -r RECURSES the panorama subtree (layout/styles/scripts) and compiles every
# .xml/.css/.js -> .vxml_c/.vcss_c/.vjs_c. Without -r, "-i panorama\*" only
# matches the 4 subdirs and compiles NOTHING (0 compiled); "-i addonroot\*"
# likewise skips panels. -r is the only invocation that actually rebuilds the
# panels. (The stray panorama\images\...\tstl.png logs a non-fatal "Failed to
# find compiler" and does not flip the exit code.)
& $rc -r -i "$content\panorama\*" 2>&1 |
  Select-Object -Last 25 | Add-Content $result
if ($LASTEXITCODE -ne 0) { "resourcecompiler EXIT=$LASTEXITCODE" | Add-Content $result; throw "panorama compile failed" }

# Inventory the freshly compiled panels so the puller can confirm kitCard +
# cameraClamp are now present (they were absent in the stale build).
Get-ChildItem "$gamePan\scripts\custom_game\*.vjs_c" |
  ForEach-Object { "vjs_c: $($_.Name) $($_.LastWriteTime)" } | Add-Content $result
"buildpanorama done $(Get-Date -Format o)" | Add-Content $result
Get-Content $result
