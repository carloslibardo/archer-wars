# Hover-tooltip forensics smoke (2026-07-08 R8 playtest: "hover shows nothing
# on skills or items, works in default Dota — why not our custom game?").
#
# One run produces a discrimination matrix, screenshot per probe:
#   VANILLA HUD surfaces  — top-bar clock, gold display, TP-scroll slot
#   NATIVE bar/inventory  — ability Q/W, inventory slot 0 (vanilla item_blink
#                           granted via +archer_wars_e2e_hoveritems) + slot 1
#                           (custom item_dual_arrows)
#   OUR panorama panels   — SKILLS pill (hover must open kit card ≥2.5s,
#                           positive control that SendInput hover works at all
#                           AND that the 468ca build is what's running),
#                           shop row (self-owned tooltip card)
#   CLICK probes          — left-click ability Q (cast reticle) and inventory
#                           slot 0 (blink cast) — Carlos: "cannot select".
#
# Reading the matrix:
#   pill opens card, native silent            -> native tooltip path suppressed
#   vanilla surfaces show, custom items don't -> our KV/data breaks tooltips
#   everything silent                          -> hover input never reaches UI
#                                                 (eater panel / input mode) ->
#                                                 rerun with empty UI manifest
#
# Run INSIDE session 1 via the aw_smoke_hover scheduled task, never over SSH.
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$LoadSeconds = 300
)
$ErrorActionPreference = "Continue"
$win64  = Join-Path $Dota "game\bin\win64"
$log    = Join-Path $Dota "game\dota\console.log"
$result = "C:\aw-smoke-result.txt"
$shots  = "C:\aw-shots"

"hover-smoke start $(Get-Date -Format o)" | Out-File $result -Encoding utf8
if (Test-Path $log) { Remove-Item $log -Force }
New-Item -ItemType Directory -Force -Path $shots | Out-Null
Remove-Item "$shots\*.png" -Force -ErrorAction SilentlyContinue

# 1) resource compile
$rc = Join-Path $win64 "resourcecompiler.exe"
& $rc -a -i "$Dota\content\dota_addons\$Addon\*" 2>&1 | Select-Object -Last 5 | Out-String | Add-Content $result

