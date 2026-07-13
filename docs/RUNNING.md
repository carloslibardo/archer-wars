# Running & Playing Archer Wars (hand-testing)

The auto-recorded showcase clips prove effects fire, but a spectator following a
bot cannot render that bot's inventory/ability bar, so the *cleanest* way to
verify items and skills is to **play it yourself** with cheats on.

## Fastest path — play on the GPU VM

```bash
scripts/vm.sh play          # sync main + build lua/panorama + stage launcher, VM left running
# (to test a branch:)  REF=002-skill-showcase-recording scripts/vm.sh play
```

It prints the VM's public IP. Then:

1. **RDP** to that IP (user `builder`).
2. In the RDP desktop, open PowerShell and run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\aw\vm-play.ps1
   ```
   This resource-compiles the addon and launches Dota into the custom game,
   cheats on, full console logging.
3. Play. **When finished:** `scripts/vm.sh stop` (from the Mac) so the VM stops billing.

## Launch options (what the launcher passes, and why)

```
dota2.exe -console -condebug -conclearlog -tools -addon archer_wars \
          -nominidumps -nocrashdialog -windowed -w 1600 -h 900 \
          +sv_cheats 1 +dota_launch_custom_game archer_wars archer_wars
```

| Flag | Effect |
|------|--------|
| `-console` | Opens the in-game developer console (toggle with `` ` `` / `~`). |
| `-condebug` | Writes **all** console output to `game/dota/console.log` (the full debug log). |
| `-conclearlog` | Truncates that log at launch so each session starts clean. |
| `-tools -addon archer_wars` | Loads the addon from the workshop-tools sandbox (how this VM's steamcmd Dota is set up). |
| `+sv_cheats 1` | Enables cheats (`dota_*` dev commands + our `-gold`). |
| `+dota_launch_custom_game archer_wars archer_wars` | Boots straight into `<addon> <map>` — no menus. |
| `-windowed -w -h` | Windowed so RDP/recording captures it cleanly. |

Extra debug toggles you can add or type in console: `developer 2` (verbose),
`dota_bot_populate` (add fill bots to shoot at), `dota_dev forcegamestart`.

## Verifying the things the reviewer asked about

Once in-game (cheats on):

- **Gold:** in **all-chat** type `-gold` for 20000, or `-gold 100000` for a custom
  amount. Repeatable. (Console prints `[GOLD] granted N to player P`.)
- **Elemental bows → elemental arrow:** buy **Phoenix Shortbow**, **Jötnar's
  Warbow**, **Raiju's Longbow** (must be standing inside a gold ring — map centre
  or west side). They auto-fuse into the **Elemental Bow**. Now right-click /
  attack a bot: arrows roll burning / frost / lightning procs and the elemental
  modifier lands on the target.
- **Elemental visuals (spec 004):** while you carry a bow, EVERY arrow you fire
  wears its element — fire wave (Phoenix), frost arrow (Jötnar), lightning bolt
  (Raiju), white comet arrow (fused; fused wins if you also hold a single bow).
  Sell/drop the bow → next arrow reverts; respawn keeps it. Landed procs show on
  the victim: flames while burning, icy tint + cold cloud while slowed, electric
  strikes while shocked.
- **Shadow Hook (W) / Grapple Volley (R):** pick/lane a Shadow archer next to a
  bot, cast W at it (hook grabs + yanks), cast R for the volley. Face the target
  so the hook fires toward it.
- **Every class kit:** each of the 7 classes has Q/W/E/D/F/R; hover the ability
  bar for tooltips, cast against a bot.
- **Camera centering:** press **Space** (or double-tap **F1**) to snap the
  camera to your hero; **hold Space** to keep it follow-centered while you
  fight — that is the same continuous follow the auto-showcase gets from the
  server-side camera lock. If the camera feels parked, you released Space.

## Full logs after a session

`game/dota/console.log` on the VM holds the whole run. Pull it:

```bash
scripts/vm.sh ssh   # then: scp the log, or Get-Content C:\...\console.log -Tail 200
```

## Building for a local Windows Dota (if not using the VM)

Generated Lua/Panorama JS are gitignored — a fresh checkout must build them:

```bash
npx tstl --project src/vscripts/tsconfig.json          # .ts -> game/scripts/vscripts/**/*.lua
npx tsc  --project src/panorama/tsconfig.json          # panorama .ts -> content/.../*.js
```

Then link the addon into your Dota install (see `scripts/vm-link.ps1` for the
junction layout) and launch with the options above.
