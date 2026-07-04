# Archer Wars Remake — Plan 1: Research, Scaffold, VM Pipeline, Core Loop

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recover all remaining data about the original Archer Wars, scaffold the TSTL addon repo with CI, stand up the Windows GPU build/test VM, and ship a playable FFA core loop (spawn → skillshot arrow → kill → score → respawn → win at 20).

**Architecture:** Dota 2 Source 2 custom game. Game logic in TypeScript transpiled to Lua via TypeScriptToLua (ModDota template); declarative KV files for heroes/abilities; pure-logic modules unit-tested with vitest on Mac; runtime verification via console-log smoke tests on a GCP Windows VM running Dota 2 Workshop Tools.

**Tech Stack:** Bun, TypeScript (strict), TypeScriptToLua, `@moddota/dota-lua-types`, vitest, GCP (Windows Server 2022 + NVIDIA L4), Dota 2 Workshop Tools.

**Spec:** `docs/superpowers/specs/2026-07-04-archer-wars-remake-design.md`

## Global Constraints

- Repo: `~/carlos/projects/archer-wars`, git identity `<author-email>` / `Carlos Eduardo Libardo`, GitHub `carloslibardo/archer-wars` (private).
- Package manager/runner: `bun` / `bunx` everywhere.
- GCP project `<gcp-project-id>`, region `us-central1`, all VM resources labeled `app=archer-wars`.
- Win condition constant: **20 kills**. Player count: **10 FFA** (each player on own team).
- Clean-room rule: never copy code/assets from the original mod or the WC3 map; extracted data is reference for *rules and names* only.
- Conventional commits (`feat:`, `docs:`, `chore:`, `test:`), commit after every task.
- VM must be stopped (`gcloud compute instances stop`) at the end of any session that started it.

---

### Task 1: Deep-scrape — Wayback changelog, discussions, extra snapshots

**Files:**
- Create: `docs/research/original-dossier.md`
- Create: `docs/research/raw/` (captured HTML/JSON)

**Interfaces:**
- Produces: `original-dossier.md` with sections `## Archers`, `## Items`, `## Abilities`, `## Maps`, `## Economy`, `## Unknowns` — Plan 2 reads these.

- [ ] **Step 1: Capture changelog snapshots.** Query CDX for the changelog page (retry on 504, it is flaky):

```bash
curl -sL "http://web.archive.org/cdx/search/cdx?url=steamcommunity.com/sharedfiles/filedetails/changelog/358561265&output=text&fl=timestamp,statuscode" | head -30
```

For each 200 timestamp `TS`:

```bash
curl -sL "https://web.archive.org/web/TS/https://steamcommunity.com/sharedfiles/filedetails/changelog/358561265" -A "Mozilla/5.0" -o docs/research/raw/changelog-TS.html
```

Expected: at least one snapshot with `detailBox`-classed patch-note entries. Extract all patch-note text (python, same nested-div parser pattern as brainstorm session) into the dossier — patch notes name items/archers/maps.

- [ ] **Step 2: Capture discussions.** Same CDX pattern for `url=steamcommunity.com/workshop/discussions/?id=358561265` and `url=steamcommunity.com/sharedfiles/filedetails/discussions/358561265`. Save hits to `docs/research/raw/`, extract thread titles + posts into dossier.

- [ ] **Step 3: Capture more workshop-page snapshots.** CDX for `url=steamcommunity.com/sharedfiles/filedetails/?id=358561265` — fetch earliest and latest 200 snapshots (2015 one already in `docs/research/archer-wars-workshop-2016.html`); diff descriptions for feature evolution.

- [ ] **Step 4: YouTube sweep.** WebSearch `"Archer Wars" dota 2 gameplay` and `Archer Wars dota 2 custom game`. For each video found, record into dossier: archer names visible in pick screen, item names/prices in shop, HUD layout, map look. If videos are unwatchable, record titles/descriptions/comments only and list the gap under `## Unknowns`.

- [ ] **Step 5: Write `docs/research/original-dossier.md`** with the six sections above. Every fact tagged with source (`[changelog TS]`, `[wiki]`, `[comment]`, `[video <url>]`). Unrecoverable facts go under `## Unknowns` with a `DESIGN-FRESH` marker for Plan 2.

