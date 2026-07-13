/**
 * Spec 004 FR-012 — dense proc-window computation for the showcase pipeline.
 *
 * Maps each elemental-bow item step to a video-time window so `vm.sh` can
 * extract 15 fps frames of exactly the shot → travel → status-FX span:
 *
 *   startSec = (ITEM SHOWN wallclock − RECORD START wallclock) − DENSE_LEAD_S
 *
 * `RECORD START <yyyy-MM-dd HH:mm:ss>` is written into the result file by
 * `vm-showcase.ps1` the moment ffmpeg capture starts, on the SAME VM clock
 * that stamps console.log lines (`MM/dd HH:mm:ss …`), so the subtraction is
 * exact. Console lines carry no year — the RECORD START year is assumed
 * (showcase runs last minutes, never across New Year).
 *
 * Pure evaluator + tiny CLI; unit-tested in tests/denseWindows.test.ts.
 * Missing RECORD START (older result files) yields [] — callers warn and skip
 * dense extraction, never failing the standard bundle.
 */

/** Seconds of pre-roll before the ITEM SHOWN moment (covers the buy + draw). */
export const DENSE_LEAD_S = 1;
/** Window length: 1 s lead + 1.3 s arrow travel + FX dwell. */
export const DENSE_WINDOW_S = 8;

/** The four bow steps that get a dense window (contracts/visuals-and-markers.md C3). */
export const DENSE_BOW_ITEMS: readonly string[] = [
    "item_phoenix_shortbow",
    "item_jotnar_warbow",
    "item_raiju_longbow",
    "item_elemental_bow",
];

export interface DenseWindow {
    label: string;
    startSec: number;
    durSec: number;
}

export interface WallClock {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}

const RECORD_START_RE = /RECORD START (\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const ITEM_SHOWN_RE = /^(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}).*\[SHOWCASE\] ITEM SHOWN (item_\w+)/;

export function parseRecordStart(resultLines: readonly string[]): WallClock | undefined {
    for (const line of resultLines) {
        const m = RECORD_START_RE.exec(line);
        if (m) {
            const [, y, mo, d, h, mi, s] = m;
            return { year: +y, month: +mo, day: +d, hour: +h, minute: +mi, second: +s };
        }
    }
    return undefined;
}

function toEpochSeconds(w: WallClock): number {
    return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) / 1000;
}

export function evaluateDenseWindows(resultLines: readonly string[], consoleLines: readonly string[]): DenseWindow[] {
    const recordStart = parseRecordStart(resultLines);
    if (!recordStart) return [];
    const startEpoch = toEpochSeconds(recordStart);

    const windows: DenseWindow[] = [];
    const seen = new Set<string>();
    for (const line of consoleLines) {
        const m = ITEM_SHOWN_RE.exec(line);
        if (!m) continue;
        const [, month, day, hour, minute, second, item] = m;
        if (!DENSE_BOW_ITEMS.includes(item) || seen.has(item)) continue;
        seen.add(item);
        const shownEpoch = toEpochSeconds({
            year: recordStart.year,
            month: +month,
            day: +day,
            hour: +hour,
            minute: +minute,
            second: +second,
        });
        windows.push({
            label: item,
            startSec: Math.max(0, shownEpoch - startEpoch - DENSE_LEAD_S),
            durSec: DENSE_WINDOW_S,
        });
    }
    return windows;
}

// CLI: bun run scripts/denseWindows.ts <resultFile> <consoleLog>
// Prints one "label startSec durSec" line per window (consumed by vm.sh).
if (import.meta.main) {
    const [resultPath, consolePath] = process.argv.slice(2);
    if (!resultPath || !consolePath) {
        console.error("usage: bun run scripts/denseWindows.ts <resultFile> <consoleLog>");
        process.exit(2);
    }
    const fs = await import("node:fs");
    const read = (p: string): string[] => fs.readFileSync(p, "utf8").split(/\r?\n/);
    for (const w of evaluateDenseWindows(read(resultPath), read(consolePath))) {
        console.log(`${w.label} ${w.startSec} ${w.durSec}`);
    }
}
