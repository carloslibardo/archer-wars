# Publishing Archer Wars to the Steam Workshop

This addon is a **fresh remake**. The original Workshop item (`358561265`) was
removed by Valve moderation, so there was no existing item to update: a
brand-new one had to be created. That happened on 2026-07-19; the resulting ID
lives in `workshop/archer_wars.vdf` (`publishedfileid`) and in `.env`, and every
subsequent publish updates it rather than creating another.

## What "publish" actually is

For a Dota 2 custom game, publishing is two steps done by the Workshop Tools:

1. **Cook** — compile source content (`content/dota_addons/archer_wars`) into
   shipped form (maps `.vmap` → `.vpk`, materials, particles, etc.) plus the
   compiled Lua/JS under `game/dota_addons/archer_wars`.
2. **Upload** — push the cooked addon to Steam UGC under a Workshop item ID.

Both steps are scriptable, **including the first upload that creates the item**.
This document said the opposite until 2026-07-19 — see "First publish" below.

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

## First publish (scriptable — corrected 2026-07-19)

**This section used to say the first publish required the GUI and could not be
automated.** That was inherited from Valve's documentation and repeated
community advice, and it is wrong. On 2026-07-19 the first publish of this addon
was performed **entirely via steamcmd over SSH**, with no GUI anywhere in the
loop.

A `.vdf` whose `publishedfileid` is `0` tells steamcmd to **create** a new item
and return its ID:

```powershell
# On the VM, tunnel up (scripts/vm.sh ssh):
#   1. build the map:      scripts/vm-buildmap.ps1
#   2. compile:            tstl + tsc  (see scripts/vm.sh)
#   3. cook:               resourcecompiler.exe -game <...>\game\dota `
#                            -i <...>\content\dota_addons\archer_wars\* -r
#   4. resolve the vdf template into an absolute-path copy, then:
steamcmd +login <account> +workshop_build_item C:\path\to\archer_wars_publish.vdf +quit
```

Record the returned ID in `workshop/archer_wars.vdf` (`publishedfileid`) and in
`.env` as `ARCHER_WARS_WORKSHOP_ID`. Every later run then **updates** that item
instead of creating a duplicate.

### What is genuinely still manual

- **A Steam-Guard-approved session** on the machine running steamcmd. Do it once
  interactively; after that the cached login works non-interactively over SSH.
- **The Workshop Legal Agreement**, confirmed on steamcommunity.com under the
  owning account.
- **The visibility flip.** Publish with `"visibility" "2"` (hidden), verify the
  item, then make it public deliberately. Note that the public Steam Web API
  returns result 9 (`FileNotFound`) for anonymous queries against a hidden item —
  that is expected, not an error.

The GUI Publish flow (`bun run launch` → Tools → **Asset Publisher**) still
works and remains a fine fallback. It is simply no longer the only way to create
an item.

## The "Custom Game" tag — required for Arcade visibility (2026-08-05)

A public item **without the `Custom Game` workshop tag is invisible in the
in-game Arcade list**, while web Workshop pages and search still show it — which
makes the gap easy to miss. Every live custom game carries that tag (compare any
item via `GetPublishedFileDetails`: live games show
`tags: [{"tag": "Custom Game"}]`). The GUI Asset Publisher sets it
automatically; a pure-steamcmd pipeline never does, so this item sat public but
Arcade-invisible for two weeks.

Paths that **cannot** set the tag (all tried and verified failing):

- **steamcmd vdf** — a `"tags"` block or csv key in the `workshop_build_item`
  vdf is silently ignored: the upload commits, the tags stay empty.
- **steamcommunity.com owner controls** — no tag UI for app 570;
  `/sharedfiles/edititem` redirects away, `itemedittext` is title/desc only.
- **`IPublishedFileService/Update` Web API** — returns 401 for user access
  tokens (both the chat `clientjstoken` and the community `webapi_token`); the
  endpoint accepts publisher keys only.

The non-GUI path that **works**: `ISteamUGC` through the Steamworks flat API
against a logged-in Steam **client** — a metadata-only item update
(`StartItemUpdate` → `SetItemTags` → `SubmitItemUpdate`, EResult 1). That is
what `scripts/set-workshop-tags.py` does; it runs on a Mac with Steam open and
logged in as the item owner, borrowing Dota's own `libsteam_api.dylib`, and
touches nothing but the tags (content, preview, title, description all
preserved). Tags persist across later steamcmd republishes, so it is a one-time
fix per item.

```bash
# Steam client running + logged in as the owning account, then:
python3 scripts/set-workshop-tags.py            # Archer Wars, "Custom Game"
python3 scripts/set-workshop-tags.py <item_id> "Custom Game"
```

## Updates after first publish (same command)

Once the item ID exists, `scripts/publish.ps1` can rebuild + re-cook + re-upload
to that same ID without the GUI:

```powershell
# On the Windows machine with tools + Steam session:
pwsh scripts/publish.ps1 -WorkshopId 1234567890
```

The script: `bun run build` → compile maps via `resourcecompiler.exe` →
`steamcmd +workshop_build_item workshop/archer_wars.vdf`.

> The steamcmd path for Dota custom games is community-validated, not
> Valve-documented — that was true when it was only the update path, and it
> remains true now that it is also the creation path. **Validate one manual run
> before trusting it in CI.** If it misbehaves, fall back to the GUI Publish
> button; the build+cook steps the script runs are still useful on their own.

### Prod republish on the GPU VM — `scripts/publish-prod.ps1`

`publish.ps1` above is the generic script; the prod item is actually republished
with **`scripts/publish-prod.ps1`**, which encodes the VM-specific facts
`publish.ps1` gets wrong (Dota under `C:\steamcmd`, not Program Files; the broken
`run-p` replaced by per-script `bun run build:vscripts` / `build:panorama` +
`inject-modifier-globals`). It compiles TS→Lua + panorama, bakes terrain, cooks
the whole addon, writes a resolved `.vdf` (`visibility 0`, **no `previewfile`
line** so the preview is preserved), and uploads.

Run it **foreground, as `builder`, over the tunnel** (build+cook is ~30s; a
detached `Start-Process` has hung holding the result-file handle):

```powershell
# ssh builder@localhost -p 2222  (IAP tunnel up), then:
powershell -NoProfile -ExecutionPolicy Bypass `
  -File C:\aw\archer-wars\scripts\publish-prod.ps1 -SteamUser <steam-user>
```

