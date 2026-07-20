# R11 Playtest Feedback Batch — Design Spec (2026-07-13)

Carlos's R11 Mac playtest (first session after the retail-macOS modifier-scope fix `c2d080f` — lua modifiers now apply on the Mac client) produced 3 work items. Brainstormed 2026-07-13; Carlos picked: cast-time roll, fused = 30% all-three-in-parallel, "Both" for the thin-skin fix.

## Confirmed state going in

- Retail macOS modifier fix shipped (`c2d080f`): grapple pull/stun and burn/frost/lightning debuffs now actually apply in Mac playtests. W/R grab + pull chain confirmed working by Carlos.
- Spec-004 US1 shipped "every fired arrow is skinned while an elemental bow is carried"; proc (debuff) is a separate roll at hit time: singles 15% (`proc_chance`), fused 25% + `all_proc_chance` sub-roll (all three).
- Spec-004 run ledger: frost (`drow_frost_arrow`) and lightning (`zuus_base_attack`) skins only proved legible on VM frames at **0.35x arrow speed** — at gameplay speed they read as nothing.
- `archer_hook` / `archer_grapple_volley` use `pudge_meathook.vpcf` as the LinearProjectile `EffectName` — renders nothing (rope particle; needs a driven endpoint CP). The pull chain drawn by `modifier_grapple_pull` (explicit CPs) is the only visible part.

## Item 1 — Hook/Volley projectile travel is invisible (BUG)

**Report:** "both W and R only work to show the visual effect if it grab user — but dont show the progress state — the hook going."

**Root cause:** `pudge_meathook.vpcf` is a rope/beam particle: it renders between control points and shows nothing as a bare linear-projectile `EffectName`. The grab chain works because `modifier_grapple_pull` creates the particle manually and sets CP0/CP1 every tick.

**Fix (proven-pattern):** keep the gameplay projectile as-is (hit logic untouched); additionally draw a travel rope per cast:
- On `OnSpellStart`, `CreateParticle(pudge_meathook, PATTACH_ABSORIGIN_FOLLOW, caster)`; tick CP1 along the computed flight path (spawn origin + dir × speed × elapsed) every 0.03s via Timers, capped at `range / speed` seconds.
- `OnProjectileHit` (any outcome) and path-end both destroy the travel rope; on grab, `modifier_grapple_pull`'s own chain takes over seamlessly.
- Same helper drives both `archer_hook` (1 rope) and `archer_grapple_volley` (one rope per volley projectile, each with its own direction).
- Shared helper lives in `lib/` only if it stays engine-free — it will not (particles + timers), so it lives in `abilities/` as a small exported function `spawnHookTravelRope(caster, spawnOrigin, dir, speed, range): () => void` (returns its own destroy callback) in a new `abilities/hookTravelRope.ts`.

**Acceptance:** W shows the hook chain extending from Shadow toward the cursor at projectile speed; on grab it transitions into the existing pull chain; on whiff it retracts/vanishes at max range. R shows one chain per volley hook.

## Item 2 — Elemental visuals fire every arrow; must be proc-only, cast-rolled (DESIGN CHANGE — reverses spec-004 US1)

**Report:** "the bows are showing the effect every time, not only on 15% of times (increase to 20%). (elemental bow has (mixed of 3 has 30% of one of these elements)" + brainstorm answer: fused keeps 30% and fires **all three in parallel** on proc, arrow keeps a visible elemental look on the proc.

**Root cause:** not a bug — spec-004 US1 deliberately skinned every arrow (persistent identity). Carlos wants the skin to MEAN a proc.

**Design change (v2 — "the skin is the proc"):**
- Roll moves from hit time to **cast time**, once per cast, in the arrow abilities' `OnSpellStart`:
  - New pure fn in `lib/elementalVisuals.ts`: `rollArrowVisual(carriedItems, roll0to100, chances) → { skin?: string; elements: Element[] }` — vitest-covered.
  - No elemental bow carried, or roll fails → default ability particle, `elements = []`.
  - Single bow (highest-priority carried, same precedence as today) → on proc: that element's skin + `elements = [element]`.
  - Fused bow → on proc: fused skin (mirana spell arrow) + `elements = [fire, frost, lightning]` (all three, in parallel, every proc).