# 2) launch — normal e2e match (bots fight, local player 0 gets a hero) +
#    hover-items grant for the inventory probes.
$args = @(
  "-novid","-tools","-addon",$Addon,"-condebug","-nominidumps","-nocrashdialog",
  "-windowed","-w","1280","-h","720",
  "+archer_wars_e2e","1","+archer_wars_e2e_kills","50",
  "+archer_wars_e2e_hoveritems","1",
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
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder s, int max);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  public delegate bool EnumProc(IntPtr hWnd, IntPtr p);
  public struct RECT { public int Left, Top, Right, Bottom; }

  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {
    public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public MOUSEINPUT mi; }
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] p, int cb);
  public static void MoveAbs(int x, int y, int sw, int sh) {
    if (x < 0) x = 0; if (y < 0) y = 0;
    INPUT[] inp = new INPUT[1];
    inp[0].type = 0;
    inp[0].mi.dx = (int)(x * 65535.0 / (sw - 1));
    inp[0].mi.dy = (int)(y * 65535.0 / (sh - 1));
    inp[0].mi.dwFlags = 0x8000 | 0x0001; // ABSOLUTE | MOVE
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Click() {
    INPUT[] dn = new INPUT[1]; dn[0].type = 0; dn[0].mi.dwFlags = 0x0002; // LEFTDOWN
    SendInput(1, dn, Marshal.SizeOf(typeof(INPUT)));
    System.Threading.Thread.Sleep(60);
    INPUT[] up = new INPUT[1]; up[0].type = 0; up[0].mi.dwFlags = 0x0004; // LEFTUP
    SendInput(1, up, Marshal.SizeOf(typeof(INPUT)));
  }
  public static IntPtr FocusGame() {
    IntPtr game = IntPtr.Zero;
    EnumWindows(delegate(IntPtr h, IntPtr p) {
      if (!IsWindowVisible(h)) return true;
      StringBuilder sb = new StringBuilder(256);
      GetWindowTextW(h, sb, 256);
      string t = sb.ToString();
      if (t.Length == 0) return true;
      if (t == "Dota 2") { game = h; }
      else { ShowWindow(h, 6); }
      return true;
    }, IntPtr.Zero);
    if (game != IntPtr.Zero) {
      ShowWindow(game, 9);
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
  $hwnd = [AWIn]::FocusGame()
  $r = New-Object AWIn+RECT
  if ($hwnd -ne [IntPtr]::Zero -and [AWIn]::GetWindowRect($hwnd, [ref]$r)) {
    return @{ ok = $true; x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top) }
  }
  return @{ ok = $false; x = 0; y = 0; w = 1280; h = 720 }
}
# Glide onto the target in small steps — Panorama hover detection may need a
# stream of WM_MOUSEMOVEs, not one absolute jump (candidate reason the earlier
# 2-step sweep saw nothing anywhere).
function Invoke-HoverProbe([string]$name, [double]$fx, [double]$fy, [bool]$click) {
  $g = Get-GameRect
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  [AWIn]::FocusGame() | Out-Null
  Start-Sleep -Milliseconds 300
  $x = $g.x + [int]($g.w * $fx); $y = $g.y + [int]($g.h * $fy)
  for ($i = 10; $i -ge 0; $i--) {
    [AWIn]::MoveAbs(($x - $i * 12), ($y - $i * 6), $screen.Width, $screen.Height)
    Start-Sleep -Milliseconds 60
  }
  Start-Sleep -Milliseconds 1900
  Save-Shot ("hv_{0}" -f $name)
  if ($click) {
    [AWIn]::Click()
    Start-Sleep -Milliseconds 900
    Save-Shot ("hvclick_{0}" -f $name)
  }
  "probe $name at $x,$y done" | Add-Content $result
}

# Wait for the match to be well underway (horn ~t+120, items granted ~t+150)
$elapsed = 0
while ($elapsed -lt 210) {
  Start-Sleep -Seconds 30
  $elapsed += 30
  [AWIn]::FocusGame() | Out-Null
  Save-Shot ("load_{0:d3}s" -f $elapsed)
}

# --- probe matrix (window-relative fx,fy at 1280x720 windowed) ---
# vanilla HUD surfaces
Invoke-HoverProbe "topbar_clock"   0.500 0.055 $false
Invoke-HoverProbe "gold_display"   0.045 0.955 $false
Invoke-HoverProbe "tp_slot"        0.742 0.940 $false
# native ability bar
Invoke-HoverProbe "ability_q"      0.415 0.888 $false
Invoke-HoverProbe "ability_w"      0.450 0.888 $false
# native inventory (slot0 = blink vanilla, slot1 = dual arrows custom)
Invoke-HoverProbe "inv_slot0"      0.636 0.870 $false
Invoke-HoverProbe "inv_slot1"      0.672 0.870 $false
# our panorama panels
Invoke-HoverProbe "skills_pill"    0.500 0.215 $false
Invoke-HoverProbe "shoprow_ward"   0.085 0.342 $false
# click probes (Carlos: "cannot select nothing")
Invoke-HoverProbe "click_ability_q" 0.415 0.888 $true
Invoke-HoverProbe "click_inv_slot0" 0.636 0.870 $true

"probes done, killing game" | Add-Content $result
if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }

# console log scan
if (Test-Path $log) {
  $lines = Get-Content $log
  "console.log lines: $($lines.Count)" | Add-Content $result
  "--- MARKERS ---" | Add-Content $result
  ($lines | Select-String -Pattern "AW-[A-Z]+|HOVERITEMS|Archer Wars Hud loaded|Script Error" | ForEach-Object { $_.Line } | Select-Object -First 60) | Add-Content $result
} else {
  "NO console.log produced" | Add-Content $result
}
"hover-smoke done $(Get-Date -Format o)" | Add-Content $result
