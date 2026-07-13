/**
 * Machine verdict for a spec-003 showcase recording (specs/003-e2e-visual-evidence).
 *
 * Pure — no fs, no CLI — so vitest covers every rule and parse-coverage.ts just
 * feeds it log lines. The contract (markers, rules, exit codes) lives in
 * specs/003-e2e-visual-evidence/contracts/log-markers.md; change both together.
 *
 * Verdict precedence:
 *  - HANG: the log is truncated (begin without done) or the heartbeat stream is
 *    missing / non-increasing / gapped > 15 game-seconds. Coverage counts from a
 *    hung run are meaningless, so HANG short-circuits the FAIL checks. This is
 *    the log shape the 2026-07-11 engine freeze produced (only "[SHOWCASE]
 *    begin", no script error) — absence of expected future lines is the only
 *    log-side signal a hang leaves.
 *  - FAIL: coverage (42 cells / 20 items), proc landing, or fuse-chain rule
 *    violated; all reasons reported.
 *  - PASS otherwise. A PASS is still subordinate to frame review (FR-008).
 */
import { parseItemShowcaseShownLine, parseShowcaseShownLine } from "./parse-coverage";

export interface ShowcaseVerdict {
    verdict: "PASS" | "FAIL" | "HANG";
    reasons: string[];
}

export const SKILL_CELL_TOTAL = 42;
/**
 * DISTINCT item names expected in ITEM SHOWN lines. Spec 004's item pass runs
 * 23 steps (3 solo bow windows + the fuse chain re-shows the same bows), but
 * duplicates collapse here — the catalog is still 20 distinct items.
 */
export const ITEM_TOTAL = 20;
/** Heartbeats print every 5 s; 3 missed beats = frozen game clock. */
export const HEARTBEAT_MAX_GAP_S = 15;

const BEGIN_MARKER = "[SHOWCASE] begin";
const DONE_MARKER = "[SHOWCASE] done";
const FUSED_MARKER = "[SHOWCASE] ITEM FUSED";
const HEARTBEAT_MARKER = "[SHOWCASE] HEARTBEAT t=";
const PROC_MARKER = "[SHOWCASE] ITEM PROC ";

/** Extracts the game time from a `[SHOWCASE] HEARTBEAT t=<n>` line. */
export function parseHeartbeatLine(line: string): number | undefined {
    const marker = line.indexOf(HEARTBEAT_MARKER);
    if (marker < 0) return undefined;
    const t = Number(line.slice(marker + HEARTBEAT_MARKER.length).trim().split(/\s+/)[0]);
    return Number.isFinite(t) ? t : undefined;
}

export function evaluateShowcaseRun(lines: readonly string[]): ShowcaseVerdict {
    if (!lines.some(l => l.includes(BEGIN_MARKER))) {
        return { verdict: "FAIL", reasons: ["no showcase begin marker in log"] };
    }

    // HANG checks first — a truncated/frozen run invalidates everything else.
    const hang: string[] = [];
    if (!lines.some(l => l.includes(DONE_MARKER))) {
        hang.push("log truncated: begin marker present but no final done marker");
    }
    const beats = lines.map(parseHeartbeatLine).filter((t): t is number => t !== undefined);
    if (beats.length === 0) {
        hang.push("no heartbeats in log");
    } else {
        for (let i = 1; i < beats.length; i++) {
            if (beats[i] <= beats[i - 1]) {
                hang.push(`game clock not advancing: heartbeat t=${beats[i]} after t=${beats[i - 1]}`);
                break;
            }
            if (beats[i] - beats[i - 1] > HEARTBEAT_MAX_GAP_S) {
                hang.push(`heartbeat gap ${beats[i] - beats[i - 1]}s > ${HEARTBEAT_MAX_GAP_S}s (t=${beats[i - 1]}→${beats[i]})`);
                break;
            }
        }
    }
    if (hang.length > 0) return { verdict: "HANG", reasons: hang };

    const reasons: string[] = [];

    const cells = new Set<string>();
    for (const line of lines) {
        const cell = parseShowcaseShownLine(line);
        if (cell) cells.add(cell);
    }
    if (cells.size !== SKILL_CELL_TOTAL) {
        reasons.push(`skill cells ${cells.size}/${SKILL_CELL_TOTAL}`);
    }

    const items: string[] = []; // in log order, for the fuse-order rule
    const procsMissing = new Set<string>();
    for (const line of lines) {
        const name = parseItemShowcaseShownLine(line);
        if (name && !items.includes(name)) items.push(name);
        const proc = line.indexOf(PROC_MARKER);
        if (proc >= 0) {
            const [pname, status] = line.slice(proc + PROC_MARKER.length).trim().split(/\s+/);
            if (pname && status !== "landed") procsMissing.add(pname);
        }
    }
    if (items.length !== ITEM_TOTAL) {
        reasons.push(`items shown ${items.length}/${ITEM_TOTAL}`);
    }
    if (procsMissing.size > 0) {
        reasons.push(`proc MISSING: ${[...procsMissing].sort().join(", ")}`);
    }

    const fusedCount = lines.filter(l => l.includes(FUSED_MARKER)).length;
    if (fusedCount !== 1) {
        reasons.push(`ITEM FUSED marker count ${fusedCount} (expected exactly 1)`);
    } else {
        const fusedAt = lines.findIndex(l => l.includes(FUSED_MARKER));
        const burstAt = lines.findIndex(l => parseItemShowcaseShownLine(l) === "item_burst_gem");
        if (burstAt >= 0 && burstAt < fusedAt) {
            reasons.push("item_burst_gem shown BEFORE the fuse — chain order violated");
        }
    }

    return reasons.length > 0 ? { verdict: "FAIL", reasons } : { verdict: "PASS", reasons: [] };
}