Gotchas that have each cost a wasted VM spin — do not relearn them:

- **`-SteamUser <steam-user>` is mandatory.** The `#34` identifier scrub removed
  the hardcoded default, so the param is `[Parameter(Mandatory=$true)]`. Omit it
  and the script dies at param-bind (`missing mandatory parameters: SteamUser`)
  **before** it truncates `C:\aw-publish-result.txt` — the stale result file then
  looks unchanged, which is misleading.
- **steamcmd is not on the VM PATH.** The script (since `#37`) invokes the
  resolved `C:\steamcmd\steamcmd.exe` via a `$SteamCmd` param with a `Test-Path`
  guard. On any build **before** `#37`, a bare `& steamcmd` **silently no-ops** —
  PowerShell logs a not-found error but `$LASTEXITCODE` stays `0` from the prior
  cook, so the script prints a false `PUBLISH OK` and uploads nothing.
- **Always verify from outside the script.** Its own `PUBLISH OK` cannot be
  trusted (see above). Poll the Web API and confirm `time_updated` advanced and
  `visibility` is still `0`:

  ```bash
  curl -s -X POST "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/" \
    -d itemcount=1 -d 'publishedfileids[0]=3768134773'
  ```

- **steamcmd's first run after a self-update discards its `+` commands.** The
  updater relaunches, logs `CWorkThreadPool ... N items discarded`, and exits 0
  having uploaded nothing — which reads as success. Rerun the exact same
  command; the second run executes normally.
- The change note is derived from the HEAD commit (`#35`):
  `build <sha> -- <commit subject>`.
- steamcmd's cached, Steam-Guard-approved login for the owning account means no
  password is needed over SSH. Before any VM run, check the other concurrent
  session isn't mid-build (see `docs/runbooks/local-mac-sync.md`).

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
| Unit tests | ✅ | vitest + mapgen pytest, CI on every push |
| Map cook + addon assembly | ⚠️ scriptable | `scripts/publish.ps1` (generic) / `publish-prod.ps1` (VM) |
| First Workshop publish | ⚠️ scriptable | `steamcmd +workshop_build_item` with `publishedfileid 0` |
| Legal agreement + visibility flip | ❌ manual | steamcommunity.com, owning account |
| "Custom Game" tag (Arcade listing) | ⚠️ one-time, Mac + Steam client | `scripts/set-workshop-tags.py` (steamcmd/web/Web API all can't) |
| Prod republish | ⚠️ VM only | `scripts/publish-prod.ps1 -SteamUser <steam-user>` (see above) |

## Rotating the stats key

`src/vscripts/lib/statsConfig.ts` holds `STATS_BASE_URL` + `STATS_SHARED_SECRET`
in plaintext. That is deliberate: Valve hosts custom-game servers, there is no
server-side env to read, and the value ships inside the addon either way — any
downloader can read it out of the compiled Lua. It deters drive-by spam; it is
**not** a trust boundary (the backend's ranked gate + idempotency are).

The consequence, which is the part worth writing down: **rotating the key
requires an addon republish.** There is no server-side-only rotation. Plan it
with a release, not as a same-hour incident response.

Procedure:

1. Mint the new secret on the backend (`backend/`) and configure it there
   *alongside* the current one, so both are accepted for the overlap window.
2. Edit `STATS_SHARED_SECRET` (and `STATS_BASE_URL`, if the deployment moved)
   in `src/vscripts/lib/statsConfig.ts`. Never commit the value anywhere else —
   no scripts, no CI variables, no docs.
3. `bun run build` — the secret is compiled into
   `game/scripts/vscripts/lib/statsConfig.lua` (a gitignored build output).
4. Republish the addon: `scripts/publish.ps1` on the Windows machine (see
   "Updates after first publish" above). Nothing reaches players until this
   lands and their client picks up the new Workshop revision.
5. Wait out the overlap window — long enough for subscribed clients to update
   (Steam updates Workshop items on next launch, so hours, not minutes).
6. Invalidate the OLD secret server-side. Only now do stale clients stop being
   accepted; until step 6 they keep writing with the old key.

If the key must be killed immediately (abuse in progress), skip the overlap and
invalidate first — accept that every un-updated client silently loses
progression writes until step 4 propagates. The game itself still plays: all
progression HTTP is fail-open, and an empty `STATS_BASE_URL` disables it
entirely.
