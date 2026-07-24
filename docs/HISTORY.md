# How Archer Wars Got Built

Archer Wars is a Dota 2 custom game — a remake of a 2015 Workshop map that was pulled by
moderation and never came back. This document is the story of rebuilding it, told from the
one source that can't be edited after the fact: the commit log.

The whole thing took **274 commits over ten days**, from 2026-07-04 to 2026-07-13. What
follows is the shape of those ten days, twenty commits worth reading, the numbers, and a
note about why this history was left exactly as it happened.

Every number below is measured over that ten-day window and is not restated as `main` moves.
Work has continued since — the elemental-visuals follow-ups, a CI determinism fix, an
adversarial-review batch and the arrow-launch refactors — and it is called out where it
changes the story rather than folded into the counts.

Every commit hash below links to GitHub. You can check any claim here yourself.

---

## The ten days

| Phase | Dates | Commits | What happened |
|-------|-------|---------|---------------|
| **1. Bootstrap and research** | Jul 4, 11:29–14:51 | ~14 | A design spec, then a plan, then the code. A research dossier — reconstructed from Wayback captures and YouTube footage of the deleted original — lands the same afternoon and immediately starts overruling guesses. |
| **2. Content build-out** | Jul 4, 15:43–17:05 | ~23 | Four archer kits, a 19-item shop, modifiers, comeback economy, a Panorama HUD. Then five straight fix commits, because a lot of that code called Dota APIs that don't exist. |
| **3. Test harness and class select** | Jul 4, 23:16 – Jul 5, 02:21 | ~10 | A headless bot harness so matches can run without a human. A Warcraft-3-style in-game class picker, followed by four consecutive attempts to make its overlay actually go away. |
| **4. Progression and tier classes** | Jul 5, 02:42–03:11 | ~18 | A stats backend, a tier/unlock model, three unlockable archers. Built across five parallel branches and merged in a single three-minute burst. |
| **5. The bot engine** | Jul 5, 03:28–05:22 | ~30 | Perception, threat registry, dodge geometry, aim error, target scoring, a shopping brain, a state machine. **This is the busiest stretch in the repo: 121 commits on July 5, 25 of them between 4 and 5 in the morning.** |
| **6. The hero-spawn crisis** | Jul 5, 04:16–12:30 | ~12 | Custom archer heroes would not spawn. At all. Eight hours of precaching, byte-order marks, file encodings and hero lists before the actual answer turned up. Three of the four architecture rules in this repo's `CLAUDE.md` were written during this phase. |
| **7. Terrain as a gameplay layer** | Jul 5, 14:52 – Jul 6, 09:16 | ~25 | River currents that push you, high ground that sees further, cliffs that stop arrows. An arena manifest becomes the single source of truth, with a CI check to stop it drifting. |
| **8. Procedural map generation** | Jul 5, 18:11 – Jul 6, 19:56 | ~20 | A Python tool that rewrites Valve's map format directly. Involved reverse-engineering an undocumented tile-grid schema and a three-commit fight with a single minimap texture. |
| **9. Four features at once** | Jul 6, 09:41–13:36 | ~10 | Terrain traversal, bot aggression, game rules and ability tooltips developed simultaneously in separate worktrees, then merged together. |
| **10. Real playtests** | Jul 6, 21:30 – Jul 8, 15:55 | ~45 | An actual human plays the game and files feedback rounds. This is where three entire subsystems turn out to have never worked, and where the bots are discovered to be issuing 39 orders per second while firing nothing. |
| **11. The quality gate** | Jul 8, 19:00 – Jul 9, 10:42 | ~18 | An automated harness that buys every item, casts every ability, and asserts each one had a visible effect — then films it. Nine consecutive fixes to stop it lying in both directions. |
| **12. Tearing the map down** | Jul 9, 10:05–18:10 | ~16 | Playtesting says the elaborate terrain plays badly. The moat, the plateau, the mounts and the ramps get deleted. This is the only day in the project that removes more than it adds. |
| **13. Proving it on video** | Jul 10 – Jul 13 | 4 (squashed) | Four milestone pull requests that shift the standard from "it runs" to "here is the frame where it worked." |

