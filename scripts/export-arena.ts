// Writes mapgen/arena.json from the single-source-of-truth ARENA manifest.
// Run: bun run scripts/export-arena.ts
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ARENA } from "../src/vscripts/lib/arenaManifest";

const out = resolve(import.meta.dir, "../mapgen/arena.json");
writeFileSync(out, JSON.stringify(ARENA, null, 2) + "\n");
console.log(`wrote ${out}`);
