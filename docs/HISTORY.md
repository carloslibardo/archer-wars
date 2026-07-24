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
[`85d5dd9`](https://github.com/carloslibardo/archer-wars/commit/85d5dd939276541167558523c390560dd79053e4)
— a design spec and research captures. No code for another three hours. Every feature in
this repo followed the same order afterwards: spec, plan, then implementation.

**2. Tests before features.**
[`e072a13`](https://github.com/carloslibardo/archer-wars/commit/e072a13f3eadf774ee248013f342b620495d87f1)
scaffolds the project and
[`57bdef3`](https://github.com/carloslibardo/archer-wars/commit/57bdef3874d5ec664a6f1d57dbc7d4424fe9f783)
adds the CI gate — same minute, before a single gameplay feature exists.

**3. A playable game, three hours in.**
[`6040861`](https://github.com/carloslibardo/archer-wars/commit/6040861d32125771e7bceef3e43c4a6f6770b3c5)
— "FFA core loop — forced archer, linear-projectile arrow, kill scoring, win at 20." Not
pretty, but it's the game.

**4. The research wins its first argument.**
[`cd9a0de`](https://github.com/carloslibardo/archer-wars/commit/cd9a0de5f07c7715dc5b993b79e757ca5e5d02c8)
— "correct archer count 5→4 (recovered public mirror)." The spec had guessed. Recovered source said
otherwise. The dossier won, and kept winning.

**5. The invented-API tax comes due.**
[`7189bd2`](https://github.com/carloslibardo/archer-wars/commit/7189bd2466e2251e99394d9e5d03577e752aec92)
— "`ModifierState.TRUE_SIGHT` doesn't exist." First of five commits in ten minutes deleting
Dota APIs that were entirely plausible and entirely imaginary.

**6. Sometimes the missing API costs you an architecture.**
[`4d52282`](https://github.com/carloslibardo/archer-wars/commit/4d52282b4bfa9767f92b5b1b4cbae6d01fb72da2)
— "rewrite shopZone.ts to poll — trigger-touch events don't exist." The shop was built on
trigger volumes. Dota doesn't have them. The shop now checks, sixty times a second, whether
you're standing in it.

**7. Five branches, one merge, three minutes.**
[`830aab5`](https://github.com/carloslibardo/archer-wars/commit/830aab55923580824ea2553b21343413b2cb634d)
through
[`18d9562`](https://github.com/carloslibardo/archer-wars/commit/18d9562c406c9c2ac3a1ab6f20db0277244a099a)
— the progression system was built as five independent workstreams and reassembled at 3:03
in the morning. The parallelism is visible in the commit graph.

**8. The diagnostic tool broke the thing it was diagnosing.**
[`3dad410`](https://github.com/carloslibardo/archer-wars/commit/3dad410c4782a2e0528ca8dee541074e45fc1946)
adds a temporary probe to figure out why heroes won't spawn.
[`5c2ca61`](https://github.com/carloslibardo/archer-wars/commit/5c2ca61279e80e2dcd8cab6d77fd65b4a2e7fc65)
removes it 63 minutes later: "try/catch+continue crashed addon load." The probe was
crashing the game before it could report anything.

**9. Hours lost to three invisible bytes.**
[`ead3939`](https://github.com/carloslibardo/archer-wars/commit/ead393985cc90c820a2a382b15fb3abc2a669f6a)
— "pure-ASCII `npc_heroes_custom.txt` so engine encoding sniff stops rejecting the whole
hero file." Dota was silently discarding the entire hero definition file because of a
byte-order mark. No error, no warning, just no heroes.

**10. The breakthrough.**
[`e665b26`](https://github.com/carloslibardo/archer-wars/commit/e665b2636de3f0515d8e1f1252e09c855d1212b5)
and
[`1d2f171`](https://github.com/carloslibardo/archer-wars/commit/1d2f17143f7d704b0feb2dec9ec22e9992c6e4c2)
— archers aren't new heroes, they're existing Dota heroes overridden in place. Custom hero
names never spawn in this engine, full stop. Eight hours of debugging collapse into one
architectural rule that the whole codebase now depends on.

**11. The console command that killed the editor.**
[`7f6786c`](https://github.com/carloslibardo/archer-wars/commit/7f6786c8ece2f4c64315328ac5bab428d0e85b7d)
— "seat bots via `dota_create_fake_clients`, not `dota_bot_populate`." The obvious command
hard-crashed the tools client in this map. No traceback, no log line, the process just
died.

**12. Bots don't pick heroes, they're handed them.**
[`6e95351`](https://github.com/carloslibardo/archer-wars/commit/6e95351374da62324a22e6e03eeb23d68349fe28)
— every "get this player's hero" call had been silently returning nothing for every bot in
the game, because they're assigned heroes rather than selecting them.

**13. It starts looking like a product.**
[`1b96e49`](https://github.com/carloslibardo/archer-wars/commit/1b96e49ce78fbbf8ab870e8803d582b78712527e)
— a pre-game panel where the host picks bot count and difficulty. The first commit that
isn't about making something work at all.

**14. macOS ships a smaller Lua.**
[`aead1f9`](https://github.com/carloslibardo/archer-wars/commit/aead1f92cf1d91dea84af4a936f7bdf39c5cd9fa)
— retail Dota on macOS strips the Lua debug library, so the build had to stop emitting
source maps entirely. A platform difference reaching all the way back into the compiler
configuration.

**15. Three commits for one image.**
[`ed7e03b`](https://github.com/carloslibardo/archer-wars/commit/ed7e03b91513bfa2e7220a56d5bf2da9286491e6)
(PNG rejected) →
[`bfa678e`](https://github.com/carloslibardo/archer-wars/commit/bfa678e86aa5f33c551deaa1a9e668c2ab2b067b)
(must reference the *compiled* texture). Two minutes apart. The minimap now works.

**16. The 9:30 PM triple.**
Three commits, same minute, July 6 —
[`9b0cc54`](https://github.com/carloslibardo/archer-wars/commit/9b0cc544dc9049ffd4f2bf843e6a6642060f5da8)
"real-match fill bots never registered,"
[`05a9aa9`](https://github.com/carloslibardo/archer-wars/commit/05a9aa9307d6d202e4524e9f4157719ed7ac12b1)
"buys silently no-op'd," and
[`a2189c3`](https://github.com/carloslibardo/archer-wars/commit/a2189c331139f3619debf4219dc8c9fe25a2e37c)
"ability tooltips dead — addon localization must be UTF-16 LE, not UTF-8." Three separate
subsystems, all of which had passed their tests, none of which had ever worked in a real
match. Someone playing the game found all three in one sitting.

**17. Thirty-nine orders a second, zero arrows.**
[`8ee36fc`](https://github.com/carloslibardo/archer-wars/commit/8ee36fcee42f930c637bb1357317514f50d0d138)
— the bot AI was re-issuing its cast order every frame, and each new order cancelled the
previous one's windup. The bots were trying to shoot constantly and had never fired once.

**18. The comedy run.**
[`cca05dd`](https://github.com/carloslibardo/archer-wars/commit/cca05ddc6f38a8c4b048f0f267bdd0ca04e979d5)
the ward spawns invisible;
[`eb69475`](https://github.com/carloslibardo/archer-wars/commit/eb69475191a2955cdcc1368406d057d3a620b768)
ships a *visible* scout hawk;
[`0a393bb`](https://github.com/carloslibardo/archer-wars/commit/0a393bbbb276e2ded9bbb6071c5101fd6a2bc52f)
fixes the grappling hook for the second time by abandoning the engine's motion controller;
[`cc8c923`](https://github.com/carloslibardo/archer-wars/commit/cc8c923d7b540ec07239aa91687354be73f98b72)
finally gets "a real Pudge-style hook reel."

**19. Deleting two days of work because it wasn't fun.**
[`23c5b56`](https://github.com/carloslibardo/archer-wars/commit/23c5b56556ad6654fa938e3f4b37711ed99f737a)
and
[`77d416e`](https://github.com/carloslibardo/archer-wars/commit/77d416ea7233585ecb436a2be7b83e31fad473b8)
— the moat, the plateau, the mounts and the ramps, all removed. The terrain was
sophisticated and it played badly. A flat clearing with tree walls plays better.

**20. Raising the bar to "show me the frame."**
[`3a6c3af`](https://github.com/carloslibardo/archer-wars/commit/3a6c3af4e6276e9107bf009324e1e8a5b9852de8),
[`b63f6f6`](https://github.com/carloslibardo/archer-wars/commit/b63f6f68c3ed15cbfe118cc2e6fb157d07217c14),
[`feaa7f4`](https://github.com/carloslibardo/archer-wars/commit/feaa7f4b74071fc0ea02926925930c812725454d),
[`dbac1f9`](https://github.com/carloslibardo/archer-wars/commit/dbac1f9bc17564ddeba3d5e18540baca489d57ff)
— four pull requests over four days. All 7 classes, 13 skills and 20 items get exercised on
camera, with a camera director that follows the fight and per-frame evidence that each
effect actually rendered. "The test passed" stopped being good enough.

### Bonus: the arrows nobody could photograph

The best sequence in the project spent a week as branch-only history. It happened on
`004-elemental-visuals`, which squash-merged into `main` on July 19 as
[`bf52589`](https://github.com/carloslibardo/archer-wars/commit/bf52589) — so the work is in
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
| `v0.1-first-match` | [`6040861`](https://github.com/carloslibardo/archer-wars/commit/6040861d32125771e7bceef3e43c4a6f6770b3c5) | A playable free-for-all exists |
| `v0.2-heroes-spawn` | [`1d2f171`](https://github.com/carloslibardo/archer-wars/commit/1d2f17143f7d704b0feb2dec9ec22e9992c6e4c2) | Custom archers finally enter the world |
| `v0.3-bots-alive` | [`8ee36fc`](https://github.com/carloslibardo/archer-wars/commit/8ee36fcee42f930c637bb1357317514f50d0d138) | Bots stop stuttering and start shooting |
| `v0.4-map-flat` | [`77d416e`](https://github.com/carloslibardo/archer-wars/commit/77d416ea7233585ecb436a2be7b83e31fad473b8) | The arena is rebuilt around how it plays |
| `v0.5-frame-verified` | [`dbac1f9`](https://github.com/carloslibardo/archer-wars/commit/dbac1f9bc17564ddeba3d5e18540baca489d57ff) | Every class, skill and item proven on video |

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
