# R10 Playtest Feedback Batch — Design Spec (2026-07-08)

Carlos's R10 Mac playtest (post-`eb69475`: shop window + visible hawk confirmed) produced 4 work items. Directive: "use github speckit to debug, plan and spec all these changes." Execution model (unchanged from R9): Opus orchestrates; spec first, then file-disjoint sonnet executors + a sonnet reviewer gate; orchestrator deploys.

## Confirmed state going in

- Shop obelisk window works (R9 shipped).
- Scout bird now renders a `beastmaster_hawk` model (R9), but it is **stationary, 20s, not owner-controlled** — not what Carlos wanted.
- Grapple pull (`modifier_grapple_pull`) now actually pulls (R9 `ApplyHorizontalMotionController` fix) — verified in code; but pull-only with no damage/payoff.
- Auto-level (`systems/autoLevel.ts`) + kill XP (`GameMode.ts` `KILL_BOUNTY_XP=120`) are wired and correct; abilities DO upgrade with hero level. Floor `SLOT_BASELINE=[1,1,1,1,1,0]` (R9) makes all non-ult skills castable at level 1 by design.

## Item 1 — Scout Bird should be a controllable flying scout for a few seconds (DESIGN CHANGE)

**Report:** "owl now has some asset, but is not the owl — I was expecting a owl controlable for a few seconds - giving me the vision."

**Root cause:** `npc_archer_scout_bird` is `MovementCapabilities DOTA_UNIT_CAP_MOVE_NONE`, `MovementSpeed 0`, spawned but never handed to the player; `archer_scout_bird.ts` sets vision + a 20s kill timer only. So it sits still and cannot be flown.

**Design change (v2):**
- Unit KV: `MovementCapabilities DOTA_UNIT_CAP_MOVE_FLY`, `MovementSpeed 350`, keep no-attack, keep 1 HP, add `"VisionDaytimeRange"`/`"VisionNighttimeRange" "900"` as KV defaults (still overridden in TS).
- Ability TS: after spawn, `bird.SetControllableByPlayer(playerId, true)` + `bird.SetOwner(caster)` so the owner can click-move it around to scout; keep `modifier_archer_fade` (invisible to enemies — a cloaked scout). Owner still sees + controls it.
- Duration: 20 → **8s** ("a few seconds"). Bird auto-dies at expiry (existing timer).
- Model stays `beastmaster_hawk` — there is no stock Dota **owl** model; a bespoke owl is out of scope (v1 principle: no custom model work). Documented; revisit only if Carlos insists.
- Loc (`addon_english.txt` + `addon_brazilian.txt`, keep single UTF-8 BOM, mirror token sets): rewrite `DOTA_Tooltip_ability_archer_scout_bird_Description` → en `"Summon a cloaked scout hawk you can fly around for 8 seconds, revealing the area. Invisible to enemies."`; pt-BR `"Invoca um falcão batedor camuflado que você controla por 8 segundos, revelando a área. Invisível para os inimigos."`

**Acceptance:** F spawns a hawk the owner can select and move; it grants vision as it flies; dies after ~8s; enemies never see it. Localization tests green.

## Item 2 — Shadow's W (Hook) and R (Grapple Volley) are not useful (DESIGN CHANGE)

**Report:** "how W and R works for shadow? I could't make it useful in any way."

**Root cause:** post-R9 the hook lands and physically pulls the enemy to the caster, but it deals **no damage and leaves no disable** — the target is free to walk away the instant the pull ends. A no-payoff skillshot in a ranged-archer FFA reads as pointless.

**Design change:** turn the grapple into a damaging combo-initiator (its War3 / dossier role):
- On projectile hit: deal `damage` (magical, `ApplyDamage`) in addition to applying the pull.
- At the END of the pull (arrival within 40u, or `pull_duration` elapsed — NOT on interrupt/purge), apply a brief STUN via a new lightweight `modifier_grapple_stun` so Shadow can follow up with arrows. Interrupt/preempt must NOT stun (fairness).
- Values (`npc_abilities_custom.txt` AbilityValues):
  - `archer_hook`: add `"damage" "80 120 160 200"`, `"stun_duration" "0.6"`.
  - `archer_grapple_volley`: add `"damage" "100"`, `"stun_duration" "0.8"`.
