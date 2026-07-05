# Decision: How to verify the merged archer-wars main build on the Windows VM
> Date: 2026-07-05 · Slug: 2026-07-05-verify-merged-build-on-vm · Scope: session→branch (main @ 1b96e49)

## Options
- A: Headless smoke only (`scripts/vm-smoke.ps1`) — automatable, no RDP
- B: Interactive RDP play only — user drives Dota tools manually
- C: Smoke-first gate, then RDP if it passes

## Dimensions (with justification)
- Verification fidelity ×3 — proving the merge actually runs is the whole point
- Autonomy ×2 — can it progress without user creds/time
- Setup friction ×2 — RDP needs password + 3389 tunnel not yet provisioned
- Time-to-signal ×2 — how fast to first pass/fail
- Real-gameplay/UX coverage ×2 — does it exercise the new bot-select panel
- Reversibility ×1 — both read-only

## Scoring Table
| Dimension (weight) | A | B | C |
|---|---|---|---|
| Verification fidelity (×3) | 4→12 | 5→15 | 5→15 |
| Autonomy (×2) | 3→6 | 1→2 | 4→8 |
| Setup friction (×2) | 3→6 | 2→4 | 4→8 |
| Time-to-signal (×2) | 4→8 | 2→4 | 5→10 |
| Real-gameplay/UX (×2) | 2→4 | 5→10 | 5→10 |
| Reversibility (×1) | 4→4 | 5→5 | 5→5 |
| **Total** | **40** | **40** | **56** |

## Recommendation
C wins (56 vs 40/40). Run the smoke as a fast unattended gate; escalate to RDP play
only on pass. Keeps A's cheap autonomous check, defers B's human-gated cost until worth it.

## Critical findings
- Smoke CANNOT exercise the merge's headline feature (host bot-select panel): e2e convar
  path out-prioritizes panel config (e2eBots.ts:94-96); panel is host-only + needs a
  rendering human (botSelect.ts:171); no [BS] scan in vm-smoke.ps1. Smoke proves engine
  boots + plays to a win with no Lua errors, not that the UI works.
- Smoke needs an interactive-session scheduled task (vm-smoke.ps1:6-8) — NOT scripted in repo.
- RDP has no persisted Windows password (windows-startup.ps1:14 = throwaway GUID) and no
  3389 tunnel (vm.sh:18 forwards only port 22).

## Next Steps
- [ ] Probe VM over SSH: repo state, whether an interactive smoke scheduled task exists, tools installed
- [ ] Gate step: register + run smoke in interactive session; collect aw-smoke-result.txt + screenshots
- [ ] On pass: reset-windows-password + open 3389 IAP tunnel → hand user RDP details for the UI check
- [ ] Backfill gaps: commit a scheduled-task registration script + docs/runbooks/windows-vm-setup.md

## Backout
Read-only throughout. Nothing to revert. VM is ephemeral dev; stop it (`scripts/vm.sh stop`) to halt billing.
