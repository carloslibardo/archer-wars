# Real-match recording run: launch tools mode with the REAL engine-driven bot
# harness (+archer_wars_e2e 1 +archer_wars_e2e_engine_drive 1 -- seated bots
# driven through the actual BotEngine, NOT the staged QualityGate cast sweep)
# while ffmpeg records just the game window. Parses the [E2E] console
# protocol (kill-credit + win lines) into a single result report. Cloned from
# scripts/vm-qgate.ps1 -- see that file's header for the schtasks
# registration story (same aw_qgate task, /it /rl HIGHEST, run-as carlos,
# interactive/session-1 for the GPU display head).
#
# `scripts/vm.sh match` stages THIS file to C:\aw\vm-qgate.ps1 (overwriting
# whatever vm.sh qgate last staged there) and triggers the EXISTING aw_qgate
# scheduled task -- no new schtasks registration needed on the VM. Because
# the poller only sees this run over SSH via a result file (no process exit
# code visibility), every code path below MUST end by appending a literal
# "MATCH DONE" line to $result, mirroring how vm-qgate.ps1 guarantees
# "QGATE DONE" on every branch (including launch-failed / no console.log).
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$LoadSeconds = 900   # 20-kill hard-difficulty FFA, bounded; tune up if kills=20 isn't reached
)
$ErrorActionPreference = "Continue"
$win64    = Join-Path $Dota "game\bin\win64"
$log      = Join-Path $Dota "game\dota\console.log"
$result   = "C:\aw-match-result.txt"
$video    = "C:\aw-match.mp4"
# Validation mode is opt-out via a flag file staged by vm.sh: "1" (default) = the
# coverage recording (all-7 classes + gold stipend + ledger); "0" = a REAL,
# no-stipend match to prove bots buy organically on the 150g/kill economy.
$validation = "1"
if (Test-Path "C:\aw\match-validation.txt") { $validation = (Get-Content "C:\aw\match-validation.txt" -Raw).Trim() }
$chapters = "C:\aw-match-chapters.txt"
$shots    = "C:\aw-match-shots"

"match start $(Get-Date -Format o)" | Out-File $result -Encoding utf8
if (Test-Path $log)      { Remove-Item $log -Force }
if (Test-Path $video)    { Remove-Item $video -Force }
if (Test-Path $chapters) { Remove-Item $chapters -Force }
New-Item -ItemType Directory -Force -Path $shots | Out-Null
Remove-Item "$shots\*.png" -Force -ErrorAction SilentlyContinue

# 1) resource compile
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 10 | Out-String | Add-Content $result

# 2) recording config (started later, after the game window is up).
#    DESKTOP capture (-i desktop) is the proven path -- it produced the working
#    qgate mp4s. gdigrab `title=<window>` was tried and FAILED to write any file
#    (verified twice on this VM 2026-07-09): GDI BitBlt cannot grab the game's
#    DX11-rendered client area, so window-target capture yields no frames. The
#    Asset-Browser-leak problem that motivated window capture is instead solved
#    geometrically below: the game is launched BORDERLESS AT THE FULL SCREEN
#    SIZE so it covers every tools window, and FocusGame() keeps it on top --
#    so a full-desktop grab sees only the game. ffmpeg is still started only
#    AFTER the window exists (a pre-launch start records the bare tools desktop
#    and, historically, produced no file at all).
Add-Type -AssemblyName System.Windows.Forms
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$scrW = $screen.Width
$scrH = $screen.Height
"primary screen: ${scrW}x${scrH} -> launching game borderless at that size" | Add-Content $result
$recSeconds = $LoadSeconds + 30
$ffArgs = @(
  "-y","-f","gdigrab","-framerate","30","-i","desktop",
  "-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2",
  "-t","$recSeconds","-c:v","libx264","-preset","ultrafast","-crf","28",
  "-pix_fmt","yuv420p",$video
)

# 3) launch: REAL match. +archer_wars_e2e_engine_drive 1 drives seated bots
#    through the actual BotEngine (not the staged QualityGate cast sweep);
#    +archer_wars_e2e_director 1 gives a roaming camera instead of a locked
#    caster view; difficulty 2 (hard) is watchable -- full-ish kits, shops,
#    dodges; kills 20 is the real win condition. Deliberately NO
#    +archer_wars_e2e_quality / +archer_wars_e2e_demo / +archer_wars_e2e_skills
#    -- those select the staged gate harness, not a real match. Borderless at
#    the screen size so the game fills the capture and hides the tools windows.
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-noborder","-w","$scrW","-h","$scrH",
  "+archer_wars_e2e","1",
  "+archer_wars_e2e_engine_drive","1",
  "+archer_wars_e2e_director","1",
  "+archer_wars_bot_difficulty","3",
  "+archer_wars_validation","$validation",
  "+archer_wars_e2e_kills","20",
  "+dota_launch_custom_game","$Addon","$Addon"
)
"validation mode = $validation" | Add-Content $result
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AWMatch {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);

  // Minimize every visible titled top-level window EXCEPT the game ("Dota 2"):
  // in -tools the Asset Browser / Hammer / Console windows z-order above the
  // game. With window-only ffmpeg capture this no longer matters for the
  // recording itself, but keeping the game focused/foreground is still what
  // makes it render at full rate (same fix as vm-qgate.ps1's FocusGame).
  public static IntPtr FocusGame() {
    IntPtr game = IntPtr.Zero;
    EnumWindows(delegate(IntPtr h, IntPtr p) {
      if (!IsWindowVisible(h)) return true;
      StringBuilder sb = new StringBuilder(256);
      GetWindowTextW(h, sb, 256);
      string t = sb.ToString();
      if (t.Length == 0) return true;
      if (t == "Dota 2") { game = h; }
      else { ShowWindow(h, 6); } // SW_MINIMIZE everything else
      return true;
    }, IntPtr.Zero);
    if (game != IntPtr.Zero) {
      ShowWindow(game, 9);            // SW_RESTORE
      BringWindowToTop(game);
      SetForegroundWindow(game);
    }
    return game;
  }
}
"@
function Save-Shot([string]$name) {
  try {
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $bmp.Save((Join-Path $shots "$name.png"))
    $g.Dispose(); $bmp.Dispose()
  } catch { "shot $name failed: $_" | Add-Content $result }
}

