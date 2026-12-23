/**
 * Read-only queries behind the admin screens.
 */

import { asc, count, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, ignoredEvents, importLogs, players, rankings, sets, tournaments } from "@/db/schema";

/** Totals shown on the admin dashboard. */
export interface DashboardData {
  counts: { tournaments: number; events: number; players: number; sets: number };
  staleRankings: number;
  recentLogs: { at: Date; slug: string | null; status: string; text: string }[];
}

/** One imported event in the admin events list. */
export interface AdminEvent {
  startggId: number;
  name: string;
  tournamentName: string;
  tournamentSlug: string;
  date: string;
  dateOverridden: boolean;
  numEntrants: number | null;
  sets: number;
}

/** One ranking in the admin rankings list. */
export interface AdminRanking {
  id: number;
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  minEvents: number;
  minEntrants: number;
  previousName: string | null;
  stale: boolean;
  computedAt: Date | null;
}

/**
 * Gathers the figures of the dashboard: table totals, number of stale rankings and the latest import log lines.
 *
 * @returns the dashboard data
 */
export async function getDashboard(): Promise<DashboardData> {
  const db = getDb();
  const total = async (t: typeof tournaments | typeof events | typeof players | typeof sets) =>
    (await db.select({ n: count() }).from(t))[0].n;
  const [stale] = await db.select({ n: count() }).from(rankings).where(eq(rankings.stale, true));
  const logs = await db.select().from(importLogs).orderBy(desc(importLogs.at)).limit(12);
  return {
    counts: { tournaments: await total(tournaments), events: await total(events), players: await total(players), sets: await total(sets) },
    staleRankings: stale.n,
    recentLogs: logs.map((l) => {
      const s = (l.summary ?? {}) as { name?: string; sets?: number; effectiveDate?: string };
      const text = l.status === "deleted" ? `deleted "${s.name ?? "event"}"` : `imported ${l.eventStartggId} (${s.sets ?? "?"} sets, ${s.effectiveDate ?? "?"})`;
      return { at: l.at, slug: l.tournamentSlug, status: l.status, text };
    }),
  };
}

/**
 * Lists every imported event with its tournament, date and set count, oldest first.
 *
 * @returns the events
 */
export async function listAdminEvents(): Promise<AdminEvent[]> {
  const db = getDb();
  const rows = await db.select({
    startggId: events.startggId, id: events.id, name: events.name, date: events.effectiveDate, overridden: events.dateOverridden,
    numEntrants: events.numEntrants, tName: tournaments.name, tSlug: tournaments.slug,
  }).from(events).innerJoin(tournaments, eq(tournaments.id, events.tournamentId)).orderBy(asc(events.effectiveDate), asc(events.id));
  const setCounts = new Map((await db.select({ eventId: sets.eventId, n: sql<number>`count(*)::int` }).from(sets).groupBy(sets.eventId)).map((r) => [r.eventId, r.n]));
  return rows.map((r) => ({
    startggId: r.startggId, name: r.name, tournamentName: r.tName, tournamentSlug: r.tSlug, date: r.date,
    dateOverridden: r.overridden, numEntrants: r.numEntrants, sets: setCounts.get(r.id) ?? 0,
  }));
}

/**
 * Lists the events that were skipped on purpose.
 *
 * @returns start.gg id, name and tournament slug of each skipped event
 */
export async function listSkippedEvents(): Promise<{ startggId: number; name: string | null; tournamentSlug: string | null }[]> {
  return getDb().select({ startggId: ignoredEvents.startggId, name: ignoredEvents.name, tournamentSlug: ignoredEvents.tournamentSlug })
    .from(ignoredEvents).orderBy(desc(ignoredEvents.at));
}

/**
 * Lists every ranking (computed or not) with its settings and state, most recent first.
 *
 * @returns the rankings
 */
export async function listAdminRankings(): Promise<AdminRanking[]> {
  const db = getDb();
  const all = await db.select().from(rankings).orderBy(desc(rankings.startDate), desc(rankings.id));
  const names = new Map(all.map((r) => [r.id, r.name]));
  return all.map((r) => ({
    id: r.id, name: r.name, slug: r.slug, startDate: r.startDate, endDate: r.endDate, minEvents: r.minEvents,
    minEntrants: r.minEntrants, previousName: r.previousRankingId ? names.get(r.previousRankingId) ?? null : null,
    stale: r.stale, computedAt: r.computedAt,
  }));
}

/**
 * Loads one ranking's settings for the edit form.
 *
 * @param id - ranking id
 * @returns the ranking row, or null if it does not exist
 */
export async function getRankingForEdit(id: number) {
  const [r] = await getDb().select().from(rankings).where(eq(rankings.id, id));
  return r ?? null;
}

/**
 * Lists rankings that can be chosen as "previous ranking" in a form.
 *
 * @param exceptId - ranking to leave out (the one being edited)
 * @returns id, name and date range of each option, oldest first
 */
export async function listRankingOptions(exceptId?: number): Promise<{ id: number; name: string; startDate: string; endDate: string }[]> {
  const all = await getDb().select({ id: rankings.id, name: rankings.name, startDate: rankings.startDate, endDate: rankings.endDate })
    .from(rankings).orderBy(asc(rankings.startDate));
  return all.filter((r) => r.id !== exceptId);
}