- Chances (KV): `item_phoenix_shortbow`/`item_jotnar_warbow`/`item_raiju_longbow` `proc_chance` 15 → **20**; `item_elemental_bow` `proc_chance` 25 → **30**; `all_proc_chance` **retired** (delete KV + `rollElementalProcs` all-roll path — fused proc IS the all-proc now).
- The cast stashes `elements` on the ability instance (`pendingElements`); `lib/arrowHitPipeline.ts` consumes the stash and applies exactly those elements (existing `applyElementalEffect`), then clears it. ALL per-hit `RandomFloat` bow rolls in the pipeline are deleted.
  - Multi-projectile casts (spread shot, dual-arrow follow-up): the single cast roll covers every projectile of that cast.
  - Known edge (accepted): a new cast re-rolls before an old arrow lands → the old arrow's hit uses the newer roll. Rare under real cooldowns; not worth per-projectile bookkeeping.
- Proc cast flash (Item 3 "Both"): on a proc cast, attach the rolled element's `VICTIM_FX` particle (proven renderers) to the **caster** for 1s — fused uses all three. The proc moment is visible even if the projectile skin reads thin.
- Showcase: `forceShowcaseProc()` moves to the cast-time roll (forces proc; fused forces all-three) so `vm-showcase` recordings still land skinned frames. Demo-arrow slowdown logic untouched.
- Tooltips (`addon_english.txt` + `addon_brazilian.txt`, mirror token sets): update the three component bows (15%→20%) and the fused bow (describe "30% chance: unleashes all three elements").

**Acceptance:** with one bow, ~1 in 5 arrows visibly fires as an elemental arrow and that arrow's hit always applies the element; the other 4 look and behave plain. With the fused bow, ~3 in 10 arrows fire as fused arrows and each applies burn + slow + shred together. Proc cast shows the caster flash. Vitest covers roll boundaries (0/20/30/100), precedence, and fused all-three.

## Item 3 — Frost + lightning skins unreadable at gameplay speed (VISUAL BUG)

**Report:** "both cold arrow or light arrow are not being showed when casting."

**Root cause:** ledger runs 4–5 (spec 004): `drow_frost_arrow` and `zuus_base_attack` are thin, fast-moving particles — legible only at 0.35x demo speed. At real arrow speed they render but do not read.

**Fix ("Both" per Carlos):**
- Swap skins: frost → `particles/units/heroes/hero_winter_wyvern/wyvern_arctic_burn_attack.vpcf`, lightning → `particles/units/heroes/hero_razor/razor_base_attack.vpcf` (the spec-004 declared fallbacks). **Gated on VM frame verification** (spec-003 proven-particle rule): if a swap renders nothing as a linear projectile, revert that element's skin to current and rely on the cast flash.
- Proc cast flash (defined in Item 2) ships regardless of the swap outcome.
- Precache both new particles alongside the existing set.

**Acceptance:** VM showcase frames show a clearly legible frost and lightning proc arrow at gameplay speed (not just 0.35x demo speed); failing that, the revert path keeps current skins + flash.

## Out of scope

- Per-projectile roll bookkeeping for overlapping casts (accepted edge above).
- New sounds; bespoke particles; any panorama/UI change.

## Verification

1. **Unit (Mac):** `bun run test` — new `rollArrowVisual` cases + existing elemental suites updated for retired `all_proc_chance`.
2. **VM Phase B:** `vm-showcase` record + frame extraction — hook travel rope visible mid-flight; proc-only skins (plain arrows between procs); new frost/lightning skins legible; caster proc flash present.
3. **Mac playtest (Carlos):** `sync-mac.sh` + full client restart; confirm hook travel, ~20%/~30% proc feel, all-three fused hits.
