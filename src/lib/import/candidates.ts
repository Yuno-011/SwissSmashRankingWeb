/**
 * Finding tournaments worth importing, and which of their events are new, already imported or skipped.
 * Shared by the command-line tools and the admin interface so both follow exactly the same rules.
 */

import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { events, ignoredEvents } from "@/db/schema";
import { discoverTournaments, fetchTournament, isUltimateSingles } from "../startgg/fetch";
import type { RawEvent } from "../startgg/types";
import { toZurichDate } from "./normalize";

/** Whether an event is already in the database, was skipped on purpose, or has never been seen. */
export type EventStatus = "new" | "imported" | "skipped";

/** An Ultimate Singles event proposed for import. */
export interface CandidateEvent {
  id: number;               // start.gg event id
  name: string;
  entrants: number | null;
  status: EventStatus;
}

/** A tournament with its proposed events. */
export interface Candidate {
  slug: string;             // without the "tournament/" prefix
  name: string;
  city: string | null;
  date: string;             // YYYY-MM-DD, Swiss time
  /** Every Ultimate Singles event that passed the entrant filter. */
  events: CandidateEvent[];
  /**
   * The events actually proposed: skipped ones are left out unless explicitly included.
   * One event in the pool means "import automatically"; several means "ask which ones".
   */
  pool: CandidateEvent[];
}

/** Search settings for findCandidates. */
export interface CandidateQuery {
  from: string;             // YYYY-MM-DD
  to: string;               // YYYY-MM-DD
  weekendsOnly: boolean;
  minEntrants: number;      // events below this are ignored entirely (0 = no limit)
  includeSkipped: boolean;  // also propose events skipped earlier
}

/**
 * Tells whether a tournament has at least one Saturday or Sunday (Swiss time) between its start and end.
 *
 * @param startAt - start, unix seconds
 * @param endAt - end, unix seconds (null for single-day tournaments)
 * @returns true if the tournament touches a weekend
 */
export function touchesWeekend(startAt: number, endAt: number | null): boolean {
  const first = Date.parse(`${toZurichDate(new Date(startAt * 1000))}T12:00:00Z`);
  const last = endAt ? Date.parse(`${toZurichDate(new Date(endAt * 1000))}T12:00:00Z`) : first;
  for (let t = first, i = 0; t <= last && i < 8; t += 86_400_000, i++) {
    const day = new Date(t).getUTCDay();
    if (day === 0 || day === 6) return true;
  }
  return false;
}

/**
 * Looks up which of the given start.gg events are already imported or were skipped.
 *
 * @param ids - start.gg event ids
 * @returns a map from event id to "imported" or "skipped" (ids that were never seen are absent)
 */
async function knownStatuses(ids: number[]): Promise<Map<number, "imported" | "skipped">> {
  const out = new Map<number, "imported" | "skipped">();
  if (!ids.length) return out;
  const db = getDb();
  for (const r of await db.select({ id: ignoredEvents.startggId }).from(ignoredEvents).where(inArray(ignoredEvents.startggId, ids))) out.set(r.id, "skipped");
  for (const r of await db.select({ id: events.startggId }).from(events).where(inArray(events.startggId, ids))) out.set(r.id, "imported");
  return out;
}

/**
 * Builds a Candidate from the singles events of a tournament.
 *
 * @param base - slug, name, city and date of the tournament
 * @param singles - its Ultimate Singles events (already filtered)
 * @param statuses - known statuses of those events
 * @param includeSkipped - whether skipped events belong to the pool
 * @returns the candidate
 */
function toCandidate(
  base: Pick<Candidate, "slug" | "name" | "city" | "date">,
  singles: RawEvent[],
  statuses: Map<number, "imported" | "skipped">,
  includeSkipped: boolean,
): Candidate {
  const evs: CandidateEvent[] = singles.map((e) => ({
    id: e.id, name: e.name, entrants: e.numEntrants, status: statuses.get(e.id) ?? "new",
  }));
  return { ...base, events: evs, pool: evs.filter((e) => includeSkipped || e.status !== "skipped") };
}

/**
 * Tells whether a candidate still has something to import (at least one new event in its pool).
 *
 * @param c - the candidate
 */
export function needsImport(c: Candidate): boolean {
  return c.pool.some((e) => e.status === "new");
}

/**
 * Searches start.gg for Swiss offline Ultimate tournaments in a date range and classifies their events.
 *
 * @param q - search settings
 * @returns how many tournaments start.gg returned, and the candidates (sorted by date) that have Ultimate Singles events
 */
export async function findCandidates(q: CandidateQuery): Promise<{ found: number; candidates: Candidate[] }> {
  const found = await discoverTournaments(Date.parse(`${q.from}T00:00:00Z`) / 1000, Date.parse(`${q.to}T23:59:59Z`) / 1000);
  const kept = found
    .filter((t) => t.isOnline === false && t.startAt)
    .filter((t) => !q.weekendsOnly || touchesWeekend(t.startAt!, t.endAt))
    .map((t) => ({ t, singles: t.events.filter((e) => isUltimateSingles(e) && (e.numEntrants ?? 0) >= q.minEntrants) }))
    .filter((x) => x.singles.length > 0)
    .sort((a, b) => a.t.startAt! - b.t.startAt!);

  const statuses = await knownStatuses(kept.flatMap((x) => x.singles.map((e) => e.id)));
  const candidates = kept.map(({ t, singles }) => toCandidate({
    slug: t.slug.replace(/^tournament\//, ""), name: t.name, city: t.city,
    date: toZurichDate(new Date(t.startAt! * 1000)),
  }, singles, statuses, q.includeSkipped));
  return { found: found.length, candidates };
}

/**
 * Looks at ONE tournament (import by slug, for exceptions such as weekday events).
 * Every Ultimate Singles event is proposed, whatever its entrant count or skipped status.
 *
 * @param slugInput - slug, "tournament/slug" or URL
 * @returns the candidate, or null if the tournament does not exist or has no Ultimate Singles event
 */
export async function inspectTournament(slugInput: string): Promise<Candidate | null> {
  const t = await fetchTournament(slugInput);
  if (!t) return null;
  const singles = t.events.filter(isUltimateSingles);
  if (!singles.length) return null;
  const statuses = await knownStatuses(singles.map((e) => e.id));
  return toCandidate({
    slug: t.slug.replace(/^tournament\//, ""), name: t.name, city: t.city,
    date: toZurichDate(new Date((t.startAt ?? singles[0].startAt ?? 0) * 1000)),
  }, singles, statuses, true);
}

/**
 * Chooses which events of a multi-event pool are ticked by default: the events already imported, otherwise the
 * biggest one (usually the main bracket).
 *
 * @param pool - the proposed events of one tournament
 * @returns the ids ticked by default
 */
export function defaultSelection(pool: CandidateEvent[]): Set<number> {
  const imported = pool.filter((e) => e.status === "imported");
  if (imported.length) return new Set(imported.map((e) => e.id));
  if (!pool.length) return new Set();
  const biggest = pool.reduce((best, e) => ((e.entrants ?? 0) > (best.entrants ?? 0) ? e : best), pool[0]);
  return new Set([biggest.id]);
}
