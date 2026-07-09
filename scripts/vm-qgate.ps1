# Quality-gate cert run: launch tools mode with the QualityGate harness
# (+archer_wars_e2e_quality 1, composes with +archer_wars_e2e 1) -- every
# class's every ability effect-verified, every shop item bought through the
# real shop and effect-verified, then a full bot match -- while ffmpeg
# records the desktop. Parses the [QGATE] console protocol into a single
# PASS/FAIL report plus a chapter index mapping each MARK to a video
# timestamp. Spec: docs/superpowers/specs/2026-07-08-publish-quality-gate-design.md
#
# Must run INSIDE the active console session (session 1) -- drive via the
# aw_qgate scheduled task (Interactive principal), never over SSH. Based on
# scripts/vm-smoke-skills.ps1's structure with the tooltip hover sweep and
# per-cast screenshot loop dropped (see plan Task 4 Step 1).
#
# One-time registration on the VM (verified 2026-07-08 against the working
# aw_smoke_skills task: run-as `carlos`, "Interactive only", script staged
# OUT of the checkout at C:\aw\ -- the interactive/session-1 logon is what
# gives the datacenter GPU a live DX11 display head). `vm.sh qgate` copies
# this file to C:\aw\vm-qgate.ps1 before each run:
#
#   schtasks /create /tn aw_qgate /tr "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\aw\vm-qgate.ps1" /sc ONCE /st 00:00 /ru carlos /rl HIGHEST /it /f
#
# /it = interactive-only logon (no stored password needed; runs in carlos's
# console session); /rl HIGHEST is REQUIRED (matches aw_smoke_skills) -- the
# script writes its result file to C:\ root and launches dota -tools, both of
# which need elevation. Registering WITHOUT /rl HIGHEST runs on the limited
# UAC token: the C:\ writes fail, the game never launches, the task exits 2
# and produces no result file at all (verified 2026-07-08). /sc ONCE /st
# 00:00 is a dormant trigger -- the task is always invoked on demand via
# `schtasks /run /tn aw_qgate` (scripts/vm.sh qgate). Do NOT use /ru builder:
# builder has no console session, so the game gets no display head and the
# run produces a black recording.
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$LoadSeconds = 1500   # ability sweep (7 classes) + item sweep (19 items) + match + demo dwell, bounded
)
$ErrorActionPreference = "Continue"
$win64    = Join-Path $Dota "game\bin\win64"
$log      = Join-Path $Dota "game\dota\console.log"
$result   = "C:\aw-qgate-result.txt"
$video    = "C:\aw-qgate.mp4"
$chapters = "C:\aw-qgate-chapters.txt"
$shots    = "C:\aw-qgate-shots"

"qgate start $(Get-Date -Format o)" | Out-File $result -Encoding utf8
if (Test-Path $log)      { Remove-Item $log -Force }
if (Test-Path $video)    { Remove-Item $video -Force }
if (Test-Path $chapters) { Remove-Item $chapters -Force }
New-Item -ItemType Directory -Force -Path $shots | Out-Null
Remove-Item "$shots\*.png" -Force -ErrorAction SilentlyContinue

# 1) resource compile
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 10 | Out-String | Add-Content $result

# 2) desktop recording for the whole run (bounded -t so ffmpeg finalizes itself)
$recSeconds = $LoadSeconds + 30
$ffArgs = @(
  "-y","-f","gdigrab","-framerate","15","-i","desktop",
  "-t","$recSeconds","-c:v","libx264","-preset","ultrafast","-crf","28",
  "-pix_fmt","yuv420p",$video
)
$ff = Start-Process -FilePath "ffmpeg" -ArgumentList $ffArgs -PassThru -WindowStyle Hidden
"recording pid $($ff.Id) for ${recSeconds}s -> $video" | Add-Content $result

