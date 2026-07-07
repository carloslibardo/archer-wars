# Skills-exercise smoke: launch tools mode with the SkillsExercise harness
# (+archer_wars_e2e_skills 1) — one bot per class, every ability + active item
# cast one-by-one with PASS/FAIL console verdicts — while ffmpeg records the
# desktop so each cast's visuals can be reviewed. Also sweeps the real mouse
# across the native HUD ability bar and the custom shop panel, screenshotting
# after each hover, to prove whether tooltips render (2026-07-07 playtest:
# "skills tooltip still not being showed").
#
# Must run INSIDE the active console session (session 1) — drive via the
# aw_smoke_skills scheduled task (Interactive principal), never over SSH.
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$LoadSeconds = 420   # load (~2min) + ~50 casts x 2s + hover sweep
)
$ErrorActionPreference = "Continue"
$win64  = Join-Path $Dota "game\bin\win64"
$log    = Join-Path $Dota "game\dota\console.log"
$result = "C:\aw-smoke-result.txt"
$video  = "C:\aw-skills.mp4"
$shots  = "C:\aw-shots"

"skills-smoke start $(Get-Date -Format o)" | Out-File $result -Encoding utf8
if (Test-Path $log)   { Remove-Item $log -Force }
if (Test-Path $video) { Remove-Item $video -Force }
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

# 3) launch: skills exerciser on, huge kill threshold so no early win ends the run
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-w","1280","-h","720",
  "+archer_wars_e2e","1","+archer_wars_e2e_kills","50",
  "+archer_wars_e2e_skills","1",
  "+dota_launch_custom_game","$Addon","$Addon"
)
$proc = Start-Process -FilePath (Join-Path $win64 "dota2.exe") -ArgumentList $args -PassThru

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AWIn {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowW(string cls, string title);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr p);
  public struct RECT { public int Left, Top, Right, Bottom; }

  // Real hover input. SetCursorPos alone does NOT post a WM_MOUSEMOVE to the
  // game's Source 2 input queue, so Panorama's onmouseover / native ability
  // tooltip never fires under a synthetic sweep (2026-07-07: overlay dismissed,
  // cursor dead-on the icon, still no tooltip). SendInput with an ABSOLUTE MOVE
  // injects a genuine mouse-move message the UI processes like a hardware move.
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {
    public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public MOUSEINPUT mi; }
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] p, int cb);
  // Absolute-move to screen pixel (x,y); sw/sh = primary-screen size in px.
  public static void MoveAbs(int x, int y, int sw, int sh) {
    if (x < 0) x = 0; if (y < 0) y = 0;
    INPUT[] inp = new INPUT[1];
    inp[0].type = 0; // INPUT_MOUSE
    inp[0].mi.dx = (int)(x * 65535.0 / (sw - 1));
    inp[0].mi.dy = (int)(y * 65535.0 / (sh - 1));
    inp[0].mi.dwFlags = 0x8000 | 0x0001; // ABSOLUTE | MOVE
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }

  // Minimize every visible titled top-level window EXCEPT the game ("Dota 2"):
  // in -tools the Asset Browser / Hammer / Console windows z-order above the
  // game and swallow the hover sweep, so screenshots caught the editor, not the
  // HUD. Returns the game hwnd (Zero if not found).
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
function Get-GameRect {
  # Minimize all editor windows and pull the game frontmost, then read its rect.
  $hwnd = [AWIn]::FocusGame()
  if ($hwnd -eq [IntPtr]::Zero) { $hwnd = [AWIn]::FindWindowW($null, "Dota 2") }
  $r = New-Object AWIn+RECT
  if ($hwnd -ne [IntPtr]::Zero -and [AWIn]::GetWindowRect($hwnd, [ref]$r)) {
    return @{ ok = $true; x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) }
  }
  return @{ ok = $false; x = 0; y = 0; w = 1280; h = 720 }
}
# Tooltip evidence: hover each HUD ability slot (bottom-center row), the item
# slots right of them, and two custom shop-panel rows (left-center after the
# reposition), pausing on each and screenshotting — a rendered tooltip is
# plainly visible in the PNG; its absence localizes the tooltip bug.
function Invoke-HoverSweep([string]$tag) {
  $g = Get-GameRect
  "hover sweep $tag rect ok=$($g.ok) $($g.x),$($g.y) $($g.w)x$($g.h)" | Add-Content $result
  # Ability icons center on ~fy 0.888 (the earlier 0.915 sweep landed on the
  # hotkey/level strip just BELOW the icons, so no tooltip fired). Shop rows
  # target concretely-filled rows in the left panel (Ward .. Vision Gem).
  $points = @(
    @{n="ability_q"; fx=0.415; fy=0.888}, @{n="ability_w"; fx=0.450; fy=0.888},
    @{n="ability_e"; fx=0.485; fy=0.888}, @{n="ability_d"; fx=0.520; fy=0.888},
    @{n="ability_f"; fx=0.555; fy=0.888}, @{n="ability_r"; fx=0.590; fy=0.888},
    @{n="shoprow_ward"; fx=0.085; fy=0.342}, @{n="shoprow_swap"; fx=0.085; fy=0.388},
    @{n="shoprow_burst"; fx=0.085; fy=0.432}, @{n="shoprow_vision"; fx=0.085; fy=0.478}
  )
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  foreach ($p in $points) {
    # Re-assert focus per point — an editor window can pop back between hovers,
    # and a tooltip only renders while the GAME window is the active foreground.
    [AWIn]::FocusGame() | Out-Null
    Start-Sleep -Milliseconds 300
    $x = $g.x + [int]($g.w * $p.fx); $y = $g.y + [int]($g.h * $p.fy)
    # Two-step SendInput move: park a few px away, then slide onto the target so
    # Panorama emits a fresh mouse-enter/onmouseover. SendInput (not SetCursorPos)
    # posts the real WM_MOUSEMOVE the Source 2 UI needs to raise a tooltip.
    [AWIn]::MoveAbs(($x - 40), $y, $screen.Width, $screen.Height)
    Start-Sleep -Milliseconds 250
    [AWIn]::MoveAbs($x, $y, $screen.Width, $screen.Height)
    Start-Sleep -Milliseconds 1800
    Save-Shot ("hover_{0}_{1}" -f $tag, $p.n)
  }
}

