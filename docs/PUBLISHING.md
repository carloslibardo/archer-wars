# Publishing Archer Wars to the Steam Workshop

This addon is a **fresh remake**. The original Workshop item (`358561265`) was
removed by Valve moderation, so there is **no existing item to update** — the
first publish must create a brand-new Workshop item.

## What "publish" actually is

For a Dota 2 custom game, publishing is two steps done by the Workshop Tools:

1. **Cook** — compile source content (`content/dota_addons/archer_wars`) into
   shipped form (maps `.vmap` → `.vpk`, materials, particles, etc.) plus the
   compiled Lua/JS under `game/dota_addons/archer_wars`.
2. **Upload** — push the cooked addon to Steam UGC under a Workshop item ID.

Valve ships **no headless/CLI publish** — only the in-tool GUI "Publish" button
drives both steps. That is the ceiling on automation (see below).

## Terrain must be baked before every publish

The compiled map (`.vmap`/`.vpk`) is never committed — it's a VM-only build
artifact (see `mapgen/NOTES.md`). Run `scripts/vm-buildmap.ps1` on the VM
**before** `scripts/publish.ps1` or the GUI Publish flow; otherwise the
published Workshop item cooks whatever map is currently sitting in
`content/maps/archer_wars.vmap`, which may still be the flat pre-terrain map.

## Prerequisites (one-time, Windows only)

- Windows with **Dota 2 + Workshop Tools** installed (multi-GB; the tools are a
  separate download in the Dota 2 beta branch).
- Steam logged in on that machine (Steam Guard / 2FA satisfied).
- Repo built locally: `bun install && bun run build`.

## First publish (manual GUI — required, cannot be automated)

1. `bun run launch` → Dota opens with `-tools -addon archer_wars`.
2. Tools menu → **Asset Publisher** (or the custom-game **Publish** flow).
3. Select the `archer_wars` addon, fill title / description / preview image
   (a preview image already lives in the repo — see the `(#6)` commit), set
   visibility, agree to the Workshop Legal Agreement.
4. Click **Publish**. Steam creates the item and returns a **published file ID**.
5. Record that ID in `workshop/archer_wars.vdf` (`publishedfileid`) and in
   `.env` as `ARCHER_WARS_WORKSHOP_ID` — this unlocks scripted updates.

## Updates after first publish (semi-automatable)

Once the item ID exists, `scripts/publish.ps1` can rebuild + re-cook + re-upload
to that same ID without the GUI:

```powershell
# On the Windows machine with tools + Steam session:
pwsh scripts/publish.ps1 -WorkshopId 1234567890
```

The script: `bun run build` → compile maps via `resourcecompiler.exe` →
`steamcmd +workshop_build_item workshop/archer_wars.vdf`.

> The steamcmd upload path for Dota custom games is community-validated, not
> Valve-documented. **Validate one manual run before trusting it in CI.** If the
> upload misbehaves, fall back to the GUI Publish button — the build+cook steps
> the script runs are still useful on their own.

## Tag → pipeline release (self-hosted runner only)

`git push --tags` cannot publish from GitHub-hosted runners: they have no Dota
tools and no Steam session. To wire a `v*` tag to a release you need a
**self-hosted GitHub Actions runner on the Windows machine** that has the tools
and a persistent Steam login. `.github/workflows/release.yml` is that pipeline —
disabled by default (`if: false`) until you register such a runner. Flip it on
only after `scripts/publish.ps1` has succeeded manually at least once.

## Summary of what IS automated today

| Step | Automated? | Where |
|------|-----------|-------|
| Build TS→Lua + panorama | ✅ | `bun run build`, CI on every push |
| Unit tests (117) | ✅ | vitest, CI on every push |
| Map cook + addon assembly | ⚠️ scriptable | `scripts/publish.ps1` (Windows) |
| First Workshop publish | ❌ manual | Dota Workshop Tools GUI |
| Subsequent updates | ⚠️ self-hosted only | `publish.ps1` / `release.yml` |
