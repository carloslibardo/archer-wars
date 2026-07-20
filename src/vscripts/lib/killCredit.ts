/**
 * Should a hero death be credited at all?
 *
 * Two rules, both pure:
 *  - no self-kill / owner-less credit (suicides, denies, neutral kills);
 *  - no POST-WIN credit. `lib/score.ts#recordKill` already refuses to score
 *    once a winner exists, but it returns `{ total: 0 }` for that refusal —
 *    GameMode used to keep paying the bounty and then overwrite the killer's
 *    `archer_wars_score` net-table row with `kills: 0`, wiping the final
 *    scoreboard on any kill landing after the winning one. The winning kill
 *    itself is still fully processed (the winner is only set BY that kill).
 */
export interface KillCreditInput {
    /** PlayerID of the attacker's owner; undefined/-1 when there is none. */
    attackerOwner: number | undefined;
    /** PlayerID of the victim's owner. */
    victimOwner: number | undefined;
    /** True when the match already had a winner BEFORE this kill. */
    alreadyWon: boolean;
}

export function resolveKillCredit(input: KillCreditInput): { credit: boolean } {
    const { attackerOwner, victimOwner, alreadyWon } = input;
    if (alreadyWon) return { credit: false };
    if (attackerOwner === undefined || attackerOwner === -1) return { credit: false };
    if (attackerOwner === victimOwner) return { credit: false };
    return { credit: true };
}
