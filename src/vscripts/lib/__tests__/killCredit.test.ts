import { describe, expect, it } from "vitest";
import { resolveKillCredit } from "../killCredit";

describe("resolveKillCredit", () => {
  it("credits a normal enemy kill", () => {
    expect(resolveKillCredit({ attackerOwner: 1, victimOwner: 2, alreadyWon: false }).credit).toBe(true);
  });

  it("refuses self-kills", () => {
    expect(resolveKillCredit({ attackerOwner: 2, victimOwner: 2, alreadyWon: false }).credit).toBe(false);
  });

  it("refuses owner-less attackers (-1 / undefined)", () => {
    expect(resolveKillCredit({ attackerOwner: -1, victimOwner: 2, alreadyWon: false }).credit).toBe(false);
    expect(resolveKillCredit({ attackerOwner: undefined, victimOwner: 2, alreadyWon: false }).credit).toBe(false);
  });

  it("refuses every kill landing AFTER the match was won", () => {
    // Post-win kills used to pay the bounty and overwrite the killer's score
    // net-table row with ScoreTracker's refusal value (kills: 0).
    expect(resolveKillCredit({ attackerOwner: 1, victimOwner: 2, alreadyWon: true }).credit).toBe(false);
  });

  it("still credits the winning kill itself (winner not yet set when it lands)", () => {
    expect(resolveKillCredit({ attackerOwner: 1, victimOwner: 2, alreadyWon: false }).credit).toBe(true);
  });
});
