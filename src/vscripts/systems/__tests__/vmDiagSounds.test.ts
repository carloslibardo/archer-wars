// The soundevent inventory is the checklist for a human audibility pass, and
// it is a hand-maintained mirror of the `EmitSound` calls scattered across
// abilities and items — a mirror nobody diffs is exactly the drift class that
// shipped three bugs at once in this repo (playbook L21). So: scan the source
// for every emitted name and require the inventory to equal it.
// Add an EmitSound without adding it to EMITTED_SOUNDEVENTS and this fails.
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { EMITTED_SOUNDEVENTS } from "../vmDiag";

const VSCRIPTS = join(__dirname, "..", "..");
const SCANNED_DIRS = ["abilities", "items", "modifiers"];

/** Every string literal passed to an `EmitSound`-family call in the source. */
function emittedSoundevents(): string[] {
    const found = new Set<string>();

    for (const dir of SCANNED_DIRS) {
        let entries: string[];
        try {
            entries = readdirSync(join(VSCRIPTS, dir));
        } catch {
            continue; // directory is optional; absence is not a failure
        }

        for (const entry of entries) {
            if (!entry.endsWith(".ts")) continue;
            const source = readFileSync(join(VSCRIPTS, dir, entry), "utf-8");
            const pattern = /Emit(?:Global)?Sound(?:Params)?\(\s*"([^"]+)"/g;
            let match = pattern.exec(source);
            while (match !== null) {
                found.add(match[1]);
                match = pattern.exec(source);
            }
        }
    }

    return [...found].sort();
}

describe("vmDiag soundevent inventory", () => {
    it("lists exactly the soundevents the game actually emits", () => {
        const emitted = emittedSoundevents();
        expect(emitted.length, "no EmitSound calls found — scanner is broken").toBeGreaterThan(0);
        expect([...EMITTED_SOUNDEVENTS].sort()).toEqual(emitted);
    });

    it("lists no duplicates", () => {
        expect(new Set(EMITTED_SOUNDEVENTS).size).toBe(EMITTED_SOUNDEVENTS.length);
    });
});
