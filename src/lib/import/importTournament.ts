/**
 * Import workflow for one tournament: fetch, choose events, normalize, save.
 */

import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { events, ignoredEvents } from "@/db/schema";
import { fetchEventSets, fetchEventStandings, fetchTournament, isUltimateSingles, parseTournamentSlug } from "../startgg/fetch";
import { normalizeEvent } from "./normalize";
import { saveEvent } from "./save";

/**
 * One selectable event shown to the person running the import.
 */
export interface EventChoice { id: number; name: string; entrants: number | null; imported: boolean }

/**
 * Options of importTournament.
 */
export interface ImportOptions {
  dryRun?: boolean;
  minEntrants?: number;                   // singles events with fewer entrants are not proposed
  includeIgnored?: boolean;               // also propose events that were skipped before
  eventIds?: number[];                    // explicit selection (skips the question)
  dateOverrides?: Map<number, string>;    // eventId -> YYYY-MM-DD
  /** Called when the tournament has several Ultimate Singles events. Must return the ids to import. */
  choose?: (tournamentName: string, options: EventChoice[]) => Promise<number[]>;
  log?: (msg: string) => void;
}

/**
 * Imports (or previews with dryRun) the Ultimate Singles events of one tournament.
 *
 * - Exactly one candidate event: imported automatically.
 * - Several candidates: `choose` is asked which ones; the others are remembered as skipped.
 *
 * @param slugInput - slug, "tournament/slug" or URL
 * @param opts - see ImportOptions
 * @returns the number of events processed
 * @throws if the tournament or any Ultimate Singles event cannot be found
 */
export async function importTournament(slugInput: string, opts: ImportOptions = {}): Promise<number> {
  const log = opts.log ?? console.log;
  const db = getDb();
  const slug = parseTournamentSlug(slugInput);
  const tournament = await fetchTournament(slug);
  if (!tournament) throw new Error(`Tournament not found: ${slug}`);
  log(`\n${tournament.name} (${tournament.slug}) | online=${tournament.isOnline} | ${tournament.city ?? "?"}`);

  let candidates;
  if (opts.eventIds) {
    candidates = tournament.events.filter((e) => opts.eventIds!.includes(e.id));
  } else {
    const singles = tournament.events.filter((e) => isUltimateSingles(e) && (e.numEntrants ?? 0) >= (opts.minEntrants ?? 0));
    if (!singles.length) throw new Error(`No Ultimate Singles event found${opts.minEntrants ? ` with at least ${opts.minEntrants} entrants` : ""}`);
    const ids = singles.map((e) => e.id);
    const ignored = new Set((await db.select({ id: ignoredEvents.startggId }).from(ignoredEvents).where(inArray(ignoredEvents.startggId, ids))).map((r) => r.id));
    const known = new Set((await db.select({ id: events.startggId }).from(events).where(inArray(events.startggId, ids))).map((r) => r.id));
    const pool = singles.filter((e) => opts.includeIgnored || !ignored.has(e.id));
    if (!pool.length) { log("   all Ultimate Singles events of this tournament were previously skipped"); return 0; }
    if (pool.length === 1) {
      candidates = pool;
    } else {
      if (!opts.choose) throw new Error(`Several Ultimate Singles events (${pool.map((e) => e.id).join(", ")}): pass eventIds`);
      const chosen = new Set(await opts.choose(tournament.name, pool.map((e) => ({ id: e.id, name: e.name, entrants: e.numEntrants, imported: known.has(e.id) }))));
      candidates = pool.filter((e) => chosen.has(e.id));
      const rejected = pool.filter((e) => !chosen.has(e.id) && !known.has(e.id));
      if (rejected.length && !opts.dryRun) {
        await db.insert(ignoredEvents).values(rejected.map((e) => ({ startggId: e.id, tournamentSlug: slug, name: e.name }))).onConflictDoNothing();
        log(`   remembered ${rejected.length} skipped event(s): ${rejected.map((e) => e.name).join(", ")}`);
      }
    }
  }
  if (!candidates.length) { log("   nothing selected"); return 0; }
  for (const e of tournament.events)
    log(` ${candidates.includes(e) ? "[x]" : "[ ]"} ${e.id} ${e.name} (type ${e.type}, ${e.numEntrants} entrants)`);

  for (const event of candidates) {
    log(`-> ${event.name} (${event.id})`);
    const sets = await fetchEventSets(event.id);
    const standings = await fetchEventStandings(event.id);
    const n = normalizeEvent({ tournament, event, sets, standings });
    log(`   date: ${n.event.effectiveDate} | ${JSON.stringify(n.stats)}`);
    for (const w of n.warnings) log(`   WARNING: ${w}`);
    if (opts.dryRun) continue;
    log(`   saved: ${JSON.stringify(await saveEvent(n, { dateOverride: opts.dateOverrides?.get(event.id) }))}`);
    await db.delete(ignoredEvents).where(eq(ignoredEvents.startggId, event.id)); // imported now: no longer "skipped"
  }
  return candidates.length;
}
