# Recorded e2e smoke: same flow as vm-smoke.ps1 (compile, launch tools mode
# with the bot harness, scan console log) PLUS a full-desktop ffmpeg screen
# recording of the match for visual analysis. Output: C:\aw-record.mp4.
#
# Must run INSIDE the active console session (session 1) — drive it via the
# aw_smoke_rec scheduled task (Interactive principal), never over SSH.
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
$video  = "C:\aw-record.mp4"

"smoke-record start $(Get-Date -Format o)" | Out-File $result -Encoding utf8

# fresh console log + old recording
if (Test-Path $log)   { Remove-Item $log -Force }
if (Test-Path $video) { Remove-Item $video -Force }

# 1) resource compile the addon (maps/particles/panorama)
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 10 | Out-String | Add-Content $result

# 2) start the screen recording BEFORE the game launches so load + class
#    select + match are all captured. Bounded with -t so ffmpeg finalizes the
#    mp4 trailer itself (killing ffmpeg would corrupt the file).
$recSeconds = $LoadSeconds + 30
$ffArgs = @(
  "-y","-f","gdigrab","-framerate","15","-i","desktop",
  "-t","$recSeconds","-c:v","libx264","-preset","ultrafast","-crf","28",
  "-pix_fmt","yuv420p",$video
)
$ff = Start-Process -FilePath "ffmpeg" -ArgumentList $ffArgs -PassThru -WindowStyle Hidden
"recording pid $($ff.Id) for ${recSeconds}s -> $video" | Add-Content $result

# 3) launch tools mode with the bot harness engaged and a bounded win threshold
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-w","1280","-h","720",
  "+archer_wars_e2e","1","+archer_wars_e2e_kills","$Kills",
  "+dota_launch_custom_game","$Addon","$Addon"
)
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru

# Keep the GAME window (SDL_app) in the foreground: tools mode also opens the
# Asset Browser, which otherwise sits on top and is all the recording sees.
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class AWWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr FindWindowW(string cls, string title);
}
"@

$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  $hwnd = [AWWin]::FindWindowW("SDL_app", $null)
  if ($hwnd -ne [IntPtr]::Zero) { [AWWin]::SetForegroundWindow($hwnd) | Out-Null }
}
"process alive at kill: $(-not $proc.HasExited)" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }

# let ffmpeg hit its -t bound and write the mp4 trailer
if (-not $ff.HasExited) { Wait-Process -Id $ff.Id -Timeout 90 -ErrorAction SilentlyContinue }
if (Test-Path $video) {
  "recording done: $((Get-Item $video).Length) bytes" | Add-Content $result
} else {
  "NO recording produced" | Add-Content $result
}

# 4) scan console log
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
"smoke-record done $(Get-Date -Format o)" | Add-Content $result
