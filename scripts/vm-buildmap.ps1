# scripts/vm-buildmap.ps1 -- regenerate + compile the arena map from arena.json.
# Runs over SSH (no GUI needed -- resourcecompiler works headless for maps).
param(
  [string]$Dota  = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Repo  = "C:\aw\archer-wars",
  [string]$MapName = "archer_wars"
)
# Continue, not Stop: under Stop, any stderr line from the native tools below
# (python/dmxconvert/resourcecompiler via 2>&1) is wrapped as a terminating
# NativeCommandError and aborts before the $LASTEXITCODE gates run -- the exit
# codes are the real failure signal (same reasoning as vm-smoke.ps1).
$ErrorActionPreference = "Continue"
$win64   = Join-Path $Dota "game\bin\win64"
$result  = "C:\aw-buildmap-result.txt"
$mapsDir = Join-Path $Repo "content\maps"
$seedTxt = Join-Path $Repo "mapgen\seed\seed.vmap.txt"
$outTxt  = Join-Path $Repo "mapgen\out_terrain.vmap.txt"
"buildmap start $(Get-Date -Format o)" | Out-File $result -Encoding utf8

# one-time backup of the original flat map
$orig = Join-Path $mapsDir "$MapName.vmap"
$bak  = Join-Path $mapsDir ($MapName + "_flat_backup.vmap")
if ((Test-Path $orig) -and -not (Test-Path $bak)) {
  Copy-Item $orig $bak
  "backed up flat map to $bak" | Add-Content $result
}

# 1) paint terrain + spawn ring from arena.json
python (Join-Path $Repo "mapgen\genmap.py") --seed $seedTxt --out $outTxt `
  --spawns 10 --radius 3000 --terrain 2>&1 | Add-Content $result
if ($LASTEXITCODE -ne 0) { throw "genmap failed" }

# 2) kv2 text -> binary vmap (replaces the map source in content/)
& "$win64\dmxconvert.exe" -i $outTxt -o $orig -oe binary 2>&1 | Add-Content $result
if ($LASTEXITCODE -ne 0) { throw "dmxconvert failed" }

# 3) compile to vpk
$contentVmap = Join-Path $Dota "content\dota_addons\archer_wars\maps\$MapName.vmap"
& "$win64\resourcecompiler.exe" -i $contentVmap 2>&1 |
  Select-Object -Last 8 | Add-Content $result
if ($LASTEXITCODE -ne 0) { throw "resourcecompiler failed" }

$vpk = Join-Path $Dota "game\dota_addons\archer_wars\maps\$MapName.vpk"
$vpkItem = Get-Item $vpk
"vpk: $($vpkItem.Length) bytes, $($vpkItem.LastWriteTime)" | Add-Content $result
"buildmap done $(Get-Date -Format o)" | Add-Content $result
