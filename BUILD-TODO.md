# BUILD-TODO — verification steps NOT run on the scaffolding machine

This branch (`scaffold-code`) was assembled without running any installs or
builds (per repo rule: no local Mac builds). Everything below must be run on
remote infra (coder VM or GitHub Actions CI) before this is trusted to be
correct.

## 1. First-time bootstrap (required before CI's `--frozen-lockfile` will work)

The ModDota template ships an **npm** `package-lock.json`; this scaffold
deleted it because the project uses `bun` (per repo convention) and the
`package.json` `name` field changed (`"" → "archer_wars"`, plus a new
`vitest` devDependency was added). There is **no committed bun lockfile
yet**. `.github/workflows/ci.yml` runs `bun install --frozen-lockfile`,
which will fail on the very first run with no lockfile present.

Run once, then commit the generated lockfile:

```bash
cd archer-wars
bun install                 # generates bun.lock (or bun.lockb)
git add bun.lock             # or bun.lockb, whichever bun emits
git commit -m "chore: commit bun lockfile"
git push
```

After that, CI's `--frozen-lockfile` step will succeed on subsequent pushes
(as long as `package.json` and the lockfile are edited together going
forward).

## 2. Full verification sequence (mirrors `.github/workflows/ci.yml`)

```bash
bun install --frozen-lockfile        # after step 1 above
bunx tsc --noEmit -p src/vscripts/tsconfig.json
bunx tsc --noEmit -p src/panorama/tsconfig.json
bun run build                        # runs both build:panorama + build:vscripts (tstl)
bunx vitest run --passWithNoTests
```

Expected:
- `tsc --noEmit` clean on both projects.
- `bun run build` emits `.lua` files under `game/scripts/vscripts/**` and
  compiled JS under `content/panorama/scripts/custom_game/**`.
- `vitest run` → 4 passing tests in `src/vscripts/lib/__tests__/score.test.ts`.

## 3. Specific things to double-check on first real build

- **`postinstall` addon linking is a no-op here.** `scripts/install.js`
  only symlinks `game/` and `content/` into a real Steam/Dota install if
  one is found (`@moddota/find-steam-app`). On a Mac/Linux CI runner with
  no Dota installed, `postinstall` will just print "No Dota 2 installation
  found. Addon linking is skipped." and do nothing — this is expected and
  fine for typecheck/build/test purposes. Real in-game verification only
  happens on the Windows GPU VM (Plan Tasks 8-10, out of this branch's
  scope).
- **Addon name comes from `package.json`'s `name` field** (`scripts/utils.js:getAddonName()`),
  not from any directory literally named `dota_addons/archer_wars` in this
  repo. It is now set to `"archer_wars"`. Do not rename the `game/`/`content/`
  top-level folders — the template's own tooling relocates them into
  `<dota>/game/dota_addons/archer_wars` and `<dota>/content/dota_addons/archer_wars`
  only at `postinstall` time, on a machine where Dota 2 is actually installed.
- **Verify `@moddota/dota-lua-types` actually exports these exact global
  names** used in `src/vscripts/GameMode.ts` and
  `src/vscripts/abilities/archer_arrow.ts` — I could not run `tsc` to
  confirm: `DotaTeam.CUSTOM_1`..`CUSTOM_8`, `EntityKilledEvent`,
  `GameRules.SetGoldTickTime`, `GameRules.SetDaynightCycleDisabled`,
  `GameRules.GetGameModeEntity().SetCustomGameForceHero`,
  `.SetFixedRespawnTime`, `.SetAnnouncerDisabled`, `.SetBuybackEnabled`,
  `UnitTargetTeam.ENEMY`/`UnitTargetType.HERO`, `DamageTypes.PURE`,
  `ApplyDamage`, `ProjectileManager.CreateLinearProjectile`. These names
  were taken from the plan verbatim and cross-checked against the
  template's own `earthbind_ts_example.ts`, but the plan itself flags that
  the types package is the source of truth — if `tsc` flags any of them,
  fix to the typed name (do not silently `as any` past it).
- **`CustomNetTables.SetTableValue("archer_wars_score", ...)` typing.**
  This scaffold took the plan's "escape hatch" option: declared
  `interface CustomNetTableDeclarations { archer_wars_score: Record<string, { kills: number }> }`
  in `src/vscripts/types.d.ts` instead of using `as never` casts at the
  call site. Confirm `@moddota/dota-lua-types`'s `CustomNetTables` type
  actually keys off a global `CustomNetTableDeclarations` interface with
  this shape (checked against the pattern the plan describes; not
  verified by an actual compile).

## 4. Deviation flagged for a bug in the plan text (already fixed here)

Plan Task 7's code snippet sets `const FORCED_HERO = "npc_dota_hero_drow_ranger";`
— the **vanilla** hero name. But Task 6's KV override creates a **new**
hero entry named `npc_dota_hero_drow_ranger_custom` (via
`"override_hero" "npc_dota_hero_drow_ranger"` inside
`"npc_dota_hero_drow_ranger_custom" { ... }"`), which is what actually
carries the `archer_arrow` ability + the 1/1 attack damage override. If
`GameMode.ts` forces the vanilla hero name, players would spawn as a
stock Drow Ranger with her real kit and real attack damage — the whole
skillshot-only core loop would silently not apply.

This scaffold sets `FORCED_HERO = "npc_dota_hero_drow_ranger_custom"`
(matching the KV override key) instead of copying the plan's literal
string. **Verify this is indeed the correct hero name to force** once
`bun run build` + an actual VM boot (Plan Tasks 8-10) can confirm it,
since this could not be tested here.

## 5. Things intentionally out of scope for this branch

Tasks 1, 2, 8, 9, 10 from the plan were not touched:
- `docs/research/` — owned by another agent, not touched.
- Windows GPU VM provisioning / sync-vm / smoke-test pipeline / blockout
  map — separate plan tasks, need the interactive Steam/Dota install
  checkpoint the plan calls out.
