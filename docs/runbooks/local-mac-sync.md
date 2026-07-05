# Local Mac test sync — VM build → Mac Dota addon dir

How to get the current `main` running in the retail Dota 2 client on the Mac,
without Workshop. Retail Dota loads **compiled** resources only, from
`game/dota_addons/archer_wars/` — and the compiler (`resourcecompiler.exe`)
is Windows-only, so panorama/map changes always need a VM pass. Lua
(`scripts/vscripts/**/*.lua`, TSTL output) and `scripts/custom_net_tables.txt`
are loaded as plain text — no resource compile, but TSTL still has to run.

## Topology

- **Build VM**: GCP `archer-wars-dev` (project `<gcp-project-id>`, zone
  `us-central1-a`), Windows + T4 GPU. Repo checkout at `C:\aw\archer-wars`,
  junctioned into `C:\steamcmd\steamapps\common\dota 2 beta\{content,game}\dota_addons\archer_wars`.
- **Mac install target**:
  `~/Library/Application Support/Steam/steamapps/common/dota 2 beta/game/dota_addons/archer_wars/`
  (only `game/` matters for retail; `content/` is tools-only).
- **Access**: IAP tunnel → SSH (PowerShell on the other end — use `;`, never `&&`).

## Steps

```bash
# 0. Start VM if stopped + open tunnel (leave running in background)
gcloud compute instances start archer-wars-dev --project=<gcp-project-id> --zone=us-central1-a
gcloud compute start-iap-tunnel archer-wars-dev 22 \
  --local-host-port=localhost:2222 --project=<gcp-project-id> --zone=us-central1-a &

SSH='ssh -p 2222 -i <key> -o IdentitiesOnly=yes -o StrictHostKeyChecking=no builder@localhost'
```

```bash
# 1. Sync repo on VM to main (one-shot inline token — NEVER persist a token on the VM)
$SSH "cd C:\aw\archer-wars; git -c credential.helper= fetch https://x-access-token:\$(gh auth token)@github.com/carloslibardo/archer-wars.git main; git reset --hard FETCH_HEAD" \
  | grep -v x-access-token
```

```powershell
# 2. Build on VM (run via $SSH; sub-scripts individually — run-p trips on win+bun)
cd C:\aw\archer-wars
$env:Path += ";" + $env:USERPROFILE + "\.bun\bin"
& node_modules\.bin\tstl.exe --project src\vscripts\tsconfig.json   # Lua
& node_modules\.bin\tsc.exe  --project src\panorama\tsconfig.json   # Panorama JS
```

```powershell
# 3. Resource-compile changed panorama/map files (via $SSH)
# GOTCHA: `-a -i <dir>\*` reports "ERROR: 0 compiled" over SSH — compile files EXPLICITLY.
$Dota = "C:\steamcmd\steamapps\common\dota 2 beta"
$rc   = Join-Path $Dota "game\bin\win64\resourcecompiler.exe"
& $rc -i "$Dota\content\dota_addons\archer_wars\panorama\scripts\custom_game\<file>.js"
& $rc -i "$Dota\content\dota_addons\archer_wars\panorama\styles\custom_game\<file>.css"
& $rc -i "$Dota\content\dota_addons\archer_wars\panorama\layout\custom_game\hud.xml"
# Map changed? & $rc -i "...\content\dota_addons\archer_wars\maps\archer_wars.vmap"
# Verify: game\dota_addons\archer_wars\panorama\...\<file>.vjs_c timestamp is fresh.
```

```powershell
# 4. Stage + zip on VM (via $SSH)
$g = Join-Path $Dota "game\dota_addons\archer_wars"
robocopy $g "C:\aw-deliver\archer_wars" /E /XF tools_thumbnail_cache.sqlite3 tools_thumbnail_cache.sqlite3-shm tools_thumbnail_cache.sqlite3-wal tools_asset_info.bin
Compress-Archive -Path "C:\aw-deliver\archer_wars" -DestinationPath "C:\aw-deliver.zip" -Force
Get-FileHash C:\aw-deliver.zip -Algorithm MD5
```

```bash
# 5. Pull to Mac + install (md5 must match step 4)
scp -P 2222 -i <key> builder@localhost:C:/aw-deliver.zip /tmp/aw-deliver.zip
md5 -q /tmp/aw-deliver.zip
# GOTCHA: Windows Compress-Archive uses backslash separators → macOS unzip
# extracts dirs WITHOUT the exec bit. chmod before rsync or everything 403s.
unzip -q /tmp/aw-deliver.zip -d /tmp/aw-unpack && chmod -R u+rwX /tmp/aw-unpack
D="$HOME/Library/Application Support/Steam/steamapps/common/dota 2 beta/game/dota_addons"
rsync -a --delete --chmod=Du+rwx,Fu+rw /tmp/aw-unpack/archer_wars/ "$D/archer_wars/"
```

```bash
# 6. Stop VM when done (cost)
gcloud compute instances stop archer-wars-dev --project=<gcp-project-id> --zone=us-central1-a
```

## Launch on Mac

Steam → Dota 2 → play a lobby with the local addon:
console (`\``) → `dota_launch_custom_game archer_wars archer_wars`
(enable console: Steam launch options `-console`).

**If a stale Workshop copy of the addon is subscribed, it shadows the local
dir** — unsubscribe from the Workshop item before testing local builds.

## Terrain map only (lighter than a full sync)

If only `mapgen/arena.json` (or spawn geometry) changed and `scripts/vm-buildmap.ps1`
has already been run on the VM, the recompiled vpk can be pulled directly
instead of the full stage/zip/rsync dance above:

```bash
scp -P 2222 -i <key> \
  "builder@localhost:C:/steamcmd/steamapps/common/dota 2 beta/game/dota_addons/archer_wars/maps/archer_wars.vpk" \
  "$HOME/Library/Application Support/Steam/steamapps/common/dota 2 beta/game/dota_addons/archer_wars/maps/archer_wars.vpk"
```

This only refreshes the map — panorama/Lua changes still need the full sync
(steps 1–5) or their own targeted resource-compile + copy.

## Steam accounts (the eviction problem)

One Steam account = one active game/tools session. Logging into Steam on the
Mac evicts the VM's session mid-build and vice versa. Fix: the VM uses a
**dedicated free Steam account** (Dota 2 is F2P; Workshop Tools install fine).
Limitation: limited accounts (< $5 spent) cannot *publish* Workshop items —
publishing stays a one-time manual GUI step from the main account
(see `docs/PUBLISHING.md`).
