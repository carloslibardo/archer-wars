# Skill-showcase recording: launch tools mode with the SkillShowcase harness
# (+archer_wars_e2e_showcase 1) — one bot per class, every ability cast one at a
# time with the camera on the CASTER and a big on-screen class/ability/hotkey
# caption — while ffmpeg records the desktop. Produces the watchable, labelled
# per-class proof (spec 002); the quality gate proves effects in LOGS, this
# proves them ON CAMERA.
#
# Must run INSIDE the active console session (session 1) — driven via the
# aw_qgate scheduled task (Interactive principal), never over SSH. vm.sh
# `showcase` stages this over C:\aw\vm-qgate.ps1 (reusing that task), mirroring
# the match/skills targets.
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$LoadSeconds = 440   # load (~2min) + 42 casts x ~2.4s (skills) + 20 items x ~2.6s + tail
)
$ErrorActionPreference = "Continue"
$win64  = Join-Path $Dota "game\bin\win64"
$log    = Join-Path $Dota "game\dota\console.log"
$result = "C:\aw-showcase-result.txt"
$video  = "C:\aw-showcase.mp4"

"showcase start $(Get-Date -Format o)" | Out-File $result -Encoding utf8
if (Test-Path $log)   { Remove-Item $log -Force }
if (Test-Path $video) { Remove-Item $video -Force }

# 1) resource compile (picks up freshly tsc-emitted panorama incl. showcaseLabel)
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 10 | Out-String | Add-Content $result

# 2) desktop recording for the whole run (bounded -t so ffmpeg finalizes itself)
$recSeconds = $LoadSeconds + 30
$ffArgs = @(
  "-y","-f","gdigrab","-framerate","15","-i","desktop",
  "-t","$recSeconds","-c:v","libx264","-preset","ultrafast","-crf","28",
  "-pix_fmt","yuv420p",$video
)
# Spec 004 FR-012: wallclock anchor for dense proc-window extraction — the
# SAME VM clock stamps console.log lines, so scripts/denseWindows.ts can map
# "[SHOWCASE] ITEM SHOWN" wallclocks to video offsets exactly.
"RECORD START $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" | Add-Content $result
$ff = Start-Process -FilePath "ffmpeg" -ArgumentList $ffArgs -PassThru -WindowStyle Hidden
"recording pid $($ff.Id) for ${recSeconds}s -> $video" | Add-Content $result

# 3) launch: showcase on, huge kill threshold so nothing ends the run early
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-w","1280","-h","720",
  "+archer_wars_e2e","1","+archer_wars_e2e_kills","50",
  "+archer_wars_e2e_showcase","1",
  "+dota_launch_custom_game","$Addon","$Addon"
)
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru

# Keep the GAME window frontmost — in -tools the Asset Browser / Hammer /
# Console z-order above the game and the recording would capture the editor.
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AWShow {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr p);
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

$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  [AWShow]::FocusGame() | Out-Null
}
"process alive at kill: $(-not $proc.HasExited)" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
if (-not $ff.HasExited) { Wait-Process -Id $ff.Id -Timeout 90 -ErrorAction SilentlyContinue }
if (Test-Path $video) { "recording done: $((Get-Item $video).Length) bytes" | Add-Content $result }
else { "NO recording produced" | Add-Content $result }

# 4) scan console log for showcase verdicts + coverage
if (Test-Path $log) {
  $lines = Get-Content $log
  "console.log lines: $($lines.Count)" | Add-Content $result
  "--- SCRIPT ERRORS ---" | Add-Content $result
  ($lines | Select-String -Pattern "Script Error|attempt to|nil value|stack traceback|ERROR_FILEOPEN" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- SHOWCASE ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[SHOWCASE\]" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- CLASS SELECT ---" | Add-Content $result
  ($lines | Select-String -Pattern "ClassSelect:" | ForEach-Object { $_.Line }) | Add-Content $result
  $logText = $lines -join "`n"
  if ($logText -notmatch "\[SHOWCASE\] done") { "SHOWCASE FAIL: run never finished" | Add-Content $result }
  else {
    if ($logText -match "\[SHOWCASE\] COVERAGE shown=(\d+)/(\d+)") {
      "SHOWCASE RESULT: shown=$($Matches[1])/$($Matches[2])" | Add-Content $result
    }
    if ($logText -match "\[SHOWCASE\] ITEM COVERAGE shown=(\d+)/(\d+)") {
      "SHOWCASE ITEM RESULT: shown=$($Matches[1])/$($Matches[2])" | Add-Content $result
    }
    $procMiss = ($lines | Select-String -Pattern "\[SHOWCASE\] ITEM PROC .* MISSING").Count
    "SHOWCASE ITEM PROC MISSING: $procMiss" | Add-Content $result
  }
} else {
  "NO console.log produced (launch may have failed)" | Add-Content $result
}
"showcase done $(Get-Date -Format o)" | Add-Content $result