- [ ] **Step 6: Commit**

```bash
git add docs/research && git commit -m "docs(research): original Archer Wars dossier from Wayback/YouTube sweep"
```

### Task 2: Deep-scrape — WC3 "Archer Wars: Legacy" trigger extraction

**Files:**
- Create: `docs/research/raw/archer-wars-legacy.w3x` (git-LFS not needed; ~2-5 MB, commit raw)
- Modify: `docs/research/original-dossier.md` (add `## WC3 Legacy reference` section)

**Interfaces:**
- Produces: dossier section listing WC3 class names, ability descriptions, item names — reference material only.

- [ ] **Step 1: Download the map.**

```bash
curl -sL "https://www.epicwar.com/maps/download/132484" -o docs/research/raw/archer-wars-legacy.w3x
file docs/research/raw/archer-wars-legacy.w3x
```

Expected: a few MB. If epicwar link 404s, try `https://maps.w3reforged.com/maps/categories/hero-defense-and-survival/archer-wars-legacy` (find direct download link in page HTML).

- [ ] **Step 2: Extract archive.** `.w3x` = MPQ archive:

```bash
python3 -m pip install --user mpyq
python3 -c "
from mpyq import MPQArchive
a = MPQArchive('docs/research/raw/archer-wars-legacy.w3x')
print(a.files)
"
```

Extract `war3map.j` (compiled JASS — all game logic), `war3map.wts` (all strings/tooltips). If `mpyq` chokes on the w3x header (512-byte offset), retry with `MPQArchive(..., listfile=False)` or strip the header: `dd if=... bs=512 skip=1`.

- [ ] **Step 3: Mine strings.** From `war3map.wts` + `war3map.j`, grep class names, ability tooltips, item names/costs. Record into dossier `## WC3 Legacy reference`. Clean-room rule applies: names/rules only, no JASS code is ported.

- [ ] **Step 4: Commit**

```bash
git add docs/research && git commit -m "docs(research): WC3 Archer Wars Legacy trigger/string extraction"
```

### Task 3: Scaffold TSTL addon repo

**Files:**
- Create: entire ModDota template tree at repo root (`src/vscripts/`, `src/panorama/`, `game/`, `content/`, `package.json`, `tsconfig.json`, …)
- Create: `.gitignore`, `README.md`

**Interfaces:**
- Produces: `bun run build` compiles `src/vscripts/**/*.ts` → `game/dota_addons/archer_wars/scripts/vscripts/*.lua`. Addon name: `archer_wars`.

- [ ] **Step 1: Import template.**

```bash
cd ~/carlos/projects/archer-wars
bunx degit ModDota/TypeScriptAddonTemplate tmp-template
rsync -a tmp-template/ ./ && rm -rf tmp-template
bun install
```

If `degit` fails (repo renamed), `gh search repos --owner ModDota template` and use the TypeScript addon template found there. After import, **inspect the actual layout** (`ls src game content; cat package.json`) — if paths differ from this plan's assumptions, keep the template's layout and adapt subsequent tasks' paths; the code content is unchanged.

- [ ] **Step 2: Rename addon to `archer_wars`.** Template ships with a placeholder addon name in `game/dota_addons/<name>` + `content/dota_addons/<name>` dirs and possibly `addon.config` / scripts. Rename dirs + grep-replace the placeholder:

```bash
grep -ri "addon" package.json scripts/ --include="*.json" -l
```

- [ ] **Step 3: Build.**

```bash
bun run build
```

Expected: tstl compiles without errors; `.lua` files appear under `game/dota_addons/archer_wars/scripts/vscripts/`.

- [ ] **Step 4: Create GitHub repo + push.**

```bash
gh repo create carloslibardo/archer-wars --private --source . --push
```

- [ ] **Step 5: Commit** (template import as one commit)

```bash
git add -A && git commit -m "chore: scaffold ModDota TypeScript addon template as archer_wars" && git push
```

### Task 4: CI — typecheck + build gate

**Files:**
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: green `CI` check on every push — the agent's primary no-VM verification gate.

