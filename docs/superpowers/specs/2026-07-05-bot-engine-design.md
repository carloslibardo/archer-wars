# Bot Engine — Design Spec

Date: 2026-07-05
Status: approved (brainstorm complete)
Base branch: `feat/class-select` (bot engine extends its fill-bots + class-select systems)

## Goal

Replace the crude e2e think loop with a real bot engine: host-selectable difficulty
(Easy/Medium/Hard/Unfair) and bots that behave like human players in the 10-player
FFA skillshot arena — leading and missing shots, dodging arrows, using their class
kit, shopping, kiting, and retreating.

One engine serves both entry points that already exist in `systems/e2eBots.ts`:

- **e2e mode** (`archer_wars_e2e`, tools only): same convars, same smoke script,
  but driven by the new engine with a deterministic profile (Unfair aim, dodge off,
  shop off) so headless smoke runs stay bounded and reliable.
- **fill mode** (`archer_wars_fill_bots`, real matches): War3-style arena fill now
  produces opponents worth playing against.

The think loop only ever drives fake clients — human heroes are never order-driven.

## Architecture

Layered FSM per bot. Chosen over utility AI (tuning-heavy, hard to unit test) and
behavior trees (framework tax in TSTL not justified at this scope).

```
src/vscripts/bots/
  botEngine.ts        # system: owns roster, 0.25s think loop, one BotAgent per fake client
  botAgent.ts         # one bot: FSM (SHOP/HUNT/ENGAGE/RETREAT) + reflex layer; issues orders
  perception.ts       # builds plain-data world snapshot (visible enemies, incoming arrows, self state)
  arrowTracker.ts     # registry of live arrows; pure position/expiry math
  aim.ts              # PURE: lead prediction + gaussian aim error
  dodge.ts            # PURE: arrow-path-vs-bot geometry, dodge side selection, threat window
  targetSelect.ts     # PURE: target scoring
  shopBrain.ts        # PURE: build order + purchase decisions
  difficulty.ts       # PURE: tier parameter tables + convar mapping
  kits/
    kitAdvisor.ts     # interface + shared kit logic (Holy Arrow, Locate rules)
    assault.ts  sniper.ts  shadow.ts  demolitionist.ts
```

`systems/e2eBots.ts` shrinks to a thin entry: seat bots (`dota_bot_populate`),
auto-assign classes via `ClassSelect.autoPickRandom`, hand PlayerIDs to `BotEngine`.

**Data flow per tick:** perception snapshot → reflex check (may interrupt with a
dodge/Fade order) → FSM state update → state action (pure decision) → orders via
hero API (`MoveToPosition`, `CastAbilityOnPosition`, …).

**Purity rule:** `aim`, `dodge`, `targetSelect`, `shopBrain`, `difficulty`, and
`arrowTracker`'s math never touch the Dota API — plain vectors/numbers in,
decisions out. All engine calls live in `botAgent`/`perception`/`botEngine`.
This is what makes vitest coverage possible (matches the repo's existing
pure-lib + tests pattern).

## Difficulty model

Single source of truth: one parameter table per tier in `difficulty.ts`.
Selected by convar `archer_wars_bot_difficulty` (0=Easy, 1=Medium default,
2=Hard, 3=Unfair) plus pre-horn chat command `-difficulty easy|medium|hard|unfair`
(host only; "host" = first connected human PlayerID). No Panorama UI in v1.

| Param | Easy | Medium | Hard | Unfair |
|---|---|---|---|---|
| Aim error (gaussian σ, deg) | 12 | 7 | 3 | 1 |
| Lead prediction | none | linear | linear | linear + jitter-aware |
| Reaction delay (ms) | 600 | 400 | 250 | 150 |
| Dodge attempt chance | 20% | 45% | 75% | 90% |
| Fade-to-dodge | never | on low HP | on big threats (Holy Arrow/Detonate) | optimal |
| Kit usage | basic arrow only | + class ability | full kit | full kit + combos |
| Shopping | none | boots + damage | full build order | full + item actives |
| Locate usage | never | off cooldown | when no visible enemy | when hunting |
| Retreat HP threshold | 15% | 25% | 35% | dynamic (vs incoming DPS) |

## Perception