$HWND_TOPMOST = [IntPtr](-1)
$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  # keep game frontmost for the recording (editor windows steal focus in tools)
  [AWIn]::FocusGame() | Out-Null
  Save-Shot ("shot_{0:d3}s" -f $elapsed)
  # Two sweeps: mid-run (exerciser casting, heroes leveled) + late (items granted)
  if ($elapsed -eq 200 -or $elapsed -eq 320) { Invoke-HoverSweep -tag "t$elapsed" }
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
  "--- SKILLS VERDICTS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[SKILLS\]" | ForEach-Object { $_.Line }) | Add-Content $result
  "--- E2E MARKERS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[E2E\]" | ForEach-Object { $_.Line } | Select-Object -First 30) | Add-Content $result
  "--- CLASS SELECT ---" | Add-Content $result
  ($lines | Select-String -Pattern "ClassSelect:" | ForEach-Object { $_.Line }) | Add-Content $result
  $logText = $lines -join "`n"
  if ($logText -notmatch "\[SKILLS\] done") { "SKILLS FAIL: exercise never finished" | Add-Content $result }
  elseif ($logText -match "\[SKILLS\] SUMMARY pass=(\d+) fail=(\d+)") {
    "SKILLS RESULT: pass=$($Matches[1]) fail=$($Matches[2])" | Add-Content $result
  }
} else {
  "NO console.log produced (launch may have failed)" | Add-Content $result
}
"smoke done $(Get-Date -Format o)" | Add-Content $result