- [ ] **Step 1: Write workflow.**

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - run: bunx tsc --noEmit
      - run: bun run build
      - run: bunx vitest run --passWithNoTests
```

(If the template splits panorama/vscripts tsconfigs, run `tsc --noEmit -p` per config.)

- [ ] **Step 2: Push, verify green.**

```bash
git add .github && git commit -m "ci: typecheck + tstl build + vitest gate" && git push
gh run watch --exit-status
```

Expected: run passes.

### Task 5: Pure-logic module — ScoreTracker (TDD)

**Files:**
- Create: `src/vscripts/lib/score.ts`
- Test: `src/vscripts/lib/__tests__/score.test.ts`
- Create: `vitest.config.ts` (include only `src/vscripts/lib/__tests__/**`; pure modules import no dota types)

**Interfaces:**
- Produces: `class ScoreTracker { constructor(killsToWin: number); recordKill(killer: number): { total: number; hasWon: boolean }; getKills(player: number): number; leader(): { player: number; kills: number } | undefined; winner: number | undefined }` — consumed by Task 7 gamemode and Plan 2/3 UI.

- [ ] **Step 1: Write failing tests.**

```typescript
import { describe, expect, it } from "vitest";
import { ScoreTracker } from "../score";

describe("ScoreTracker", () => {
  it("counts kills per player", () => {
    const s = new ScoreTracker(20);
    s.recordKill(3);
    expect(s.recordKill(3)).toEqual({ total: 2, hasWon: false });
    expect(s.getKills(3)).toBe(2);
    expect(s.getKills(7)).toBe(0);
  });

  it("declares winner at exactly killsToWin", () => {
    const s = new ScoreTracker(3);
    s.recordKill(1); s.recordKill(1);
    expect(s.recordKill(1)).toEqual({ total: 3, hasWon: true });
    expect(s.winner).toBe(1);
  });

  it("ignores kills after game is won", () => {
    const s = new ScoreTracker(1);
    s.recordKill(1);
    expect(s.recordKill(2)).toEqual({ total: 0, hasWon: false });
    expect(s.winner).toBe(1);
  });

  it("tracks the leader", () => {
    const s = new ScoreTracker(20);
    expect(s.leader()).toBeUndefined();
    s.recordKill(4); s.recordKill(4); s.recordKill(9);
    expect(s.leader()).toEqual({ player: 4, kills: 2 });
  });
});
```

- [ ] **Step 2: Run — verify fail.** `bunx vitest run src/vscripts/lib/__tests__/score.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement.**

```typescript
export class ScoreTracker {
  private kills = new Map<number, number>();
  public winner: number | undefined;

  constructor(private killsToWin: number) {}

  recordKill(killer: number): { total: number; hasWon: boolean } {
    if (this.winner !== undefined) return { total: 0, hasWon: false };
    const total = (this.kills.get(killer) ?? 0) + 1;
    this.kills.set(killer, total);
    const hasWon = total >= this.killsToWin;
    if (hasWon) this.winner = killer;
    return { total, hasWon };
  }

  getKills(player: number): number {
    return this.kills.get(player) ?? 0;
  }

  leader(): { player: number; kills: number } | undefined {
    let best: { player: number; kills: number } | undefined;
    for (const [player, kills] of this.kills) {
      if (!best || kills > best.kills) best = { player, kills };
    }
    return best;
  }
}
```

- [ ] **Step 4: Run — verify pass.** Same command → 4 passed.

- [ ] **Step 5: Commit.** `git add -A && git commit -m "feat: ScoreTracker pure-logic module with vitest coverage"`

### Task 6: Hero + arrow ability definitions (KV)

**Files:**
- Create/Modify: `game/dota_addons/archer_wars/scripts/npc/npc_heroes_custom.txt`
- Create/Modify: `game/dota_addons/archer_wars/scripts/npc/npc_abilities_custom.txt`

**Interfaces:**
- Produces: hero `npc_dota_hero_drow_ranger` override with ability `archer_arrow` (Lua ability, ScriptFile `abilities/archer_arrow`). Special values: `damage 150/250/350/450`, `speed 1800`, `range 1500`. Consumed by Task 7 logic + Task 10 smoke.

- [ ] **Step 1: npc_heroes_custom.txt**

```
"DOTAHeroes"
{
	"npc_dota_hero_drow_ranger_custom"
	{
		"override_hero"			"npc_dota_hero_drow_ranger"
		"Ability1"				"archer_arrow"
		"Ability2"				""
		"Ability3"				""
		"Ability4"				""
		"Ability5"				""
		"Ability6"				""
		"AttackDamageMin"		"1"
		"AttackDamageMax"		"1"
		"StatusHealth"			"600"
		"StatusHealthRegen"		"2.0"
		"MovementSpeed"			"330"
		"AttributePrimary"		"DOTA_ATTRIBUTE_AGILITY"
	}
}
```

(Right-click damage 1 — spec: skillshots only. Health/speed placeholders tuned in Plan 3 balance.)

- [ ] **Step 2: npc_abilities_custom.txt**

```
"DOTAAbilities"
{
	"archer_arrow"
	{
		"BaseClass"						"ability_lua"
		"ScriptFile"					"abilities/archer_arrow"
		"AbilityBehavior"				"DOTA_ABILITY_BEHAVIOR_POINT | DOTA_ABILITY_BEHAVIOR_IGNORE_BACKSWING"
		"AbilityUnitTargetTeam"			"DOTA_UNIT_TARGET_TEAM_ENEMY"
		"AbilityUnitTargetType"			"DOTA_UNIT_TARGET_HERO"
		"AbilityTextureName"			"windrunner_powershot"
		"AbilityCastRange"				"1500"
		"AbilityCastPoint"				"0.2"
		"AbilityCooldown"				"1.5"
		"AbilityManaCost"				"0"
		"MaxLevel"						"4"
		"AbilityValues"
		{
			"damage"					"150 250 350 450"
			"speed"						"1800"
			"range"						"1500"
		}
	}
}
```

- [ ] **Step 3: Build still green.** `bun run build` (KV files aren't compiled, but keep the gate habit). Commit: `git commit -am "feat: archer hero override + archer_arrow KV definitions"`

### Task 7: Core gamemode + arrow logic (TS)

**Files:**
- Modify: template's `src/vscripts/GameMode.ts` (or equivalent entry class)
- Create: `src/vscripts/abilities/archer_arrow.ts`

**Interfaces:**
- Consumes: `ScoreTracker` (Task 5), KV names (Task 6), template's `BaseAbility`/`registerAbility` + `reloadable` helpers from `lib/dota_ts_adapter` / `lib/tstl-utils`.
- Produces: net table `archer_wars_score` (key = playerId string, value `{ kills: number }`) — Plan 3 UI reads this.

- [ ] **Step 1: Gamemode configuration + kill handling.** Replace the template GameMode body (keep its Activate/Precache plumbing and decorator imports):

```typescript
import { ScoreTracker } from "./lib/score";

const KILLS_TO_WIN = 20;
const FORCED_HERO = "npc_dota_hero_drow_ranger";
const RESPAWN_SECONDS = 3;
const FFA_TEAMS = [
  DotaTeam.GOODGUYS, DotaTeam.BADGUYS,
  DotaTeam.CUSTOM_1, DotaTeam.CUSTOM_2, DotaTeam.CUSTOM_3, DotaTeam.CUSTOM_4,
  DotaTeam.CUSTOM_5, DotaTeam.CUSTOM_6, DotaTeam.CUSTOM_7, DotaTeam.CUSTOM_8,
];

// inside the GameMode class:
private score = new ScoreTracker(KILLS_TO_WIN);

private configure(): void {
  for (const team of FFA_TEAMS) {
    GameRules.SetCustomGameTeamMaxPlayers(team, 1); // 10 teams x 1 = FFA
  }
  GameRules.SetHeroSelectionTime(10);
  GameRules.SetStrategyTime(0);
  GameRules.SetShowcaseTime(0);
  GameRules.SetPreGameTime(5);
  GameRules.SetGoldTickTime(999); // no passive gold in core loop
  const mode = GameRules.GetGameModeEntity();
  mode.SetCustomGameForceHero(FORCED_HERO);
  mode.SetFixedRespawnTime(RESPAWN_SECONDS);
  mode.SetAnnouncerDisabled(true);
  mode.SetBuybackEnabled(false);
  mode.SetDaynightCycleDisabled(true);
  ListenToGameEvent("entity_killed", (event) => this.onEntityKilled(event), undefined);
}

private onEntityKilled(event: EntityKilledEvent): void {
  const killed = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
  if (!killed || !killed.IsRealHero()) return;
  const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
  const owner = attacker?.GetPlayerOwnerID();
  if (owner === undefined || owner === -1 || owner === killed.GetPlayerOwnerID()) return; // no self-kill credit
  const { total, hasWon } = this.score.recordKill(owner);
  CustomNetTables.SetTableValue("archer_wars_score" as never, tostring(owner) as never, { kills: total } as never);
  if (hasWon && attacker) {
    GameRules.SetGameWinner(attacker.GetTeam());
  }
}
```

Register the net table in `game/dota_addons/archer_wars/scripts/custom_net_tables.txt`:

```
"custom_net_tables"
{
	"1"		"archer_wars_score"
}
```

(If the generated `CustomNetTables` types complain about the unregistered table name, extend `CustomNetTableDeclarations` in a `src/vscripts/types.d.ts` instead of the `as never` casts:)

```typescript
interface CustomNetTableDeclarations {
  archer_wars_score: Record<string, { kills: number }>;
}
```

- [ ] **Step 2: Arrow ability logic.** `src/vscripts/abilities/archer_arrow.ts`:

```typescript
import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";

@registerAbility()
export class archer_arrow extends BaseAbility {
  OnSpellStart(): void {
    const caster = this.GetCaster();
    const origin = caster.GetAbsOrigin();
    const target = this.GetCursorPosition();
    const diff = (target - origin) as Vector;
    diff.z = 0;
    const dir = diff.Normalized();
    ProjectileManager.CreateLinearProjectile({
      Ability: this,
      Source: caster,
      EffectName: "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
      vSpawnOrigin: (origin + dir * 60) as Vector,
      fDistance: this.GetSpecialValueFor("range"),
      fStartRadius: 70,
      fEndRadius: 70,
      vVelocity: (dir * this.GetSpecialValueFor("speed")) as Vector,
      iUnitTargetTeam: UnitTargetTeam.ENEMY,
      iUnitTargetType: UnitTargetType.HERO,
      bProvidesVision: true,
      iVisionRadius: 200,
    });
    caster.EmitSound("Hero_WindRunner.Powershot");
  }

  OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
    if (!target) return true; // max distance reached
    ApplyDamage({
      victim: target,
      attacker: this.GetCaster(),
      damage: this.GetSpecialValueFor("damage"),
      damage_type: DamageTypes.PURE,
      ability: this,
    });
    return true; // first hero hit consumes the arrow
  }
}
```

Ensure the ability module is loaded (template pattern: import it from the vscripts entry file, e.g. `import "./abilities/archer_arrow";` in `GameMode.ts` or the addon's `addon_game_mode` aggregator).

- [ ] **Step 3: Typecheck + build + tests.**

```bash
bunx tsc --noEmit && bun run build && bunx vitest run
```

Expected: all green. Exact enum/API names (`DotaTeam.CUSTOM_1`, `EntityKilledEvent`, vector operator overloads via `__add`/`__mul` vs `+`/`*`) come from `@moddota/dota-lua-types` — if tsc flags a name, fix to the typed name; the types package is the source of truth.

- [ ] **Step 4: Commit + push, CI green.** `git add -A && git commit -m "feat: FFA core loop — forced archer, linear-projectile arrow, kill scoring, win at 20" && git push && gh run watch --exit-status`

### Task 8: Provision Windows GPU VM

**Files:**
- Create: `scripts/vm-create.sh`, `scripts/vm-start.sh`, `scripts/vm-stop.sh`
- Create: `docs/runbooks/windows-vm-setup.md`

**Interfaces:**
- Produces: instance `archer-wars-dev` (zone `us-central1-a`), reachable via RDP + IAP; runbook for the one-time interactive Steam/Dota install.

- [ ] **Step 1: `scripts/vm-create.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail
gcloud compute instances create archer-wars-dev \
  --project=<gcp-project-id> \
  --zone=us-central1-a \
  --machine-type=g2-standard-8 \
  --accelerator=type=nvidia-l4,count=1 \
  --image-family=windows-2022 \
  --image-project=windows-cloud \
  --boot-disk-size=200GB \
  --boot-disk-type=pd-ssd \
  --maintenance-policy=TERMINATE \
  --labels=app=archer-wars
```

`vm-start.sh` / `vm-stop.sh`: `gcloud compute instances start|stop archer-wars-dev --project=<gcp-project-id> --zone=us-central1-a`.

- [ ] **Step 2: Run create; generate Windows password.**

```bash
bash scripts/vm-create.sh
gcloud compute reset-windows-password archer-wars-dev --project=<gcp-project-id> --zone=us-central1-a --user=carlos
```

Expected: instance RUNNING + credentials printed. If L4 quota denied in `us-central1-a`, retry `us-central1-b/c` or file quota bump (document actual zone in runbook).

- [ ] **Step 3: Write runbook `docs/runbooks/windows-vm-setup.md`** — one-time interactive steps for Carlos (RDP in via `gcloud compute start-iap-tunnel` or public RDP; install NVIDIA driver from GCP-provided installer; install Steam; log in with Steam Guard; install Dota 2 + check "Dota 2 Workshop Tools DLC"; enable Windows OpenSSH Server for the sync pipeline):

```powershell
# on the VM, elevated PowerShell — enable OpenSSH for scripted sync
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Set-Service sshd -StartupType Automatic
Start-Service sshd
```

- [ ] **Step 4: Commit.** `git add scripts docs/runbooks && git commit -m "chore(infra): archer-wars-dev Windows GPU VM scripts + setup runbook"`

**⚠️ CHECKPOINT: Steam login + Dota install is interactive — requires Carlos before Tasks 9–10 can run.**

### Task 9: Sync + smoke-test pipeline

**Files:**
- Create: `scripts/sync-vm.sh` (Mac side), `scripts/vm/run-smoke.ps1` (VM side), `scripts/parse-smoke-log.ts`
- Create: `game/dota_addons/archer_wars/cfg/smoke.cfg`

**Interfaces:**
- Consumes: VM from Task 8 (OpenSSH enabled), addon from Tasks 3–7.
- Produces: `bun run smoke` → exit 0 when the addon boots on the VM without script errors; console log at `artifacts/console.log`.

- [ ] **Step 1: smoke.cfg** — commands the game runs on boot (via `+exec smoke.cfg`):

```
sv_cheats 1
dota_bot_populate 1
```

- [ ] **Step 2: `scripts/sync-vm.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail
VM="carlos@$(gcloud compute instances describe archer-wars-dev --project=<gcp-project-id> --zone=us-central1-a --format='get(networkInterfaces[0].accessConfigs[0].natIP)')"
DOTA='C:/Program Files (x86)/Steam/steamapps/common/dota 2 beta'
bun run build
rsync -az --delete game/dota_addons/archer_wars/ "$VM:$DOTA/game/dota_addons/archer_wars/"
rsync -az --delete content/dota_addons/archer_wars/ "$VM:$DOTA/content/dota_addons/archer_wars/"
ssh "$VM" powershell -File 'C:/archer-wars/run-smoke.ps1'
mkdir -p artifacts
scp "$VM:$DOTA/game/dota/console.log" artifacts/console.log
bunx tsx scripts/parse-smoke-log.ts artifacts/console.log
```

- [ ] **Step 3: `scripts/vm/run-smoke.ps1`** (copied to `C:/archer-wars/` during setup):

```powershell
$dota = "C:\Program Files (x86)\Steam\steamapps\common\dota 2 beta"
Remove-Item "$dota\game\dota\console.log" -ErrorAction SilentlyContinue
$p = Start-Process -FilePath "$dota\game\bin\win64\dota2.exe" -ArgumentList @(
  "-novid", "-condebug", "-tools", "-addon", "archer_wars",
  "+dota_launch_custom_game", "archer_wars", "archer_wars_arena",
  "+exec", "smoke.cfg"
) -PassThru
Start-Sleep -Seconds 120   # boot + map load + bots spawn
Stop-Process -Id $p.Id -Force
```

- [ ] **Step 4: `scripts/parse-smoke-log.ts`**

```typescript
import { readFileSync } from "node:fs";

const log = readFileSync(process.argv[2], "utf8");
const errorPatterns = [/Script Runtime Error/i, /\[VScript\].*error/i, /attempt to (index|call) a nil value/i];
const required = [/archer_wars/i];

const errors = log.split("\n").filter(l => errorPatterns.some(p => p.test(l)));
const booted = required.every(p => p.test(log));

if (errors.length) { console.error("SMOKE FAIL — script errors:\n" + errors.slice(0, 20).join("\n")); process.exit(1); }
if (!booted) { console.error("SMOKE FAIL — addon never loaded"); process.exit(1); }
console.log("SMOKE PASS");
```

Add to `package.json` scripts: `"smoke": "bash scripts/sync-vm.sh"`.

- [ ] **Step 5: First smoke run** (needs a map — the template ships a minimal test map; if not, Task 10's blockout map is the prerequisite: run smoke after Task 10 with map name `archer_wars_arena`). Run `bun run smoke`. Expected: `SMOKE PASS`.

- [ ] **Step 6: Commit.** `git commit -am "feat(infra): VM sync + console-log smoke pipeline"`

### Task 10: Blockout arena map + end-to-end core-loop verification

**Files:**
- Create (VM-side, Hammer): `content/dota_addons/archer_wars/maps/archer_wars_arena.vmap` → compiled `.vpk`
- Modify: `game/dota_addons/archer_wars/addoninfo.txt` (map list)

**Interfaces:**
- Produces: compiled map `archer_wars_arena` with 10 player spawns + open arena floor — the playable surface for all later plans.

- [ ] **Step 1: Blockout in Hammer (VM, interactive or RDP-scripted).** Minimal viable arena: large flat floor (~6000×6000 units), perimeter walls, 10 `info_player_start_dota` entities spread around the rim (one per team: set team keys GOODGUYS, BADGUYS, CUSTOM_1…CUSTOM_8), light_environment, center landmark (shop zone placeholder). Compile via Hammer "Build Map" (full compile). Document each Hammer step taken in `docs/runbooks/hammer-blockout.md`.

- [ ] **Step 2: addoninfo.txt**

```
"AddonInfo"
{
	"archer_wars_arena"
	{
		"MaxPlayers"		"10"
	}
}
```

- [ ] **Step 3: Full smoke.** `bun run smoke` → expected `SMOKE PASS` with map load lines in `artifacts/console.log`.

- [ ] **Step 4: Manual core-loop verification (Carlos or RDP session).** In-game checklist — record results in `docs/runbooks/core-loop-verify.md`:
  - 10 slots visible, forced Drow archer spawns
  - Q fires visible arrow; arrow hits enemy hero for 150; ~4 hits kills
  - Kill increments net table (check `cl_pnl` console or `dota_hud` later; for now `script_reload` + print)
  - Death → respawn after 3 s
  - `entity_killed` ×20 → game-end screen fires
  - Right-click attack does ~1 damage (skillshot-only confirmed)

- [ ] **Step 5: Stop VM + commit.**

```bash
bash scripts/vm-stop.sh
git add -A && git commit -m "feat(map): blockout 10-spawn FFA arena + verified core loop" && git push
```

---

## Plan 2/3 handoff

- **Plan 2 (content):** written AFTER Task 1–2 dossier lands — 5 archer kits, ability progression (arrow 2, scout bird, flaming boulder, radar pulse), 19 items + center shop zone. Consumes: `ScoreTracker`, net table `archer_wars_score`, `archer_arrow` as the kit pattern, dossier names/values.
- **Plan 3 (surface):** real maps (10p arena art pass + 5p map), Panorama UI (killboard HUD, end screen), comeback XP tuning, balance playtests, Workshop publish (Carlos Steam auth).
