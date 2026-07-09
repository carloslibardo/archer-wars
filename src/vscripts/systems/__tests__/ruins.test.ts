import { describe, expect, it } from "vitest";
import { ARENA } from "../../lib/arenaManifest";
import { ruinPropSpawns, RUIN_MODELS } from "../ruins";

describe("ruinPropSpawns (Phase 2 Task 9 — pure placement contract)", () => {
  it("returns exactly one entry per ARENA.ruins, at the same coordinates", () => {
    const spawns = ruinPropSpawns();
    expect(spawns).toHaveLength(ARENA.ruins.length);
    spawns.forEach((s, i) => {
      expect(s.x).toBe(ARENA.ruins[i].x);
      expect(s.y).toBe(ARENA.ruins[i].y);
    });
  });

  it("assigns a valid stock model to every ruin", () => {
    for (const s of ruinPropSpawns()) {
      expect(RUIN_MODELS).toContain(s.model);
    }
  });

  it("is pure — repeated calls agree (no wall-clock, no randomness)", () => {
    expect(ruinPropSpawns()).toEqual(ruinPropSpawns());
  });
});