# 3) launch: quality gate on. Kill threshold stays generous -- QualityGate
#    runs the ability + item sweeps first and only hands off to the match
#    loop (Phase C) once both are done, mirroring how SkillsExercise
#    completion currently feeds the existing e2e match driver.
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-w","1280","-h","720",
  "+archer_wars_e2e","1","+archer_wars_e2e_kills","5",
  "+archer_wars_e2e_quality","1",
  # Cinematic mode: camera follows each staged cast + dwell between steps, so the
  # recording actually SHOWS every skill/item firing instead of the parked spawn
  # ring (2026-07-09 "video = 2 idle heroes" report). Harmless to the cert
  # verdict; only adds wall-clock (hence LoadSeconds 1500).
  "+archer_wars_e2e_demo","1",
  "+dota_launch_custom_game","$Addon","$Addon"
)
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AWQGate {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);

  // Minimize every visible titled top-level window EXCEPT the game ("Dota 2"):
  // in -tools the Asset Browser / Hammer / Console windows z-order above the
  // game and would otherwise be all the recording sees (same fix as
  // vm-smoke-skills.ps1's FocusGame).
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

# Keep the game frontmost throughout (tools mode's editor windows steal focus)
# and grab one liveness screenshot every 60s -- no hover sweep, no per-cast
# screenshot loop; the [QGATE] console protocol + chapters carry the evidence.
$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  [AWQGate]::FocusGame() | Out-Null
  if ($elapsed % 60 -eq 0) { Save-Shot ("shot_{0:d4}s" -f $elapsed) }
}
"screenshots: $((Get-ChildItem $shots -Filter *.png).Count)" | Add-Content $result
"process alive at kill: $(-not $proc.HasExited)" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
if (-not $ff.HasExited) { Wait-Process -Id $ff.Id -Timeout 90 -ErrorAction SilentlyContinue }
if (Test-Path $video) { "recording done: $((Get-Item $video).Length) bytes" | Add-Content $result }
else { "NO recording produced" | Add-Content $result }

# 4) scan console log
if (Test-Path $log) {
  $lines = Get-Content $log
  "console.log lines: $($lines.Count)" | Add-Content $result
  "--- SCRIPT ERRORS ---" | Add-Content $result
  ($lines | Select-String -Pattern "Script Error|attempt to|nil value|stack traceback|ERROR_FILEOPEN" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- QGATE MARKS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[QGATE\] MARK" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- QGATE VERDICTS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[QGATE\] (PASS|FAIL|SUMMARY|done)" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- E2E MARKERS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[E2E\]" | ForEach-Object { $_.Line } | Select-Object -First 30) | Add-Content $result
  "--- CLASS SELECT ---" | Add-Content $result
  ($lines | Select-String -Pattern "ClassSelect:" | ForEach-Object { $_.Line }) | Add-Content $result

  # Chapter index: map every [QGATE] MARK line to a video timestamp so a FAIL
  # can be jumped to in the mp4 instead of scrubbing the whole recording.
  $lines | Select-String "\[QGATE\] MARK" | ForEach-Object { $_.Line } | Out-File $chapters

  # Terminal verdict (plan-pinned, Task 4 Step 1, corrected): exit 2 if the
  # harness never finished, exit 1 on any recorded FAIL or script error, else
  # exit 0. EVERY branch funnels into the same "QGATE DONE" sentinel line
  # before exiting -- scripts/vm.sh's remote poll loop can only see this
  # result FILE over SSH, not a process exit code, so it greps this exact
  # literal to know the run is over (deviates from the plan's literal
  # snippet, which left the never-finished branch's message unwritten to
  # $result and had no file-visible completion marker at all).
  $logText = $lines -join "`n"
  $exitCode = 0
  if ($logText -notmatch "\[QGATE\] done") {
    "QGATE FAIL: never finished" | Add-Content $result
    $exitCode = 2
  }
  elseif ($logText -match "\[QGATE\] SUMMARY pass=(\d+) fail=(\d+)") {
    "QGATE RESULT: pass=$($Matches[1]) fail=$($Matches[2])" | Add-Content $result
    if ([int]$Matches[2] -gt 0) { $exitCode = 1 }
  }
  if ($exitCode -eq 0 -and ($lines | Select-String -Pattern "Script Error|nil value|stack traceback").Count -gt 0) {
    $exitCode = 1
  }
  "QGATE DONE" | Add-Content $result
  exit $exitCode
} else {
  # Not in the plan's snippet (which assumes console.log exists) -- launch
  # itself failed, so treat it the same as "never finished".
  "NO console.log produced (launch may have failed)" | Add-Content $result
  "QGATE DONE" | Add-Content $result
  exit 2
}
