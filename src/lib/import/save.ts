/**
 * Saving a normalized event into the database.
 */

import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { characters, entrants, events, games, importLogs, players, rankings, sets, tournaments } from "@/db/schema";
import type { NormalizedEvent } from "./normalize";

/**
 * Splits an array into slices of at most `size` items (keeps SQL statements under the parameter limit).
 *
 * @param arr - items to split
 * @param size - maximum slice length
 * @returns the slices, in order
 */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Summary of what was written by saveEvent.
 */
export interface SaveResult {
  eventId: number;
  effectiveDate: string;
  players: number;
  entrants: number;
  sets: number;
  games: number;
}

/**
 * Saves one event in a single transaction. Idempotent: re-importing replaces the event's entrants, sets and games.
 *
 * - Players are upserted by start.gg user id; their tag only changes if this event is not older than the stored one.
 * - A manual date override is stored and survives later re-imports.
 * - All rankings are flagged stale because their input data changed.
 *
 * @param n - the normalized event
 * @param opts.dateOverride - YYYY-MM-DD to pin as the event date
 * @returns counts of what was saved
 */
export async function saveEvent(n: NormalizedEvent, opts: { dateOverride?: string } = {}): Promise<SaveResult> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [t] = await tx.insert(tournaments).values({
      startggId: n.tournament.startggId, slug: n.tournament.slug, name: n.tournament.name,
      city: n.tournament.city, timezone: n.tournament.timezone, countryCode: n.tournament.countryCode,
    }).onConflictDoUpdate({
      target: tournaments.startggId,
      set: { slug: n.tournament.slug, name: n.tournament.name, city: n.tournament.city,
             timezone: n.tournament.timezone, countryCode: n.tournament.countryCode, importedAt: new Date() },
    }).returning({ id: tournaments.id });

    const [existing] = await tx.select().from(events).where(eq(events.startggId, n.event.startggId));
    const keepOverride = !!existing?.dateOverridden && !opts.dateOverride;
    const effectiveDate = opts.dateOverride ?? (keepOverride ? existing!.effectiveDate : n.event.effectiveDate);
    const dateOverridden = !!opts.dateOverride || keepOverride;

    const [ev] = await tx.insert(events).values({
      startggId: n.event.startggId, tournamentId: t.id, name: n.event.name, numEntrants: n.event.numEntrants ?? n.entrants.length,
      startggStartAt: n.event.startAt, effectiveDate, dateOverridden,
    }).onConflictDoUpdate({
      target: events.startggId,
      set: { tournamentId: t.id, name: n.event.name, numEntrants: n.event.numEntrants ?? n.entrants.length,
             startggStartAt: n.event.startAt, effectiveDate, dateOverridden, importedAt: new Date() },
    }).returning({ id: events.id });

    // Wipe previous data of this event (sets cascade to games), then re-insert.
    await tx.delete(sets).where(eq(sets.eventId, ev.id));
    await tx.delete(entrants).where(eq(entrants.eventId, ev.id));

    // Players: one per start.gg user. The tag only changes if this event is not older than the stored tag.
    const tagAsOf = new Date(`${effectiveDate}T12:00:00Z`);
    const byUser = new Map<number, NormalizedEvent["entrants"][number]>();
    for (const e of n.entrants) if (e.userId != null) byUser.set(e.userId, e);
    for (const part of chunk([...byUser.values()], 500)) {
      await tx.insert(players).values(part.map((e) => ({
        startggUserId: e.userId!, slug: e.userSlug, tag: e.tag, prefix: e.prefix, tagAsOf,
      }))).onConflictDoUpdate({
        target: players.startggUserId,
        set: { slug: sql`excluded.slug`, tag: sql`excluded.tag`, prefix: sql`excluded.prefix`, tagAsOf: sql`excluded.tag_as_of` },
        setWhere: sql`${players.tagAsOf} <= excluded.tag_as_of`,
      });
    }
    const playerIds = new Map<number, number>();
    if (byUser.size) {
      for (const part of chunk([...byUser.keys()], 1000)) {
        const rows = await tx.select({ id: players.id, uid: players.startggUserId }).from(players)
          .where(inArray(players.startggUserId, part));
        for (const r of rows) playerIds.set(r.uid, r.id);
      }
    }

    // Entrants
    const entrantIds = new Map<number, number>();
    for (const part of chunk(n.entrants, 500)) {
      const rows = await tx.insert(entrants).values(part.map((e) => ({
        startggId: e.startggId, eventId: ev.id, playerId: e.userId != null ? playerIds.get(e.userId)! : null,
        displayName: e.displayName, placement: e.placement,
      }))).returning({ id: entrants.id, sg: entrants.startggId });
      for (const r of rows) entrantIds.set(r.sg, r.id);
    }

    // Characters
    for (const part of chunk(n.characters, 500)) {
      await tx.insert(characters).values(part).onConflictDoUpdate({
        target: characters.id, set: { name: sql`excluded.name` },
      });
    }

    // Sets + games
    const setIds = new Map<number, number>();
    for (const part of chunk(n.sets, 300)) {
      const rows = await tx.insert(sets).values(part.map((s) => ({
        startggId: s.startggId, eventId: ev.id,
        entrant1Id: entrantIds.get(s.entrantA)!, entrant2Id: entrantIds.get(s.entrantB)!,
        winnerEntrantId: entrantIds.get(s.winner)!,
        score1: s.scoreA, score2: s.scoreB, isDq: s.isDq, round: s.round,
        roundLabel: s.roundLabel, phaseName: s.phaseName, completedAt: s.completedAt,
      }))).returning({ id: sets.id, sg: sets.startggId });
      for (const r of rows) setIds.set(r.sg, r.id);
    }
    const gameRows = n.sets.flatMap((s) => s.games.map((g) => ({
      startggId: g.startggId, setId: setIds.get(s.startggId)!, orderNum: g.orderNum,
      winnerEntrantId: g.winnerEntrantId != null ? entrantIds.get(g.winnerEntrantId) ?? null : null,
      char1Id: g.charA, char2Id: g.charB,
    })));
    for (const part of chunk(gameRows, 1000)) await tx.insert(games).values(part);

    // Any ranking may be affected: flag all as needing a recompute.
    await tx.update(rankings).set({ stale: true });

    const result: SaveResult = {
      eventId: ev.id, effectiveDate, players: byUser.size, entrants: n.entrants.length,
      sets: n.sets.length, games: gameRows.length,
    };
    await tx.insert(importLogs).values({
      tournamentSlug: n.tournament.slug, eventStartggId: n.event.startggId, status: "ok",
      summary: { ...result, stats: n.stats, warnings: n.warnings },
    });
    return result;
  });
}
