/**
 * Post-build pass over compiled game/scripts/vscripts/modifiers/*.lua.
 *
 * WHY: the retail macOS Dota client ships Lua without `debug` AND without a
 * usable `getfenv` stack walk, so lib/dota_ts_adapter.ts registerModifier
 * cannot find the engine's sandboxed chunk scope when LinkLuaModifier loads
 * a modifier file — it can only mirror the built class into `_G`. The engine
 * looks the class up in the CHUNK scope, not `_G`, so every lua modifier
 * failed with "Modifier script X failed to find class named X" (seen live
 * 2026-07-13, Mac client: grapple pull/stun, burning/lightning/frost arrow,
 * archer_fade — W/R "looked the same" because the pull modifier never
 * applied). Windows / tools mode keep `debug`, which is why VM qgate passed.
 *
 * HOW: inject a closure right after `local ____exports = {}` — at that point
 * the chunk-local class variables don't exist yet, so the closure's global
 * writes bind lexically to the CHUNK environment. Calling it just before
 * `return ____exports` (after the decorators ran) copies the dota-ready
 * class table from `_G` (adapter mirror) into the scope the engine reads.
 * Idempotent; safe no-op on Windows where the adapter already wrote the
 * chunk scope directly.
 *
 * Wired into `bun run build` (package.json) and scripts/sync-mac.sh.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const MARKER = "[aw-expose]";
const EXPORTS_DECL = "local ____exports = {}";
const RETURN_EXPORTS = "return ____exports";

export function injectExpose(source: string): string {
    if (source.includes(MARKER)) return source;

    const names = [...source.matchAll(/^____exports\.(modifier_\w+) = __TS__Class\(\)$/gm)].map((m) => m[1]);
    if (names.length === 0) return source;

    const declAt = source.indexOf(EXPORTS_DECL);
    const returnAt = source.lastIndexOf(RETURN_EXPORTS);
    if (declAt === -1 || returnAt === -1) return source;

    const assignments = [...new Set(names)]
        .map((n) => `    ${n} = rawget(_G, "${n}") or ____exports.${n}`)
        .join("\n");
    const closure = `\n-- ${MARKER} retail macOS: engine reads modifier classes from the chunk scope; see scripts/inject-modifier-globals.ts\nlocal ____aw_expose = function()\n${assignments}\nend`;

    const withDecl =
        source.slice(0, declAt + EXPORTS_DECL.length) + closure + source.slice(declAt + EXPORTS_DECL.length);
    const callAt = withDecl.lastIndexOf(RETURN_EXPORTS);
    return withDecl.slice(0, callAt) + "____aw_expose()\n" + withDecl.slice(callAt);
}

function main(): void {
    const dir = path.resolve(import.meta.dir, "..", "game", "scripts", "vscripts", "modifiers");
    if (!fs.existsSync(dir)) {
        console.error(`inject-modifier-globals: no compiled modifiers at ${dir} — run tstl first`);
        process.exit(1);
    }
    let changed = 0;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".lua"))) {
        const full = path.join(dir, file);
        const before = fs.readFileSync(full, "utf8");
        const after = injectExpose(before);
        if (after !== before) {
            fs.writeFileSync(full, after);
            changed++;
        }
    }
    console.log(`inject-modifier-globals: ${changed} file(s) injected`);
}

if (import.meta.main) {
    main();
}
