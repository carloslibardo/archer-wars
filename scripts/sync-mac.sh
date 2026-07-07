#!/usr/bin/env bash
# Sync freshly-built addon artifacts into the local Dota 2 addon dir on macOS.
#
# WHY THIS EXISTS: the repo `game/` and `content/` dirs are DETACHED real dirs
# (the install.js junction was lost), so `bun run build` writes lua/panorama
# into the REPO but Dota loads the SEPARATE addon copy under Steam. Result:
# you rebuild, relaunch, and see yesterday's game ("still broken"). Run this
# after every build to push the fresh artifacts into what Dota actually reads.
#
# Panorama (content/panorama) + lua (game/scripts) + loc (game/resource) are
# read live from these dirs — NO Source2 recompile needed. Only the MAP vpk
# (dual-shop terrain/mountains) needs the VM (scripts/vm-buildmap.ps1); this
# script deliberately leaves game/maps + materials untouched.
set -euo pipefail

DOTA="$HOME/Library/Application Support/Steam/steamapps/common/dota 2 beta"
G="$DOTA/game/dota_addons/archer_wars"
C="$DOTA/content/dota_addons/archer_wars"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

[ -d "$G" ] || { echo "ERROR: game addon dir not found: $G"; exit 1; }
[ -d "$C" ] || { echo "ERROR: content addon dir not found: $C"; exit 1; }

rsync -a "$ROOT/game/scripts/"    "$G/scripts/"    && echo "synced game/scripts (lua + npc kv)"
rsync -a "$ROOT/game/resource/"   "$G/resource/"   && echo "synced game/resource (loc / tooltips)"
rsync -a "$ROOT/content/panorama/" "$C/panorama/"  && echo "synced content/panorama (shop, HUD, tooltips)"
cp "$ROOT/game/addoninfo.txt"     "$G/addoninfo.txt" && echo "synced addoninfo.txt"

echo ""
echo "DONE. FULLY QUIT Dota (leave to dashboard, or restart the client) then"
echo "re-launch the addon — custom-game lua/panorama is cached at game-load,"
echo "a simple 'reload' is NOT enough."
