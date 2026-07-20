# Star-POV showcase match recording (spec 2026-07-14 v2). Identical pipeline to
# vm-match.ps1 (real BotEngine-driven 20-kill FFA, ffmpeg desktop capture, [E2E]
# kill/WIN protocol -> C:\aw-match-result.txt + kill->timestamp chapters +
# C:\aw-match.mp4) with two additions on the launch line:
#   +archer_wars_e2e_star 1  -- player 0's OWN hero is forced to Shadow/Drow,
#       bot-piloted at unfair with a hidden combat edge; foes capped at hard
#       (systems/e2eBots.ts starEnabled / lib/starBoost.ts).
#   +dota_camera_lock 1  -- ENGINE-NATIVE locked camera on player 0's hero.
#       The v1 director/follow camera never moved in match recordings (frame
#       audit 2026-07-14 across showmatch AND realmatch: parked at the initial
#       position all match) — the director stays OFF here.
# validation stays 1 (deterministic classes + gold stipend so items surface;
# the star is roster[0] = validation bow-carrier, so the elemental bow lands
# on the recorded HUD).
#
# `scripts/vm.sh showmatch` stages THIS file to C:\aw\vm-qgate.ps1 (reusing the
# aw_qgate task, same as `match`). Reuses the SAME result file + MATCH DONE
# sentinel as vm-match.ps1 so vm.sh's match poll loop works unchanged. See
# scripts/vm-match.ps1 for the schtasks/capture/geometry rationale (unchanged).
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$LoadSeconds = 900   # 15min: run 1 hit the 20-kill win at loop-elapsed 660s; 900 clears that with margin. Matches vm-match.ps1's proven value. ffmpeg -t self-finalizes at the end (do NOT stop it early — that leaves the mp4 without a moov atom).
)
$ErrorActionPreference = "Continue"
$win64    = Join-Path $Dota "game\bin\win64"
$log      = Join-Path $Dota "game\dota\console.log"
$result   = "C:\aw-match-result.txt"
$video    = "C:\aw-match.mp4"
# Validation stays on for the showcase: deterministic classes (Drow guaranteed)
# + gold stipend (shops/items on camera). vm.sh writes match-validation.txt.
$validation = "1"
if (Test-Path "C:\aw\match-validation.txt") { $validation = (Get-Content "C:\aw\match-validation.txt" -Raw).Trim() }
$chapters = "C:\aw-match-chapters.txt"
$shots    = "C:\aw-match-shots"

"showcase-match start $(Get-Date -Format o)" | Out-File $result -Encoding utf8
if (Test-Path $log)      { Remove-Item $log -Force }
if (Test-Path $video)    { Remove-Item $video -Force }
if (Test-Path $chapters) { Remove-Item $chapters -Force }
New-Item -ItemType Directory -Force -Path $shots | Out-Null
Remove-Item "$shots\*.png" -Force -ErrorAction SilentlyContinue

# 1) resource compile
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 10 | Out-String | Add-Content $result

# 2) recording config (started after the game window is up). See vm-match.ps1
#    for why desktop capture + borderless-at-screen-size is the proven path.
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

