# scripts/publish-prod.ps1 -- one-shot prod republish for Archer Wars on the VM.
# Compiles TS->Lua + panorama, bakes terrain, cooks the addon, and uploads to the
# EXISTING Workshop item via steamcmd, PRESERVING public visibility + preview.
#
# Not a general tool: encodes the VM-specific facts publish.ps1 gets wrong
# (Dota under C:\steamcmd not Program Files; run-p broken -> per-script bun run).
param(
  [string]$Dota       = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Repo       = "C:\aw\archer-wars",
  [string]$Addon      = "archer_wars",
  [long]  $WorkshopId = 3768134773,
  [Parameter(Mandatory=$true)]
  [string]$SteamUser,
  # Full path: steamcmd is NOT on the VM PATH, so a bare `steamcmd` call
  # silently no-ops (PowerShell errors under $ErrorActionPreference=Continue,
  # $LASTEXITCODE stays 0 from the prior cook -> false "PUBLISH OK", nothing
  # uploaded). Verified 2026-07-24. Invoke the resolved exe.
  [string]$SteamCmd   = "C:\steamcmd\steamcmd.exe"
)
# Continue (not Stop): native tool stderr via 2>&1 wraps as a terminating
# NativeCommandError under Stop and aborts before the $LASTEXITCODE gates.
$ErrorActionPreference = "Continue"
$result = "C:\aw-publish-result.txt"
function Log($m) { "$((Get-Date -Format o))  $m" | Tee-Object -FilePath $result -Append | Out-Null; Write-Host $m }
"publish-prod start $(Get-Date -Format o)" | Out-File $result -Encoding utf8

$win64      = Join-Path $Dota "game\bin\win64"
$rc         = Join-Path $win64 "resourcecompiler.exe"
$contentSrc = Join-Path $Dota "content\dota_addons\$Addon"
$gameOut    = Join-Path $Dota "game\dota_addons\$Addon"

foreach ($p in @($Dota, $rc, $contentSrc, $gameOut, $Repo)) {
  if (-not (Test-Path $p)) { Log "FATAL missing: $p"; "PUBLISH FAIL: missing $p" | Add-Content $result; exit 2 }
}

Set-Location $Repo
Log "HEAD: $(git rev-parse --short HEAD)"

# 1) TS -> Lua (single script; avoids the broken run-p)
Log "== build:vscripts (tstl)"
& bun run build:vscripts 2>&1 | Select-Object -Last 6 | ForEach-Object { Log $_ }
if ($LASTEXITCODE -ne 0) { Log "FATAL tstl exit=$LASTEXITCODE"; exit 3 }

# 2) Panorama TS -> JS
Log "== build:panorama (tsc)"
& bun run build:panorama 2>&1 | Select-Object -Last 6 | ForEach-Object { Log $_ }
if ($LASTEXITCODE -ne 0) { Log "FATAL tsc exit=$LASTEXITCODE"; exit 4 }

# 3) modifier globals injection
Log "== inject-modifier-globals"
& bun scripts/inject-modifier-globals.ts 2>&1 | Select-Object -Last 4 | ForEach-Object { Log $_ }
if ($LASTEXITCODE -ne 0) { Log "FATAL inject exit=$LASTEXITCODE"; exit 5 }

# 4) Bake terrain (genmap -> dmxconvert -> vpk). Must precede the cook or the
#    item ships whatever vmap is sitting in content/maps.
Log "== buildmap (terrain bake)"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Repo "scripts\vm-buildmap.ps1") 2>&1 | Select-Object -Last 6 | ForEach-Object { Log $_ }
if (-not (Test-Path (Join-Path $gameOut "maps\$Addon.vpk"))) { Log "FATAL no map vpk after buildmap"; exit 6 }

# 5) Compile panorama panels content -> game *.v*_c
Log "== buildpanorama"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Repo "scripts\vm-buildpanorama.ps1") 2>&1 | Select-Object -Last 6 | ForEach-Object { Log $_ }

# 6) Cook the whole addon (particles/materials/soundevents/etc) into game/
Log "== cook (resourcecompiler -r full addon)"
& $rc -game (Join-Path $Dota "game\dota") -i "$contentSrc\*" -r 2>&1 | Select-Object -Last 12 | ForEach-Object { Log $_ }
Log "cook exit=$LASTEXITCODE"

# 7) Resolve the vdf: existing item, PUBLIC (0), preview UNCHANGED (empty path).
$content = ($gameOut -replace '\\', '\\')
$subject = (git log -1 --pretty=%s).Trim()
$note    = "build $(git rev-parse --short HEAD) -- $subject"
$vdf = @"
"workshopitem"
{
	"appid"           "570"
	"publishedfileid" "$WorkshopId"
	"contentfolder"   "$content"
	"visibility"      "0"
	"title"           "Archer Wars"
	"description"     "Skillshot-only 10-player FFA archer arena. 4 archer classes, 20 kills to win. Remake of the classic Dota 2 custom game."
	"changenote"      "$note"
}
"@
$vdfPath = Join-Path $Repo "archer_wars_publish.vdf"
Set-Content -Path $vdfPath -Value $vdf -Encoding ASCII
Log "vdf written -> $vdfPath (visibility 0, preview preserved)"

# 8) Upload. Cached Steam-Guard login for $SteamUser already approved on this VM.
if (-not (Test-Path $SteamCmd)) { Log "FATAL steamcmd not found: $SteamCmd"; "PUBLISH FAIL: no steamcmd at $SteamCmd" | Add-Content $result; exit 8 }
Log "== steamcmd workshop_build_item -> item $WorkshopId"
& $SteamCmd +login $SteamUser +workshop_build_item $vdfPath +quit 2>&1 | ForEach-Object { Log $_ }
$up = $LASTEXITCODE
Log "steamcmd exit=$up"
if ($up -ne 0) { "PUBLISH FAIL: steamcmd exit=$up" | Add-Content $result; exit 7 }

Log "PUBLISH OK item=$WorkshopId"
"PUBLISH DONE $(Get-Date -Format o)" | Add-Content $result
