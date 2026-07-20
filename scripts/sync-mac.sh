#!/usr/bin/env bash
# Sync freshly-built addon artifacts into the local Dota 2 addon dir on macOS.
#
# WHY THIS EXISTS: the repo `game/` and `content/` dirs are DETACHED real dirs
# (the install.js junction was lost), so `bun run build` writes lua/panorama
# into the REPO but Dota loads the SEPARATE addon copy under Steam. Result:
# you rebuild, relaunch, and see yesterday's game ("still broken"). Run this
# after every build to push the fresh artifacts into what Dota actually reads.
#
# lua (game/scripts) + loc (game/resource) ARE read live from these dirs — no
# recompile needed. PANORAMA IS NOT: a normally-launched (non -tools) addon
# serves COMPILED panorama from game/…/panorama/*.v{xml,css,js}_c, so editing
# content/panorama source and re-syncing does NOTHING until resourcecompiler
# rebuilds those on the VM (scripts/vm-buildpanorama.ps1 → pull game/panorama
# back). Same for the MAP vpk (scripts/vm-buildmap.ps1). This script still
# copies content/panorama so the VM/tools have fresh source, but the running
# game only picks up UI changes after the VM compile.  (Root cause of the
# 2026-07-08 "hotkeys / shop panel still stale after sync" report.)
set -euo pipefail

DOTA="$HOME/Library/Application Support/Steam/steamapps/common/dota 2 beta"
G="$DOTA/game/dota_addons/archer_wars"
C="$DOTA/content/dota_addons/archer_wars"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

[ -d "$G" ] || { echo "ERROR: game addon dir not found: $G"; exit 1; }
[ -d "$C" ] || { echo "ERROR: content addon dir not found: $C"; exit 1; }

# Retail macOS needs the chunk-scope expose shim in every compiled modifier
# (see scripts/inject-modifier-globals.ts) — dev --watch bypasses the build
# hook, so always inject before shipping lua to the client. Idempotent.
bun "$ROOT/scripts/inject-modifier-globals.ts"

rsync -a "$ROOT/game/scripts/"    "$G/scripts/"    && echo "synced game/scripts (lua + npc kv)"
rsync -a "$ROOT/game/resource/"   "$G/resource/"   && echo "synced game/resource (loc / tooltips)"
rsync -a "$ROOT/content/panorama/" "$C/panorama/"  && echo "synced content/panorama (shop, HUD, tooltips)"
cp "$ROOT/game/addoninfo.txt"     "$G/addoninfo.txt" && echo "synced addoninfo.txt"

echo ""
echo "DONE. FULLY QUIT Dota (leave to dashboard, or restart the client) then"
echo "re-launch the addon — custom-game lua/panorama is cached at game-load,"
echo "a simple 'reload' is NOT enough."
