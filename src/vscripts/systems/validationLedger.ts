/**
 * Coverage ledger for validation recording mode (spec 001).
 *
 * TWO halves, mirroring the qualityGate split:
 *   - PURE (buildCoverageReport / parseCoverageLine): no engine globals, so
 *     vitest and the Mac-side scripts/parse-coverage.ts can both use them to
 *     turn a captured console.log into a coverage table + explicit gap list.
 *   - OBSERVER (the `validationLedger` singleton): armed only in validation
 *     mode; each first-seen observation prints one `[COVERAGE] ...` line the VM
 *     console captures. Deduped so a bot casting archer_arrow 400× prints once.
 *
 * The observer follows the existing engine-singleton pattern (bots/combatDiag,
 * bots/threatRegistrySingleton): call sites stay one-liners and no-op unless
 * armed, so hooking it into botAgent costs nothing in real matches.
 */

export type CoverageKind = "class" | "ability" | "item-bought" | "item-used";

export interface CoverageEvent {
    kind: CoverageKind;
    player: number;
    name: string;
    /** Game time (seconds) of the observation. */
    t: number;
}

export interface CoverageSection {
    observed: string[];
    missing: string[];
}

export interface CoverageReport {
    classes: CoverageSection;
    abilities: CoverageSection;
    /** Items observed as bought and/or used (union), against the item catalog. */
    items: CoverageSection;
}

export interface CoverageCatalogs {
    classes: readonly string[];
    abilities: readonly string[];
    items: readonly string[];
}

const COVERAGE_PREFIX = "[COVERAGE]";

/** Serialize one observation to its console line (also the parse contract). */
export function coverageLine(kind: CoverageKind, player: number, name: string, t: number): string {
    return `${COVERAGE_PREFIX} kind=${kind} player=${player} name=${name} t=${t}`;
}

/**
 * Parse one console line into a CoverageEvent, or undefined if it isn't a
 * coverage line. Tolerant of surrounding timestamps/log prefixes (matches on
 * the marker anywhere in the line).
 */
export function parseCoverageLine(line: string): CoverageEvent | undefined {
    const idx = line.indexOf(COVERAGE_PREFIX);
    if (idx < 0) return undefined;
    // Split-based (no regex): TSTL can't transpile String.match, and this file
    // is imported by the engine (the observer singleton) so it must transpile.
    // Field values (ids, numbers) never contain spaces, so a space split is safe.
    const body = line.slice(idx + COVERAGE_PREFIX.length).trim();
    const fields: Record<string, string> = {};
    for (const token of body.split(" ")) {
        if (!token) continue;
        const eq = token.indexOf("=");
        if (eq <= 0) continue;
        fields[token.slice(0, eq)] = token.slice(eq + 1);
    }
    const kind = fields["kind"] as CoverageKind | undefined;
    const name = fields["name"];
    if (!kind || !name) return undefined;
    const player = Number(fields["player"] ?? "-1");
    const t = Number(fields["t"] ?? "0");
    return { kind, player, name, t };
}

function section(observedNames: Set<string>, catalog: readonly string[]): CoverageSection {
    const observed: string[] = [];
    const missing: string[] = [];
    for (const name of catalog) {
        if (observedNames.has(name)) observed.push(name);
        else missing.push(name);
    }
    return { observed, missing };
}

/** Aggregate events into a per-catalog observed/missing report. */
export function buildCoverageReport(events: readonly CoverageEvent[], catalogs: CoverageCatalogs): CoverageReport {
    const classes = new Set<string>();
    const abilities = new Set<string>();
    const items = new Set<string>();
    for (const e of events) {
        if (e.kind === "class") classes.add(e.name);
        else if (e.kind === "ability") abilities.add(e.name);
        else if (e.kind === "item-bought" || e.kind === "item-used") items.add(e.name);
    }
    return {
        classes: section(classes, catalogs.classes),
        abilities: section(abilities, catalogs.abilities),
        items: section(items, catalogs.items),
    };
}

// ---- observer singleton (engine side) ---------------------------------

class ValidationLedger {
    private armed = false;
    private seen = new Set<string>();

    /** Turn on printing (validation mode only). No-op observer until armed. */
    arm(): void {
        this.armed = true;
    }

    private emit(kind: CoverageKind, player: PlayerID, name: string, t: number): void {
        if (!this.armed) return;
        const key = `${kind}:${name}`;
        if (this.seen.has(key)) return; // first occurrence per (kind,name) only
        this.seen.add(key);
        print(coverageLine(kind, player, name, t));
    }

    observeClass(player: PlayerID, heroName: string, t: number): void {
        this.emit("class", player, heroName, t);
    }
    observeAbility(player: PlayerID, abilityName: string, t: number): void {
        this.emit("ability", player, abilityName, t);
    }
    observeItemBought(player: PlayerID, itemName: string, t: number): void {
        this.emit("item-bought", player, itemName, t);
    }
    observeItemUsed(player: PlayerID, itemName: string, t: number): void {
        this.emit("item-used", player, itemName, t);
    }
}

/** Shared observer — armed by e2eBots when validation mode is on. */
export const validationLedger = new ValidationLedger();
