/**
 * Normalization of raw start.gg data into the structure we store. Pure functions, no I/O.
 */

import type { RawEntrant, RawEvent, RawSet, RawStanding, RawTournament } from "../startgg/types";

/**
 * Time zone used to decide on which calendar day an event happened.
 */
const TZ = "Europe/Zurich";

/**
 * Converts an instant to its calendar day in Swiss time.
 *
 * @param d - the instant
 * @returns the day as YYYY-MM-DD
 */
export function toZurichDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/**
 * A normalized entrant. `userId === null` means a guest without a start.gg account.
 */
export interface NEntrant {
  startggId: number;
  displayName: string;       // as typed in the bracket
  userId: number | null;     // null => no start.gg account => never ranked
  tag: string;
  prefix: string | null;
  userSlug: string | null;
  placement: number | null;
}
/**
 * A normalized game. charA/charB are the characters of entrantA/entrantB of the parent set (or null).
 */
export interface NGame {
  startggId: number | null;
  orderNum: number;
  winnerEntrantId: number | null;
  charA: number | null;
  charB: number | null;
}
/**
 * A normalized completed set. Scores are null for DQs or when the score was not reported.
 */
export interface NSet {
  startggId: number;
  entrantA: number; // start.gg entrant ids
  entrantB: number;
  winner: number;
  scoreA: number | null;
  scoreB: number | null;
  isDq: boolean;
  round: number;
  roundLabel: string | null;
  phaseName: string | null;
  completedAt: Date | null;
  games: NGame[];
}
/**
 * Everything needed to save one event, plus warnings and statistics for the import preview.
 */
export interface NormalizedEvent {
  tournament: { startggId: number; slug: string; name: string; city: string | null; timezone: string | null; countryCode: string | null };
  event: { startggId: number; name: string; numEntrants: number | null; startAt: Date | null; effectiveDate: string };
  entrants: NEntrant[];
  sets: NSet[];
  characters: { id: number; name: string }[];
  warnings: string[];
  stats: {
    setsTotal: number; setsDq: number; setsImported: number;
    entrantsTotal: number; entrantsWithAccount: number; entrantsGuest: number;
    gamesTotal: number; gamesWithCharacters: number;
  };
}

/**
 * Raw data needed to normalize one event.
 */
export interface NormalizeInput {
  tournament: RawTournament;
  event: RawEvent;
  sets: RawSet[];
  standings: RawStanding[];
}

/**
 * Turns the raw data of one event into a NormalizedEvent.
 *
 * - Only completed sets with two entrants and a valid winner are kept.
 * - DQs are detected and flagged; their scores are dropped.
 * - The effective date is the day (Swiss time) of the first completed non-DQ set, because start.gg's `startAt`
 *   is sometimes wrong. A warning is emitted when both days differ.
 *
 * @param input - tournament, event, raw sets and standings
 * @returns the normalized event
 * @throws if no usable date can be determined
 */
