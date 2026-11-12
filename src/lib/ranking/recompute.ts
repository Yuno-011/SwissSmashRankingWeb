/**
 * Database side of rankings: loads data, runs the computation, stores the results.
 */

import { asc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { entrants, events, rankingHistory, rankingResults, rankings, sets } from "@/db/schema";
import { rankingEventsFilter } from "./filters";
import { computeRanking, DEFAULT_CONFIG, type CarryState, type InputEvent } from "./compute";

/**
 * Splits an array into slices of at most `size` items.
 *
 * @param arr - items to split
 * @param size - maximum slice length
 */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Recomputes one ranking from the raw sets and replaces its stored results and history.
 * A stale or never-computed previous ranking is recomputed first, then rankings built on this one are flagged stale.
 *
 * @param rankingId - id of the ranking
 * @returns number of ranked players and of events used
 * @throws if the ranking or its previous ranking does not exist
 */
export async function recomputeRanking(rankingId: number): Promise<{ players: number; events: number }> {
  const db = getDb();
  const [rk] = await db.select().from(rankings).where(eq(rankings.id, rankingId));
  if (!rk) throw new Error(`Ranking ${rankingId} not found`);

  // Carry-over from the previous ranking
  const carry = new Map<number, CarryState>();
  if (rk.previousRankingId != null) {
    const [prev] = await db.select().from(rankings).where(eq(rankings.id, rk.previousRankingId));
    if (!prev) throw new Error("Previous ranking missing");
    if (prev.stale || !prev.computedAt) await recomputeRanking(prev.id);
    const rows = await db.select().from(rankingResults).where(eq(rankingResults.rankingId, prev.id));
    for (const r of rows) carry.set(r.playerId, { rating: r.rating, rd: r.rd, vol: r.volatility, lastDate: r.lastEventDate });
  }

  // Events of the range (assigned by effective date) with their sets
  const evRows = await db.select({ id: events.id, date: events.effectiveDate }).from(events)
    .where(rankingEventsFilter(rk))
    .orderBy(asc(events.effectiveDate), asc(events.id));
  const e1 = alias(entrants, "e1"), e2 = alias(entrants, "e2");
  const inputEvents = new Map<number, InputEvent>(evRows.map((e) => [e.id, { id: e.id, date: e.date, sets: [] }]));
  for (const part of chunk(evRows.map((e) => e.id), 200)) {
    const rows = await db.select({
      eventId: sets.eventId, isDq: sets.isDq, winner: sets.winnerEntrantId,
      a: e1.id, pa: e1.playerId, b: e2.id, pb: e2.playerId,
    }).from(sets).innerJoin(e1, eq(sets.entrant1Id, e1.id)).innerJoin(e2, eq(sets.entrant2Id, e2.id))
      .where(inArray(sets.eventId, part));
    for (const r of rows) {
      inputEvents.get(r.eventId)!.sets.push({
        a: { entrantId: r.a, playerId: r.pa }, b: { entrantId: r.b, playerId: r.pb },
        winner: r.winner === r.a ? "a" : "b", isDq: r.isDq,
      });
    }
  }

  const config = (rk.config as typeof DEFAULT_CONFIG | null) ?? DEFAULT_CONFIG;
  const results = computeRanking({ events: [...inputEvents.values()], carry, minEvents: rk.minEvents, config });

  await db.transaction(async (tx) => {
    await tx.delete(rankingResults).where(eq(rankingResults.rankingId, rk.id));
    await tx.delete(rankingHistory).where(eq(rankingHistory.rankingId, rk.id));
    for (const part of chunk(results, 500)) {
      await tx.insert(rankingResults).values(part.map((r) => ({
        rankingId: rk.id, playerId: r.playerId, rating: r.rating, rd: r.rd, volatility: r.vol, score: r.score,
        eventsPlayed: r.eventsPlayed, setsWon: r.setsWon, setsLost: r.setsLost, qualified: r.qualified,
        officialRank: r.officialRank, position: r.position, lastEventDate: r.lastEventDate,
      })));
    }
    const hist = results.flatMap((r) => r.history.map((h) => ({
      rankingId: rk.id, playerId: r.playerId, eventId: h.eventId, rating: h.rating, rd: h.rd, volatility: h.vol,
    })));
    for (const part of chunk(hist, 1000)) await tx.insert(rankingHistory).values(part);
    await tx.update(rankings).set({ computedAt: new Date(), stale: false, config }).where(eq(rankings.id, rk.id));
    // Rankings that carry over from this one are now out of date.
    await tx.update(rankings).set({ stale: true }).where(eq(rankings.previousRankingId, rk.id));
  });
  return { players: results.length, events: evRows.length };
}

/**
 * Recomputes every stale ranking, oldest first, until none is left.
 *
 * @returns the ids of the recomputed rankings, in order
 */
export async function recomputeAllStale(): Promise<number[]> {
  const db = getDb();
  const done: number[] = [];
  for (let i = 0; i < 1000; i++) {
    const [next] = await db.select({ id: rankings.id }).from(rankings).where(eq(rankings.stale, true))
      .orderBy(asc(rankings.startDate), asc(rankings.id)).limit(1);
    if (!next) break;
    await recomputeRanking(next.id);
    done.push(next.id);
  }
  return done;
}
