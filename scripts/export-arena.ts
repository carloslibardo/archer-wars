// Writes mapgen/arena.json from the single-source-of-truth ARENA manifest.
// Run: bun run scripts/export-arena.ts
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ARENA, roundForExport } from "../src/vscripts/lib/arenaManifest";

const out = resolve(import.meta.dir, "../mapgen/arena.json");
// roundForExport (see arenaManifest.ts): ARM vs x64 libm trig differs by
// 1 ULP, which tripped the CI drift gate on raw exports.
const replacer = (_key: string, value: unknown) =>
  typeof value === "number" ? roundForExport(value) : value;
writeFileSync(out, JSON.stringify(ARENA, replacer, 2) + "\n");
console.log(`wrote ${out}`);