export function normalizeEvent({ tournament, event, sets: rawSets, standings }: NormalizeInput): NormalizedEvent {
  const warnings: string[] = [];
  const placements = new Map<number, number>();
  for (const s of standings) if (s.entrant && s.placement != null) placements.set(s.entrant.id, s.placement);

  const entrants = new Map<number, NEntrant>();
  /**
   * Registers an entrant the first time it is seen (from standings or from a set).
   */
  const addEntrant = (e: RawEntrant) => {
    if (entrants.has(e.id)) return;
    const parts = e.participants ?? [];
    if (parts.length !== 1) warnings.push(`Entrant ${e.id} "${e.name}" has ${parts.length} participants (expected 1)`);
    const p = parts[0];
    entrants.set(e.id, {
      startggId: e.id,
      displayName: e.name,
      userId: p?.user?.id ?? null,
      tag: p?.gamerTag ?? e.name,
      prefix: p?.prefix || null,
      userSlug: p?.user?.slug ? p.user.slug.replace(/^user\//, "") : null,
      placement: placements.get(e.id) ?? null,
    });
  };
  for (const s of standings) if (s.entrant) addEntrant(s.entrant);

  const characters = new Map<number, string>();
  const sets: NSet[] = [];
  let setsDq = 0, noScore = 0, oneZero = 0, skipped = 0, gamesTotal = 0, gamesWithChars = 0;

  for (const s of rawSets) {
    if (s.state !== 3 || typeof s.id !== "number") continue; // only completed, real sets
    const slotA = s.slots?.[0], slotB = s.slots?.[1];
    if (!slotA?.entrant || !slotB?.entrant || (s.slots?.length ?? 0) !== 2) { skipped++; continue; }
    if (s.winnerId !== slotA.entrant.id && s.winnerId !== slotB.entrant.id) { skipped++; continue; }
    addEntrant(slotA.entrant); addEntrant(slotB.entrant);

    const rawA = slotA.standing?.stats?.score?.value ?? null;
    const rawB = slotB.standing?.stats?.score?.value ?? null;
    const isDq = /^\s*DQ\s*$/i.test(s.displayScore ?? "") || rawA === -1 || rawB === -1;
    const scoreA = isDq ? null : rawA;
    const scoreB = isDq ? null : rawB;
    if (isDq) setsDq++;
    else {
      if (scoreA == null || scoreB == null) noScore++;
      else if (scoreA + scoreB === 1) oneZero++;
    }

    const games: NGame[] = [];
    for (const g of s.games ?? []) {
      gamesTotal++;
      const pick = (id: number) =>
        g.selections?.find((x) => x.selectionType === "CHARACTER" && x.entrant?.id === id)?.character ?? null;
      const cA = pick(slotA.entrant.id), cB = pick(slotB.entrant.id);
      for (const c of [cA, cB]) if (c) characters.set(c.id, c.name);
      if (cA || cB) gamesWithChars++;
      games.push({ startggId: g.id ?? null, orderNum: g.orderNum, winnerEntrantId: g.winnerId, charA: cA?.id ?? null, charB: cB?.id ?? null });
    }

    sets.push({
      startggId: s.id,
      entrantA: slotA.entrant.id, entrantB: slotB.entrant.id, winner: s.winnerId!,
      scoreA, scoreB, isDq,
      round: s.round ?? 0,
      roundLabel: s.fullRoundText,
      phaseName: s.phaseGroup?.phase?.name ?? null,
      completedAt: s.completedAt ? new Date(s.completedAt * 1000) : null,
      games,
    });
  }

  // Effective date: day (Zurich) of the earliest completed non-DQ set, else start.gg's startAt.
  const startAt = event.startAt ? new Date(event.startAt * 1000) : null;
  const firstSet = sets.filter((s) => !s.isDq && s.completedAt).map((s) => s.completedAt!.getTime());
  const basis = firstSet.length ? new Date(Math.min(...firstSet)) : startAt;
  if (!basis) throw new Error(`Event ${event.id}: no usable date`);
  const effectiveDate = toZurichDate(basis);
  if (startAt && toZurichDate(startAt) !== effectiveDate)
    warnings.push(`start.gg startAt day (${toZurichDate(startAt)}) differs from first set day (${effectiveDate}); using ${effectiveDate}`);

  if (skipped) warnings.push(`${skipped} completed set(s) skipped (missing entrant or winner)`);
  if (noScore) warnings.push(`${noScore} non-DQ set(s) without a score`);
  if (oneZero) warnings.push(`${oneZero} set(s) with a 1-0 score (possibly winner-only reporting)`);

  const list = [...entrants.values()];
  return {
    tournament: {
      startggId: tournament.id, slug: tournament.slug.replace(/^tournament\//, ""), name: tournament.name,
      city: tournament.city, timezone: tournament.timezone, countryCode: tournament.countryCode,
    },
    event: { startggId: event.id, name: event.name, numEntrants: event.numEntrants, startAt, effectiveDate },
    entrants: list,
    sets,
    characters: [...characters].map(([id, name]) => ({ id, name })),
    warnings,
    stats: {
      setsTotal: rawSets.length, setsDq, setsImported: sets.length,
      entrantsTotal: list.length,
      entrantsWithAccount: list.filter((e) => e.userId != null).length,
      entrantsGuest: list.filter((e) => e.userId == null).length,
      gamesTotal, gamesWithCharacters: gamesWithChars,
    },
  };
}
