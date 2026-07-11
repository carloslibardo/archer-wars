# Interactive PLAY launcher (spec 002 follow-up): boots Archer Wars into a
# real, playable custom-game lobby with cheats + full console logging so a
# human can drive it by hand — buy items, fuse the elemental bows, cast W/R,
# shoot a dummy — instead of trusting an auto-recorded showcase.
#
# UNLIKE the record targets (vm-showcase/qgate/match.ps1) this does NOT record,
# does NOT set the e2e/showcase convars, and does NOT kill the process on a
# timer. It launches and returns; the game stays up for you to play over RDP.
#
# Run it INSIDE the interactive desktop session (RDP in first, then run this
# from a PowerShell window) so the GPU-rendered client has a display.
#
#   powershell -ExecutionPolicy Bypass -File C:\aw\vm-play.ps1
#
# Cheats are on (+sv_cheats 1). In-game:
#   - open the console with `~` (backtick)
#   - type  -gold          in all-chat (Enter, type, Enter) for 20000 gold
#            -gold 100000   for a custom amount
#   - buy the 3 elemental bows (Phoenix/Jotnar/Raiju) inside a gold ring; they
#     auto-fuse into the Elemental Bow. Shoot a bot to see burning/frost/
#     lightning arrows land. Cast Shadow's Hook (W) / Grapple Volley (R) at a bot.
#   - `dota_bot_populate` in console adds fill bots to shoot at, if you want more.
#
# Full logs: -condebug writes game\dota\console.log (fresh each launch via
# -conclearlog). Tail it from another shell:  Get-Content <log> -Wait -Tail 50
param(
  [string]$Dota  = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon = "archer_wars"
)
$ErrorActionPreference = "Continue"
$win64 = Join-Path $Dota "game\bin\win64"
$log   = Join-Path $Dota "game\dota\console.log"

Write-Host "==> resource-compiling addon (picks up freshly built lua + panorama)..." -ForegroundColor Cyan
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 8

Write-Host "==> launching Dota (interactive, cheats on, console log -> $log)..." -ForegroundColor Cyan
$args = @(
  "-console","-condebug","-conclearlog",
  "-tools","-addon",$Addon,"-nominidumps","-nocrashdialog",
  "-windowed","-w","1600","-h","900",
  "+sv_cheats","1",
  "+dota_launch_custom_game","$Addon","$Addon"
)
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru
Write-Host ("Dota launched (pid {0}). Play in the window. Close the game when done, then run `scripts/vm.sh stop` from the Mac." -f $proc.Id) -ForegroundColor Green