The last four days show as one commit each because they were squash-merged; roughly 80
commits of detail live on their feature branches. The daily diff sizes are normal — the
work didn't slow down, only the log did.

---

## Twenty commits worth reading

**1. The first commit is a document.**
[`6362ccc`](https://github.com/carloslibardo/archer-wars/commit/6362ccc24126ef4c45dd9baf3e7ebd578b7d26f6)
— a design spec and research captures. No code for another three hours. Every feature in
this repo followed the same order afterwards: spec, plan, then implementation.

**2. Tests before features.**
[`fcb13c9`](https://github.com/carloslibardo/archer-wars/commit/fcb13c953caba56bb000480925fccb410c34890d)
scaffolds the project and
[`90f642d`](https://github.com/carloslibardo/archer-wars/commit/90f642d1a93d6341e280f43c032766867a75c880)
adds the CI gate — same minute, before a single gameplay feature exists.

**3. A playable game, three hours in.**
[`ae66462`](https://github.com/carloslibardo/archer-wars/commit/ae66462825f8baf69f3735b9128799c926d56cfb)
— "FFA core loop — forced archer, linear-projectile arrow, kill scoring, win at 20." Not
pretty, but it's the game.

**4. The research wins its first argument.**
[`a45806e`](https://github.com/carloslibardo/archer-wars/commit/a45806e9fe877d6f97163ef1e8e5652dc098d85a)
— "correct archer count 5→4 (recovered public mirror)." The spec had guessed. Recovered source said
otherwise. The dossier won, and kept winning.

**5. The invented-API tax comes due.**
[`7cde0bd`](https://github.com/carloslibardo/archer-wars/commit/7cde0bdcf74e421e4d4820b00ba81c13e012e6eb)
— "`ModifierState.TRUE_SIGHT` doesn't exist." First of five commits in ten minutes deleting
Dota APIs that were entirely plausible and entirely imaginary.

**6. Sometimes the missing API costs you an architecture.**
[`6d86eca`](https://github.com/carloslibardo/archer-wars/commit/6d86ecae22d1f7c44169610f68d8a6f2385d9975)
— "rewrite shopZone.ts to poll — trigger-touch events don't exist." The shop was built on
trigger volumes. Dota doesn't have them. The shop now checks, sixty times a second, whether
you're standing in it.

**7. Five branches, one merge, three minutes.**
[`e4efeb9`](https://github.com/carloslibardo/archer-wars/commit/e4efeb9e6c3e195a9945187ad6ccf7ea6e42bd34)
through
[`d6cab58`](https://github.com/carloslibardo/archer-wars/commit/d6cab58fc3489341dabbd69caca1f42d918a21e6)
— the progression system was built as five independent workstreams and reassembled at 3:03
in the morning. The parallelism is visible in the commit graph.

**8. The diagnostic tool broke the thing it was diagnosing.**
[`9896635`](https://github.com/carloslibardo/archer-wars/commit/9896635eb20f0d64398bc2b9db8e737aeb188846)
adds a temporary probe to figure out why heroes won't spawn.
[`e355814`](https://github.com/carloslibardo/archer-wars/commit/e355814692bc39d153c9e656dc0ed85b016c4697)
removes it 63 minutes later: "try/catch+continue crashed addon load." The probe was
crashing the game before it could report anything.

**9. Hours lost to three invisible bytes.**
[`3613e2c`](https://github.com/carloslibardo/archer-wars/commit/3613e2c2c07b35fe3fae8275ba8313da03d673f8)
— "pure-ASCII `npc_heroes_custom.txt` so engine encoding sniff stops rejecting the whole
hero file." Dota was silently discarding the entire hero definition file because of a
byte-order mark. No error, no warning, just no heroes.

**10. The breakthrough.**
[`11a9635`](https://github.com/carloslibardo/archer-wars/commit/11a9635c339c0cfbc025e23544bdd1d0d2ec95ad)
and
[`299bbac`](https://github.com/carloslibardo/archer-wars/commit/299bbaccd2e51b7cc495580245d9106fd6c30fe9)
— archers aren't new heroes, they're existing Dota heroes overridden in place. Custom hero
names never spawn in this engine, full stop. Eight hours of debugging collapse into one
architectural rule that the whole codebase now depends on.

**11. The console command that killed the editor.**
[`729aab5`](https://github.com/carloslibardo/archer-wars/commit/729aab554583cfa617486cb18a92679546c2e4a3)
— "seat bots via `dota_create_fake_clients`, not `dota_bot_populate`." The obvious command
hard-crashed the tools client in this map. No traceback, no log line, the process just
died.

**12. Bots don't pick heroes, they're handed them.**
[`d3e1b0f`](https://github.com/carloslibardo/archer-wars/commit/d3e1b0fe499894517063660affe6644762b0b513)
— every "get this player's hero" call had been silently returning nothing for every bot in
the game, because they're assigned heroes rather than selecting them.

**13. It starts looking like a product.**
[`80d333e`](https://github.com/carloslibardo/archer-wars/commit/80d333ee0b991f871477935333d3b0368fc14d13)
— a pre-game panel where the host picks bot count and difficulty. The first commit that
isn't about making something work at all.

**14. macOS ships a smaller Lua.**
[`b2ca13a`](https://github.com/carloslibardo/archer-wars/commit/b2ca13a89acd2b1627b373d385e5ce975a20de89)
— retail Dota on macOS strips the Lua debug library, so the build had to stop emitting
source maps entirely. A platform difference reaching all the way back into the compiler
configuration.

**15. Three commits for one image.**
[`ce7a68d`](https://github.com/carloslibardo/archer-wars/commit/ce7a68dbed1dca9b99896c6bcda06120a02ab375)
(PNG rejected) →
[`5835841`](https://github.com/carloslibardo/archer-wars/commit/58358418becc7806d3476ed74d41df01d3782e4a)
(must reference the *compiled* texture). Two minutes apart. The minimap now works.

**16. The 9:30 PM triple.**
Three commits, same minute, July 6 —
[`e9e408d`](https://github.com/carloslibardo/archer-wars/commit/e9e408d4281622d912ee3996429a24ca2eb1a8bb)
"real-match fill bots never registered,"
[`cc03f21`](https://github.com/carloslibardo/archer-wars/commit/cc03f21b5b06c1c03c8e7d6cb18a340415097455)
"buys silently no-op'd," and
[`b2a6bc6`](https://github.com/carloslibardo/archer-wars/commit/b2a6bc6d64a84702548397fbd61955b0d5a21d51)
"ability tooltips dead — addon localization must be UTF-16 LE, not UTF-8." Three separate
subsystems, all of which had passed their tests, none of which had ever worked in a real
match. Someone playing the game found all three in one sitting.

**17. Thirty-nine orders a second, zero arrows.**
[`38ad88d`](https://github.com/carloslibardo/archer-wars/commit/38ad88d4a10be45a7c7825140a1621ea63c74a13)
— the bot AI was re-issuing its cast order every frame, and each new order cancelled the
previous one's windup. The bots were trying to shoot constantly and had never fired once.

**18. The comedy run.**
[`7cb1ed4`](https://github.com/carloslibardo/archer-wars/commit/7cb1ed46a934e66dbd683d17535d3918e6b8b807)
the ward spawns invisible;
[`11d490e`](https://github.com/carloslibardo/archer-wars/commit/11d490e0a3b21f7933388d39f04edb9d1965d036)
ships a *visible* scout hawk;
[`8c98e43`](https://github.com/carloslibardo/archer-wars/commit/8c98e43b5e1b275ecaf8ee5b6e8cf752bf1c5021)
fixes the grappling hook for the second time by abandoning the engine's motion controller;
[`f2db43c`](https://github.com/carloslibardo/archer-wars/commit/f2db43cc8021fc42c385ed0face55e9c9c138fce)
finally gets "a real Pudge-style hook reel."

**19. Deleting two days of work because it wasn't fun.**
[`14b95b5`](https://github.com/carloslibardo/archer-wars/commit/14b95b5e7f88f2f014c8190d49cb8be528cc27c7)
and
[`1d522d3`](https://github.com/carloslibardo/archer-wars/commit/1d522d347da9db46d77f6a64f4adf98121dc1be7)
— the moat, the plateau, the mounts and the ramps, all removed. The terrain was
sophisticated and it played badly. A flat clearing with tree walls plays better.

**20. Raising the bar to "show me the frame."**
[`c1ab66e`](https://github.com/carloslibardo/archer-wars/commit/c1ab66e08cbf7ddcc047b2fc7329ed0eccb0bfca),
[`78ab2de`](https://github.com/carloslibardo/archer-wars/commit/78ab2deedc93836b8970d902ef23257cd7fac7a6),
[`6f3e203`](https://github.com/carloslibardo/archer-wars/commit/6f3e20352b21fa823f71fbbf50eb343b448ee5fd),
[`67c1a9e`](https://github.com/carloslibardo/archer-wars/commit/67c1a9e1506ba87383d72a937fd3ebfaace1d3eb)
— four pull requests over four days. All 7 classes, 13 skills and 20 items get exercised on
camera, with a camera director that follows the fight and per-frame evidence that each
effect actually rendered. "The test passed" stopped being good enough.

### Bonus: the arrows nobody could photograph

The best sequence in the project spent a week as branch-only history. It happened on
`004-elemental-visuals`, which squash-merged into `main` on July 19 as
[`bf05d9e`](https://github.com/carloslibardo/archer-wars/commit/bf05d9e) — so the work is in
`main` today, but the individual commits below live on the branch rather than in `main`'s
log. There, the automated recorder kept producing footage of invisible projectiles. The
fix attempts read like a detective story: swap the particle, precache it, discover
precaching wasn't the problem, adopt a "only use particles proven to render" rule — and
then the final twist, that a leftover speed buff was making the demo arrows fly so fast
that no captured frame ever contained one. The fix was to slow them to 0.35× so they could
be seen.

---

## The numbers

- **274 commits** on `main` over ten days, one author. (`main` has grown since; this figure
  is the ten-day window, not a running total.)
- **372 files.**
- **+48,586 / −4,170 lines**, excluding a generated 570,000-line map seed file. That single
  generated file accounts for more than 90% of the raw line count in this repo, so any
  statistic that includes it is meaningless — the numbers here exclude it.

**Commits per day:**

```
Jul 04  ███████████████████                    37
Jul 05  ████████████████████████████████████  121
Jul 06  ███████████████                        29
Jul 07  █████████████████                      33
Jul 08  ███████████                            22
Jul 09  ██████████████                         28
Jul 10  █                                       1   ← squashed PR
Jul 11  █                                       1   ← squashed PR
Jul 12  █                                       1   ← squashed PR
Jul 13  █                                       1   ← squashed PR
```

**Lines per day** (excluding the map seed):

| Day | Added | Removed |
|-----|-------|---------|
| Jul 04 | +10,336 | −332 |
| Jul 05 | +15,564 | −896 |
| Jul 06 | +4,307 | −491 |
| Jul 07 | +3,132 | −204 |
| Jul 08 | +4,303 | −489 |
| Jul 09 | +2,428 | **−1,614** |
| Jul 10 | +2,864 | −35 |
| Jul 11 | +3,091 | −41 |
| Jul 12 | +1,212 | −44 |
| Jul 13 | +1,349 | −24 |

July 9 is the only day that reads like demolition. That's the map flatten.

**Commit types:** 104 `feat`, **86 `fix`**, 34 `docs`, 20 merges, 12 `test`, 11 `chore`.

That fix-to-feature ratio of **0.83** is the most honest number in the project. For every
six features, five fixes. Almost none of those fixes are "I wrote a bug" — read them and
they're overwhelmingly "the engine does not behave the way the documentation, the examples,
or common sense suggest."

**Zero reverts.** In 274 commits nothing was ever rolled back wholesale. Every correction
moves forward.

**Busiest hour:** July 5, 4:00–5:00 AM — 25 commits, the entire bot engine.

**Most-churned files** — lines added plus removed across all commits on `main`,
excluding the generated map seed and the four archived research captures (which
are large one-shot imports, not work):

| Lines changed | File |
|---|---|
| 5,366 | `docs/superpowers/plans/2026-07-05-bot-engine.md` |
| 1,739 | `docs/superpowers/plans/2026-07-05-progression-ranking-plan.md` |
| 1,181 | `src/vscripts/systems/e2eBots.ts` |
| 1,091 | `mapgen/datamodel.py` |
| 1,081 | `docs/superpowers/plans/2026-07-10-skill-showcase-recording.md` |
| 1,063 | `src/vscripts/systems/qualityGate/qualityGate.ts` |
| 929 | `src/vscripts/bots/botAgent.ts` |
| 903 | `docs/superpowers/plans/2026-07-05-terrain-gameplay-layer.md` |
| 861 | `src/vscripts/lib/arenaManifest.ts` |

(For completeness: the two largest excluded captures are
`docs/research/raw/workshop-20250820064530.html` at 1,422 lines and
`docs/research/archer-wars-workshop-2016.html` at 1,177. They would sit third
and fifth. They are archived HTML of the deleted Workshop page, imported once.)

Two things stand out. The most-edited file in the entire project is a *plan document* — the
design docs were living artifacts, not write-once paperwork. And the most-edited source
files are all test and verification infrastructure. The gameplay code was comparatively
stable; the machinery for proving the gameplay worked never stopped changing.

---

## Milestone tags

Five annotated tags mark the moments where the project changed state:

| Tag | Commit | Moment |
|-----|--------|--------|
| `v0.1-first-match` | [`ae66462`](https://github.com/carloslibardo/archer-wars/commit/ae66462825f8baf69f3735b9128799c926d56cfb) | A playable free-for-all exists |
| `v0.2-heroes-spawn` | [`299bbac`](https://github.com/carloslibardo/archer-wars/commit/299bbaccd2e51b7cc495580245d9106fd6c30fe9) | Custom archers finally enter the world |
| `v0.3-bots-alive` | [`38ad88d`](https://github.com/carloslibardo/archer-wars/commit/38ad88d4a10be45a7c7825140a1621ea63c74a13) | Bots stop stuttering and start shooting |
| `v0.4-map-flat` | [`1d522d3`](https://github.com/carloslibardo/archer-wars/commit/1d522d347da9db46d77f6a64f4adf98121dc1be7) | The arena is rebuilt around how it plays |
| `v0.5-frame-verified` | [`67c1a9e`](https://github.com/carloslibardo/archer-wars/commit/67c1a9e1506ba87383d72a937fd3ebfaace1d3eb) | Every class, skill and item proven on video |

---

## Why this history wasn't cleaned up

There was a real temptation to rewrite it. Squash the 4 AM bursts. Fold the 86 fix commits
into the features they belong to. Produce a tidy log where each feature arrives in one
confident commit, as if it were obvious all along.

That would have been a lie, and worse, it would have deleted the interesting part.

**The 86 fix commits *are* the story.** A clean history would show a Dota custom game being
built. The real history shows something more useful: what it actually costs to build on a
closed, sparsely documented engine, where the failure mode isn't an error message but
silence. Heroes that don't spawn. Purchases that don't register. Tooltips that don't
appear. Bots that fire nothing while trying to fire constantly. None of that produced a
stack trace. All of it produced commits, and those commits are the map of where the traps
are.

There were practical reasons too. Nine merged pull requests point at these exact commit
hashes; rewriting would strand every one of them. Four days of the newest work reaches
`main` through squash merges whose link back to their branches would be severed. And the
timestamps — 25 commits between 4 and 5 in the morning, three dead subsystems discovered in
a single minute at 9:30 PM — are evidence precisely because nobody arranged them.

So nothing was rewritten. Tags were added, this document was written, and the log stayed
exactly as it happened.

Read it yourself:

```bash
git log --reverse --pretty='%h %ad %s' --date=short
git log --pretty=%s | grep -c '^fix'
```