- **Arrow tracking:** every arrow ability's `OnSpellStart` registers its projectile
  with `arrowTracker.trackArrow({caster, origin, dir, speed, distance, radius, firedAt})`.
  Live position/expiry is computed on demand (pure). Bots query "arrows whose path
  passes within X of me within N ms." No engine API enumerates projectiles from
  Lua — this registry is the only way, and we fire every arrow ourselves.
- **Reaction delay:** a bot only perceives an arrow `reactionMs` after launch.
- **Enemy visibility:** real fog via `CanEntityBeSeenByMyTeam` — bots don't wallhack.
- Snapshot is a plain-data struct handed to the pure layers.

## Reflex layer

Runs before the FSM each tick. If a threatening arrow is perceived and a roll
passes the tier's dodge chance: issue a perpendicular strafe (`dodge.ts` picks the
side with least residual threat), or cast Fade when the tier's Fade rule matches.
Sets a ~0.4 s "dodging" lock so the FSM doesn't override the order.

## FSM states

- **HUNT** — no visible enemy. Weighted-random arena waypoints (no center beeline),
  Locate per tier rule, drift toward last-seen enemy position.
- **ENGAGE** — enemy visible. `targetSelect` scores candidates: closer better,
  lower HP better, finisher bonus, stickiness bonus for current target (humans
  don't flip-flop). Strafe-orbit at a kit-preferred band (~700–1100 units), fire
  lead-predicted arrows with tier aim error, kit advisor injects ability casts.
- **RETREAT** — HP below tier threshold. Flee along summed threat-away vector,
  Fade per rule, re-engage when safe. Hard/Unfair kite (fire while retreating).
- **SHOP** — on death (3 s respawn is the natural shop window, human-typical) or
  when safe with gold ≥ next build item: walk to shop zone, buy through the
  existing `ShopPurchase`/`ShopPurchaseGuard` path (bots obey the same
  shop-zone-only rules humans do), return to HUNT.

## Kit advisors

Called during ENGAGE with (snapshot, difficulty):

- **Assault:** Spread Shot when target inside cone band or 2+ enemies clustered.
- **Sniper:** prefers max-range band; Sniper Shot on slowed/stationary targets;
  stands still for Take Aim windows when unthreatened; sends hawk toward last-seen.
- **Shadow:** Hook on high-value target near line-of-sight crossing. No Holy Arrow
  (kit lacks the slot).
- **Demolitionist:** seeds Explosive Arrows during orbit; Detonate when target is
  inside the seeded cluster. Combo gated to Hard+.
- **Shared:** Holy Arrow on low-HP target in range (Medium+). Fade belongs to the
  reflex layer; Locate to HUNT.

## Humanizer

- Gaussian aim error (already in table).
- ±15% think-interval jitter per bot.
- Per-bot persona seed: aggression ±10%, preferred range ±100 — nine bots must not
  move in lockstep.
- 200–400 ms pause on target switch.

## Integration

- `GameMode` continues to call `e2eBots.start()` / `startFill()`; construction wires
  `BotEngine` with the difficulty profile from the convar.
- e2e mode forces the deterministic smoke profile regardless of convar.
- Existing convars unchanged: `archer_wars_e2e`, `archer_wars_e2e_kills`,
  `archer_wars_fill_bots`. New: `archer_wars_bot_difficulty`.
- New chat listener (pre-horn, host only) for `-difficulty …`.

## Error handling

- A bot with no hero yet (class swap in flight) is skipped that tick.
- Dead bots tick only the SHOP brain (queue purchases for respawn).
- All order issuance guards on `IsAlive()` / ability `IsFullyCastable()`.
- Arrow registry entries expire by traveled-distance; registry is capacity-bounded
  (drop oldest) so a leak can't grow unbounded.

## Testing

- **vitest (pure):** aim lead/error geometry, dodge side pick + threat window,
  target scoring order, shop build-order sequencing, difficulty table sanity
  (monotonic tiers), arrow-tracker position/expiry math.
- **Headless smoke:** existing `archer_wars_e2e` script now exercises the real
  engine end-to-end; assertion unchanged (match reaches a win).
- **Manual:** tools match vs Hard bots — checklist: dodges visible, kit casts,
  shop trips, no lockstep movement.

## Out of scope (v1)

- Panorama difficulty UI (convar + chat command only).
- Per-bot difficulty mix in one lobby.
- Bot chat/taunts, learning/adaptation.
- Ward/gem active usage below Unfair.
