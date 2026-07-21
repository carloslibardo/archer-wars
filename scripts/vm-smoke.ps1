# Headless e2e smoke: compile addon resources, launch Dota in -tools mode with
# the bot harness engaged, let bots play the FFA loop, then scan the console log
# for script errors and the [E2E] win marker. Best autonomous approximation of a
# real playtest (no human in the client).
#
# Must run INSIDE the active console session (session 1) so the datacenter GPU
# initializes a DX11 device -- drive it via a scheduled task with an Interactive
# principal, not directly over SSH (session 0 has no display head).
param(
  [string]$Dota   = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Addon  = "archer_wars",
  [int]$Kills     = 5,      # e2e win threshold override (bounded smoke run)
  [int]$LoadSeconds = 360,  # GPU/asset warmup (~2min) + time for bots to reach $Kills
  [switch]$EngineDrive      # opt-in: drive smoke bots via the real BotEngine (production path) instead of the e2e homing loop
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
  # VM-only introspection: dumps every ability slot of each spawned archer, the
  # only way to see what the in-place base-hero override left behind (stock
  # npc_heroes.txt is packed compressed inside pak01 and cannot be read). Always
  # on for the smoke -- it is a diagnostic run by definition, and the markers
  # are what the scan below reads.
  "+archer_wars_vm_diag","1",
  "+archer_wars_e2e_engine_drive",$(if ($EngineDrive) { "1" } else { "0" }),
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

# Real-mouse click injection (class-card click-bug evidence, 2026-07-05):
# clicks are swept across the card rows of the class-select overlay so at
# least one lands on a card. Console log then discriminates: "[CS] click"
# means the card got the hit; "[CS] world-mouse" means the click fell through
# to the game world; neither means input never reached the game window.
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class AWMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr FindWindowW(string cls, string title);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
function Invoke-ClickSweep {
  param([string]$Tag)
  $hwnd = [AWMouse]::FindWindowW("SDL_app", $null)
  $r = New-Object AWMouse+RECT
  if ($hwnd -ne [IntPtr]::Zero -and [AWMouse]::GetWindowRect($hwnd, [ref]$r) -and ($r.Right - $r.Left) -gt 100) {
    [AWMouse]::SetForegroundWindow($hwnd) | Out-Null
    $ox = $r.Left; $oy = $r.Top; $w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
  } else {
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $ox = 0; $oy = 0; $w = $b.Width; $h = $b.Height
  }
  "clicksweep $Tag window ox=$ox oy=$oy w=$w h=$h hwnd=$hwnd" | Add-Content $result
  Start-Sleep -Milliseconds 500
  foreach ($fy in @(0.34, 0.55)) {
    foreach ($fx in @(0.15, 0.29, 0.43, 0.57, 0.71, 0.85)) {
      $x = $ox + [int]($w * $fx); $y = $oy + [int]($h * $fy)
      [AWMouse]::SetCursorPos($x, $y) | Out-Null
      Start-Sleep -Milliseconds 250
      [AWMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)  # LEFTDOWN
      Start-Sleep -Milliseconds 60
      [AWMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)  # LEFTUP
      "clicksweep $Tag clicked $x,$y (fx=$fx fy=$fy)" | Add-Content $result
      Start-Sleep -Milliseconds 700
    }
  }
}

$elapsed = 0
while ($elapsed -lt $LoadSeconds) {
  Start-Sleep -Seconds 20
  $elapsed += 20
  # Two sweeps once the match is live (overlay shows from PRE_GAME): one
  # early, one later in case the first ran before the HUD finished loading.
  if ($elapsed -eq 140 -or $elapsed -eq 220) { Invoke-ClickSweep -Tag "t$elapsed" }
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

  "--- CS PANORAMA (wired/click/world-mouse + last heartbeats) ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[CS\] (wired|click|sent|world-mouse)" | ForEach-Object { $_.Line }) | Add-Content $result
  ($lines | Select-String -Pattern "\[CS\] localId" | ForEach-Object { $_.Line } | Select-Object -Last 5) | Add-Content $result

  "--- AW UI DIAG (loc/hero probes + kit card / shop tooltip) ---" | Add-Content $result
  ($lines | Select-String -Pattern "AW-[A-Z]+|Archer Wars Hud loaded|cameraClamp loaded" | ForEach-Object { $_.Line }) | Add-Content $result

  "--- GAMERULES STATE ---" | Add-Content $result
  ($lines | Select-String -Pattern "entering state 'DOTA_GAMERULES" | ForEach-Object { $_.Line }) | Add-Content $result

  # VM DIAG: the ability-slot dump is the only way to see what the in-place
  # base-hero override left behind (stock npc_heroes.txt is packed compressed
  # and unreadable). Read it against lib/inheritedAbilities.ts -- an entry that
  # is neither ours, nor a talent, nor a stock map ability is a leak, and the
  # strip below should have removed it before the hero was playable.
  #
  # There is deliberately NO soundevent check here. A red test on 2026-07-20
  # pushed a bogus event name through a full run and the engine logged nothing
  # at all, so no log-scan can tell a good name from a garbage one. Audibility
  # needs a human with audio; the checklist is EMITTED_SOUNDEVENTS.
  "--- VM DIAG: ABILITY SLOTS ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[VMDIAG\] slot" | ForEach-Object { $_.Line }) | Add-Content $result

  # Which projectile-hit callback the engine dispatches. The four damaging arrow
  # abilities implement both OnProjectileHitHandle and OnProjectileHit; only the
  # Handle variant identifies the projectile, which is what keys the elemental
  # charge per arrow. variant=handle is the expected answer; variant=plain means
  # damage still lands but overlapping casts repaint in-flight arrows. No line at
  # all, with arrows landing, means neither hook ran. See lib/projectileCallbackProbe.ts.
  "--- VM DIAG: PROJECTILE CALLBACK ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[VMDIAG\] projectile-callback" | ForEach-Object { $_.Line } | Select-Object -Unique) | Add-Content $result

  "--- VM DIAG: INHERITED ABILITY STRIP ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[AutoLevel\] stripping inherited" | ForEach-Object { $_.Line } | Select-Object -Unique) | Add-Content $result

  # Terrain layer: no modifier/zone script errors, and the e2e match still reaches a
  # winner (bots aren't stuck in water/ramps). $lines already holds the parsed
  # console.log; join it into one blob for substring checks. Consistent with the rest
  # of this evidentiary script, the verdict is written to $result here; the hard
  # failure (throw) is deferred to the very end so ALL evidence is flushed first.
  "--- TERRAIN ASSERTIONS ---" | Add-Content $result
  $logText = $lines -join "`n"
  if ($logText -match "modifier_terrain_tracker|modifier_in_water|modifier_high_ground" -and $logText -match "Script Error") {
    $terrainFail = "Terrain modifier script error detected in console.log"
  }
  elseif ($logText -notmatch "\[E2E\]") {
    $terrainFail = "E2E win marker missing -- bots may be stuck (check river/ramp pathing)"
  }
  # Positive geometry evidence: the e2e harness prints [E2E][TERRAIN] r/h samples
  # and terrainZones prints its runtime probe verdict. The court is flat by
  # design (GridNav rejects level transitions), so the raised-geometry check
  # uses the off-ramp WALL sample: it must sit >= half a tile level (64u)
  # above the field ring -- flat map fails here.
  $probeLines = $lines | Select-String -Pattern "\[E2E\]\[TERRAIN\] r=" | ForEach-Object { $_.Line }
  $probeLines | Add-Content $result
  ($lines | Select-String -Pattern "\[Terrain\] " | ForEach-Object { $_.Line }) | Add-Content $result
  if (-not $terrainFail) {
    $hs = @{}
    foreach ($pl in $probeLines) {
      if ($pl -match "r=(\d+) h=(-?[\d.]+)") { $hs[[int]$Matches[1]] = [double]$Matches[2] }
    }
    $wallH = $null
    if ($logText -match "\[E2E\]\[TERRAIN\] wall h=(-?[\d.]+)") { $wallH = [double]$Matches[1] }
    if (-not ($hs.ContainsKey(3800) -and $null -ne $wallH)) {
      $terrainFail = "terrain probe lines missing from console.log (e2e harness too old?)"
    }
    elseif (($wallH - $hs[3800]) -lt 64) {
      $terrainFail = "map renders FLAT: wall h=$wallH vs field h=$($hs[3800]) -- terrain not painted/compiled"
    }
    # Traversability: the e2e harness asks GridNav for a spawn-ring -> center
    # path. Geometry can be present yet impassable (gates missing from the
    # wall ring), invisible to the height probe -- this is the walkability proof.
    # Traversability gates on GridNav again, but only because the harness now
    # proves the API works before believing it: `path control 100u` asks for a
    # trivially-connected 100-unit hop and read TRUE on 2026-07-20, while all
    # four spawn-ring -> center spokes read FALSE in the same run. A working
    # pathfinder saying "no route" is a real answer, so it gates.
    elseif ($logText -notmatch "\[E2E\]\[TERRAIN\] path control 100u = true") {
      $terrainFail = "GridNav control query failed -- pathfinder is not answering on this map, so no spoke result can be trusted"
    }
    elseif ($logText -match "\[E2E\]\[TERRAIN\] path field->center = false") {
      $terrainFail = "GridNav cannot path spawn ring -> center on at least one spoke (control query passed) -- see 'path spoke' lines"
    }
    # Effect-level corroboration, recorded either way. Note this is NOT a
    # traversability gate: the e2e homing loop drives archers at each other,
    # not at the shop, so a large closest approach is normal. Its value is the
    # contrast -- 2026-07-20 archers stalled at 2290 from center, just outside
    # the 1800 inner ruin ring, which is what pointed at the ruins as the
    # blockage rather than the open field.
    # The harness prints a new line every time the record improves, so take the
    # MINIMUM across all of them -- -match alone would return the first, which
    # is the worst approach rather than the best.
    $approaches = $lines |
      Select-String -Pattern "\[E2E\]\[TERRAIN\] closest-to-center=(\d+)" |
      ForEach-Object { [int]$_.Matches[0].Groups[1].Value }
    if (-not $approaches) {
      "closest archer approach to center: no samples (harness too old?)" | Add-Content $result
    }
    else {
      $closest = ($approaches | Measure-Object -Minimum).Minimum
      "closest archer approach to center: $closest (spawn ring 3800, inner ruin ring 1800)" | Add-Content $result
    }
    # Per-ramp gate: field->center alone can detour through any one working
    # ramp; "ramps ok" is only true when EVERY entry->top path length stays
    # within 2x its direct span (no neighbor-ramp detours).
    elseif ($logText -match "\[E2E\]\[TERRAIN\] ramps ok = false") {
      $terrainFail = "one or more ramps not individually traversable (entry->top path detours)"
    }
    elseif ($logText -notmatch "\[E2E\]\[TERRAIN\] ramps ok = true") {
      $terrainFail = "per-ramp pathlen probe lines missing from console.log (e2e harness too old?)"
    }
    elseif ($logText -notmatch "zone effects enabled") {
      $terrainFail = "terrain zones did not engage despite geometry (gate regression)"
    }
  }
  if ($terrainFail) { "TERRAIN FAIL: $terrainFail" | Add-Content $result }
  else { "terrain assertions passed (geometry delta OK, zones engaged)" | Add-Content $result }
} else {
  "NO console.log produced (launch may have failed)" | Add-Content $result
}
"smoke done $(Get-Date -Format o)" | Add-Content $result
# End-of-run hard gate: fail the smoke (non-zero) only after all evidence is in $result.
if ($terrainFail) { throw $terrainFail }