# 3) launch: REAL match, star-POV. Engine-drive on (BotEngine, not the homing
#    loop); star mode pilots player 0's Drow; native camera lock replaces the
#    (broken) director camera; validation on (classes + stipend).
#    bot_difficulty is the fallback for any seat the star map somehow misses.
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-noborder","-w","$scrW","-h","$scrH",
  "+archer_wars_e2e","1",
  "+archer_wars_e2e_engine_drive","1",
  "+archer_wars_e2e_star","1",
  "+dota_camera_lock","1",
  "+archer_wars_bot_difficulty","3",
  "+archer_wars_validation","$validation",
  "+archer_wars_e2e_kills","20",
  "+dota_launch_custom_game","$Addon","$Addon"
)
"validation mode = $validation ; star = 1 ; camera_lock = 1" | Add-Content $result
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AWShowMatch {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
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

# Wait for the game window before starting the recorder (see vm-match.ps1).
$gameWnd = [IntPtr]::Zero
$waited = 0
for ($w = 0; $w -lt 60; $w++) {
  $gameWnd = [AWShowMatch]::FocusGame()
  if ($gameWnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Seconds 2
  $waited += 2
}
if ($gameWnd -ne [IntPtr]::Zero) {
  "game window up after ${waited}s" | Add-Content $result
} else {
  "game window NOT found in ${waited}s (recording desktop anyway)" | Add-Content $result
}
$ff = Start-Process -FilePath "ffmpeg" -ArgumentList $ffArgs -PassThru -WindowStyle Hidden
"recording pid $($ff.Id) for ${recSeconds}s -> $video" | Add-Content $result

# Keep the game frontmost + a liveness screenshot each minute. Wait the FULL
# LoadSeconds so ffmpeg's `-t` elapses and it self-finalizes the mp4 (writes the
# moov atom) — this is why vm-match.ps1's recordings are playable. Do NOT break
# early on the [E2E] WIN marker: stopping the game mid-capture and hard-killing
# ffmpeg leaves a headerless, unplayable file (run 1, 2026-07-14). The win
# marker is still logged to console.log + the chapter index for seeking.
$elapsed = 0
$winLogged = $false
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  [AWShowMatch]::FocusGame() | Out-Null
  if ($elapsed % 60 -eq 0) { Save-Shot ("shot_{0:d4}s" -f $elapsed) }
  if (-not $winLogged -and (Test-Path $log) -and (Select-String -Path $log -Pattern "\[E2E\] WIN" -Quiet)) {
    "win marker seen at ${elapsed}s (recording continues so ffmpeg finalizes cleanly)" | Add-Content $result
    $winLogged = $true
  }
}
"screenshots: $((Get-ChildItem $shots -Filter *.png).Count)" | Add-Content $result
"process alive at kill: $(-not $proc.HasExited)" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
if (-not $ff.HasExited) { Wait-Process -Id $ff.Id -Timeout 90 -ErrorAction SilentlyContinue }
if (Test-Path $video) { "recording done: $((Get-Item $video).Length) bytes" | Add-Content $result }
else { "NO recording produced" | Add-Content $result }

# 4) scan console log for the REAL-MATCH protocol (same as vm-match.ps1).
if (Test-Path $log) {
  $lines = Get-Content $log
  "console.log lines: $($lines.Count)" | Add-Content $result
  "--- SCRIPT ERRORS ---" | Add-Content $result
  ($lines | Select-String -Pattern "Script Error|attempt to|nil value|stack traceback|ERROR_FILEOPEN" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- E2E MARKERS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[E2E\]" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- STAR ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[BotEngine\] bot added|\[BotEngine\] fill driver|\[STAR\]|\[SPAWN\]|kill credited: player 0 " | ForEach-Object { $_.Line }) | Add-Content $result
  "--- CLASS SELECT ---" | Add-Content $result
  ($lines | Select-String -Pattern "ClassSelect:" | ForEach-Object { $_.Line }) | Add-Content $result

  $lines | Select-String "\[E2E\] (kill credited|WIN)" | ForEach-Object { $_.Line } | Out-File $chapters

  $maxKills = 0
  foreach ($m in ($lines | Select-String -Pattern "\[E2E\] kill credited: player \d+ -> (\d+) kill")) {
    $k = [int]$m.Matches[0].Groups[1].Value
    if ($k -gt $maxKills) { $maxKills = $k }
  }
  $won = ($lines | Select-String -Pattern "\[E2E\] WIN player \d+ team \d+ reached \d+ kills").Count -gt 0
  # Star-POV contract: the match is only a PASS if the STAR (player 0) is the
  # winner — v1 shipped a video where a foe won 20-4 over the followed archer.
  $starWon = ($lines | Select-String -Pattern "\[E2E\] WIN player 0 ").Count -gt 0
  "MATCH RESULT: kills=$maxKills win=$(if ($won) { 'yes' } else { 'no' })" | Add-Content $result
  "STAR RESULT: win=$(if ($starWon) { 'yes' } else { 'no' })" | Add-Content $result

  $exitCode = 0
  if (($lines | Select-String -Pattern "\[E2E\]").Count -eq 0) {
    "MATCH FAIL: no [E2E] activity -- harness never engaged" | Add-Content $result
    $exitCode = 2
  }
  elseif (-not $won) {
    "MATCH FAIL: no WIN reached within ${LoadSeconds}s (kills=$maxKills)" | Add-Content $result
    $exitCode = 1
  }
  elseif (-not $starWon) {
    "MATCH FAIL: match won but NOT by the star (player 0)" | Add-Content $result
    $exitCode = 1
  }
  if ($exitCode -eq 0 -and ($lines | Select-String -Pattern "Script Error|nil value|stack traceback").Count -gt 0) {
    $exitCode = 1
  }
  "MATCH DONE" | Add-Content $result
  exit $exitCode
} else {
  "NO console.log produced (launch may have failed)" | Add-Content $result
  "MATCH DONE" | Add-Content $result
  exit 2
}
