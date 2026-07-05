# Archer Wars — In-Match Leveling & Skill Dynamics (Design)

Companion to the cross-match progression spec
(`2026-07-05-progression-ranking-design.md`). That doc covers **lifetime**
kills → tier → class unlocks. This doc covers **within a single match**: how
archers gain power, how their 6 skills scale, and what that does to the feel of
play. Grounded in the recovered original (`docs/research/original-dossier.md`).

## The problem this closes (two real gaps found 2026-07-05)

1. **Nothing leveled the abilities.** No skill-point spend, no auto-level. A
   level-0 ability in Dota is uncastable — archers literally could not use any
   skill. Hard gap.
2. **No explicit gold/XP on kill.** The 19-item shop had no funded economy
   (no passive gold, no death loss); progression relied on Dota's implicit,
   untuned default hero bounty. Soft gap.

## Decisions (locked)

1. **Auto-level, no skill-point UI.** This is a fast arcade skillshot
   deathmatch (20 kills, 3 s respawn). Dota's manual skill tree adds
   click-friction and needs custom Panorama HUD work for no payoff. Abilities
   auto-upgrade on a fixed priority as the hero levels — usable from the first
   spawn.
2. **Explicit kill bounty**: `KILL_BOUNTY_GOLD = 150`, `KILL_BOUNTY_XP = 120`,
   granted to the killer in `onEntityKilled`. Deterministic shop pacing
   (~1 item per 2–7 kills) and guaranteed leveling, independent of engine
   defaults. Comeback XP (`systems/comeback.ts`) still tops up trailing players.
3. **Leveling is utility-weighted, not pure damage.** The basic arrow's raw
   damage ramp is flattened (was 150→450, a 3× snowball) and part of the level
   budget is spent on range / cooldown instead, so out-leveling raises the
   skill ceiling rather than turning aim-diff into one-shots. Keeps the game
   about *hitting* shots. (Signature-W and ult curves: conservative pass now,
   full playtest tuning tracked below.)
4. **Ult gated to hero level 6 / 11** — falls out of the priority sequence
   position, matching the dossier's "kill-rank-gated" ult feel, no separate gate.

## Auto-level priority

6 slots per archer: `Q` basic arrow, `W` signature, `E` Locate, `D` Fade,
`F` Scout Bird/Detonate, `R` ult. Max ability levels `[4,4,1,1,1,2]` = 13 points
to a full build (hero level 13 maxes everything; realistically only the match
leader gets there).

Priority sequence (slot index per hero level), offense-first:

| Hero lvl | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Slot | Q | W | Q | W | Q | **R** | Q | W | W | F | **R** | D | E |

`SLOT_PRIORITY = [0,1,0,1,0,5,0,1,1,4,5,3,2]` (pure, in `lib/autoLevelPlan.ts`).
Ult unlocks at 6, rank 2 at 11. Q/W maxed by 9; utility (F/D/E) trickles in late.

## Dynamic impact — what this does to play

- **Early game (lvl 1–5):** everyone has Q + W. Duels are pure aim. No ult, low
  damage — kills take multiple hits, so positioning and Fade timing matter more
  than stats.
- **Mid game (lvl 6+):** ults come online → burst threat, map becomes about
  dodging comet arrows / grapples. The leader is ~2 levels up = a real but not
  crushing edge because damage was flattened (a leader out-ranges and out-CDs
  you more than out-damages you).
- **Comeback loop:** trailing players get catch-up XP (existing) → they reach
  ults and item spikes without needing kills first, so a snowball can be
  reversed by good aim. The flattened damage curve is what keeps that reversal
  possible — a 3× damage leader would erase it.
- **Item layer on top:** the 19-item shop (crit / lifesteal / elemental procs /
  boots) is the *horizontal* power axis; auto-level is the *vertical* one. Gold
  bounty funds items, XP funds levels — both flow from the same kills, so
  aggression is rewarded on two axes at once, and the comeback systems damp both.

## Curve rebalance

Exemplar applied now — basic arrow `archer_arrow`:

| Value | Before | After | Rationale |
|---|---|---|---|
| `damage` | 150 250 350 450 | 150 220 290 360 | 2.4× not 3×; softer snowball |
| `range` | 1500 (flat) | 1500 1600 1700 1800 | leveling buys reach, not just hurt |
| `AbilityCooldown` | 1.5 (flat) | 1.5→1.2 via `cooldown` value | faster fire at max, rewards investment |

Remaining signature-W / ult numbers: left at current values this pass
(sniper 200→500 = 2.5×, acceptable; spread/explosive/hook already moderate).
**Full balance pass is playtest-driven** — needs a live VM and real duels;
tracked in PLAN2-BUILD-TODO.md, not blind-tuned here.

## Out of scope (v1)

- Manual skill-point choice / ult-timing choice (auto-level only).
- Per-archer distinct level curves (all share `SLOT_PRIORITY`).
- Hero-level-scaled base stats (HP/mana stay flat per dossier's identical-stat design).
