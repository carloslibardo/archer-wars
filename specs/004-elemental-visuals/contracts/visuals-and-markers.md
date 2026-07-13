# Contracts — Visuals & Markers (spec 004)

## C1 — Bow → visual mapping (consumed by abilities + frame review)

| Item | Element | Projectile visual | Victim status visual on proc |
|---|---|---|---|
| `item_phoenix_shortbow` | fire | fire wave/arrow (Lina dragon-slave primary) | flames on body (huskar debuff) |
| `item_jotnar_warbow` | frost | frost arrow (drow) | frozen: icy tint (status_effect_frost) + cold cloud |
| `item_raiju_longbow` | lightning | lightning bolt (zuus) | overhead electric strikes (disruptor) |
| `item_elemental_bow` | fused | violet arcane bolt (skywrath) — distinct from all three | per rolled element (fire/frost/lightning above); showcase forces ALL THREE |

Precedence when several carried: `item_elemental_bow` > phoenix > jotnar >
raiju. `arrowProjectileForItems([]) === undefined` → ability default.

Applies to: `archer_arrow`, `archer_spread_shot`, `archer_sniper_shot`,
`archer_explosive_arrow`. Never applies to: `archer_hook`,
`archer_grapple_volley`, `archer_holy_arrow`, non-arrow abilities.

## C2 — Log markers (machine-checked; extends spec 003 contract)

Unchanged markers: `[SHOWCASE] begin/skills done/done`, `SHOWN`, `ITEM SHOWN`,
`ITEM PROC <item> landed (<modifier>)`, `ITEM FUSED`, `HEARTBEAT t=<gameTime>`,
`COVERAGE shown=42/42`.

Changed: `ITEM COVERAGE shown=23/23` (was 20) — three solo bow steps
(phoenix, jotnar, raiju WITHOUT keepInventory) precede the existing
keepInventory fuse chain. Verdict evaluator constant `ITEM_TOTAL = 23`.

New (result file, not console.log): `RECORD START <yyyy-MM-dd HH:mm:ss>`
written by `vm-showcase.ps1` when ffmpeg capture starts. VM-local wallclock,
same clock as console.log line stamps.

## C3 — Evidence bundle (one `vm.sh showcase` invocation)

```
artifacts/showcase/<ts>/
├── aw-showcase.mp4
├── console.log
├── coverage.md              # includes Run Verdict block (exit 0/1/2)
├── frames/                  # 1 frame / 3 s (unchanged)
└── frames-dense/            # NEW — 15 fps per bow proc window
    ├── item_phoenix_shortbow/
    ├── item_jotnar_warbow/
    ├── item_raiju_longbow/
    └── item_elemental_bow/
```

Dense windows: start = ITEM SHOWN wallclock − RECORD START − 1 s, duration 8 s.
Missing RECORD START → `frames-dense/` absent + warning line (never a hard
fail of the standard bundle).

## C4 — Acceptance (frame review, spec 003 rules)

- SC-001: the four `frames-dense/*/` sets show four mutually distinguishable
  projectile visuals (solo windows for the three singles; fused window for
  the fourth).
- SC-002: victim shows flames (phoenix window), frozen tint+cloud (jotnar),
  electric strikes (raiju) — each in ≥2 consecutive dense frames.
- Verdict PASS (exit 0) required but NEVER sufficient — frames arbitrate.