# Wait for the game window before starting the window-capture recorder:
# gdigrab title= fails immediately if the target window is absent, and dota
# needs ~30-60s to open its window + load the map. Poll FocusGame() (returns a
# real handle once "Dota 2" exists) up to ~120s, then start ffmpeg. Fall back
# to desktop capture if the window never appears, so a run never silently
# produces NO recording again.
$gameWnd = [IntPtr]::Zero
$waited = 0
for ($w = 0; $w -lt 60; $w++) {
  $gameWnd = [AWMatch]::FocusGame()
  if ($gameWnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Seconds 2
  $waited += 2
}
if ($gameWnd -ne [IntPtr]::Zero) {
  "game window up after ${waited}s" | Add-Content $result
} else {
  "game window NOT found in ${waited}s (recording desktop anyway)" | Add-Content $result
}
# Desktop capture either way (the game fills the screen when it's up).
$ff = Start-Process -FilePath "ffmpeg" -ArgumentList $ffArgs -PassThru -WindowStyle Hidden
"recording pid $($ff.Id) for ${recSeconds}s -> $video" | Add-Content $result

# Keep the game frontmost throughout (tools mode's editor windows steal focus)
# and grab one liveness screenshot every 60s -- the [E2E] console protocol
# carries the evidence for pass/fail, the screenshots are just for eyeballing.
$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  [AWMatch]::FocusGame() | Out-Null
  if ($elapsed % 60 -eq 0) { Save-Shot ("shot_{0:d4}s" -f $elapsed) }
}
"screenshots: $((Get-ChildItem $shots -Filter *.png).Count)" | Add-Content $result
"process alive at kill: $(-not $proc.HasExited)" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
if (-not $ff.HasExited) { Wait-Process -Id $ff.Id -Timeout 90 -ErrorAction SilentlyContinue }
if (Test-Path $video) { "recording done: $((Get-Item $video).Length) bytes" | Add-Content $result }
else { "NO recording produced" | Add-Content $result }

# 4) scan console log for the REAL-MATCH protocol ([E2E] kill/WIN markers,
#    from src/vscripts/GameMode.ts onEntityKilled ~line 356-381) instead of
#    the [QGATE] protocol.
if (Test-Path $log) {
  $lines = Get-Content $log
  "console.log lines: $($lines.Count)" | Add-Content $result
  "--- SCRIPT ERRORS ---" | Add-Content $result
  ($lines | Select-String -Pattern "Script Error|attempt to|nil value|stack traceback|ERROR_FILEOPEN" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- E2E MARKERS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[E2E\]" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- CLASS SELECT ---" | Add-Content $result
  ($lines | Select-String -Pattern "ClassSelect:" | ForEach-Object { $_.Line }) | Add-Content $result

  # Chapter index: map every [E2E] kill/WIN line to a video timestamp so a
  # specific kill or the win moment can be jumped to in the mp4 instead of
  # scrubbing the whole recording.
  $lines | Select-String "\[E2E\] (kill credited|WIN)" | ForEach-Object { $_.Line } | Out-File $chapters

  # Max kills seen + win detection, from the exact GameMode.ts strings:
  #   "[E2E] kill credited: player N -> M kill(s)"
  #   "[E2E] WIN player N team T reached M kills"
  $maxKills = 0
  foreach ($m in ($lines | Select-String -Pattern "\[E2E\] kill credited: player \d+ -> (\d+) kill")) {
    $k = [int]$m.Matches[0].Groups[1].Value
    if ($k -gt $maxKills) { $maxKills = $k }
  }
  $won = ($lines | Select-String -Pattern "\[E2E\] WIN player \d+ team \d+ reached \d+ kills").Count -gt 0
  "MATCH RESULT: kills=$maxKills win=$(if ($won) { 'yes' } else { 'no' })" | Add-Content $result

  # Terminal verdict: exit 2 if the log never shows any [E2E] activity at
  # all (harness never engaged), exit 1 on any script error or on reaching
  # the end of LoadSeconds without a WIN, else exit 0. EVERY branch funnels
  # into the same "MATCH DONE" sentinel line before exiting -- scripts/vm.sh's
  # remote poll loop can only see this result FILE over SSH, not a process
  # exit code, so it greps this exact literal to know the run is over
  # (mirrors vm-qgate.ps1's QGATE DONE contract).
  $exitCode = 0
  if (($lines | Select-String -Pattern "\[E2E\]").Count -eq 0) {
    "MATCH FAIL: no [E2E] activity -- harness never engaged" | Add-Content $result
    $exitCode = 2
  }
  elseif (-not $won) {
    "MATCH FAIL: no WIN reached within ${LoadSeconds}s (kills=$maxKills)" | Add-Content $result
    $exitCode = 1
  }
  if ($exitCode -eq 0 -and ($lines | Select-String -Pattern "Script Error|nil value|stack traceback").Count -gt 0) {
    $exitCode = 1
  }
  "MATCH DONE" | Add-Content $result
  exit $exitCode
} else {
  # Launch itself failed -- no console.log at all.
  "NO console.log produced (launch may have failed)" | Add-Content $result
  "MATCH DONE" | Add-Content $result
  exit 2
}