- This makes the loop: hook enemy → they are dragged in, take damage, land stunned → punish with Q/W. Grapple Volley becomes a 3-hook teamfight opener.

**Acceptance:** Hook an enemy → they take damage, get dragged to Shadow, and are briefly stunned on arrival; a hook that is body-blocked/purged mid-pull does not stun. Grapple Volley pulls + damages + stuns every hero its cone strikes.

## Item 3 — Skills should upgrade as level increases, not sit at level 1 (BALANCE/FEEL)

**Report:** "current everyone has all skills on level 1 / keep it being upgradable by you increasing level."

**Root cause (debug):** the auto-level mechanic is correct — `AutoLevel` listens to `dota_player_gained_level` and raises Q/W (max 4) and R (max 2) per `plannedAbilityLevels`. Heroes gain XP only from kills (`KILL_BOUNTY_XP=120`). A player with ~0 kills stays at hero level 1–2, where every non-ult slot is already at its floor of 1 and nothing has climbed yet. So "everyone level 1" is a **low-XP artifact**, not a frozen system — but it makes progression invisible early.

**Change (make progression felt, low risk):**
- Bump `KILL_BOUNTY_XP` 120 → **160** so a couple kills visibly bumps Q/W.
- Add an instrumentation `print("[AUTOLEVEL] <hero> lvl N → slots [...]")` in `AutoLevel.apply` when any slot is raised, so future logs confirm upgrades fire.
- Keep the level-1 floor (R9 hotkey fix) and the priority plan unchanged.

**Acceptance:** killing enemies visibly raises Q/W levels within a match; auto-level upgrades appear in the server log. No regression to the level-1 castability floor.

## Item 4 — Hard stop at map boundaries (BUG)

**Report:** "in the boundries of the map - people can go there to avoid be killed - it should't work - should have a hard stop on the boundries - it's a current glitch." (Screenshot: hero parked at the rocky map edge over the void.)

**Root cause:** the arena's blocking rim exists only in the (mesh-generated) terrain; the live playable surface is effectively open and only the **camera** is clamped (`cameraBound`, jul07 "map looks infinite"). Nothing clamps hero *movement*, so players walk out to the edge/void and camp safely.

**Design:** a runtime movement leash, independent of GridNav/mesh correctness.
- New `systems/mapBounds.ts`: a repeating 0.25s think that iterates every player's alive hero; if `distFromCenter(pos) > MAX_PLAY_RADIUS`, snap it back onto the boundary circle (`FindClearSpaceForUnit` at the clamped point) and `Stop()` its orders.
- `MAX_PLAY_RADIUS = ARENA.rim.inner` (4300) — the field edge, just inside the rim wall; add it as a derived export in `arenaManifest.ts` (`export const MAX_PLAY_RADIUS = ARENA.rim.inner;`) plus a pure `clampToArena(pos): {x,y,clamped}` helper so the geometry is unit-testable on Mac.
- Heroes only in v1 (summoned scout bird is short-lived and owner-flown; leashing it would fight the new control). Revisit if bird-out-of-bounds becomes an issue.

**Acceptance:** a hero driven past radius 4300 is immediately pushed back to the boundary and cannot camp the void; normal play inside the field is unaffected; `clampToArena` unit tests pass.

## Cross-cutting

- **Toolchain:** local allowed only: `bunx vitest run`, `bun run build`, `tsc --noEmit -p src/vscripts` / `-p src/panorama`. NO dev servers / Dota launches locally.
- **Loc files** `game/resource/addon_*.txt`: UTF-8 **with a single BOM**; en↔pt-BR token parity enforced by `tests/localization.test.ts`. Adding AbilityValues keys (`damage`, `stun_duration`) needs NO new value-label tokens (test only validates tokens that DO exist).
- **Deploy pipeline (orchestrator-only):** no panorama changes in this batch → lua/KV/loc ship via `scripts/sync-mac.sh` (live-read); no VM resourcecompiler round-trip needed. Executors do NOT commit or deploy.
- Executors own disjoint file sets (see plan); no fullscreen-hittest panels introduced (none touched).
