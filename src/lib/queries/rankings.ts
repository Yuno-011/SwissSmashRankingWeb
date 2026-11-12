/**
 * Read-only queries behind the public ranking pages.
 * Only rankings that have been computed are ever exposed.
 */

import { desc, eq, isNotNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, players, rankingResults, rankings } from "@/db/schema";
import { rankingEventsFilter } from "@/lib/ranking/filters";

/** A ranking row as stored in the database. */
type RankingRecord = typeof rankings.$inferSelect;

/** What the home page shows for each ranking. */
export interface RankingSummary {
  slug: string;
  name: string;
  startDate: string;          // YYYY-MM-DD
  endDate: string;            // YYYY-MM-DD
  minEvents: number;
  minEntrants: number;
  computedAt: Date;
  eventCount: number;         // events that count for this ranking
  rankedPlayers: number;      // players reaching the minimum number of events
  lowAttendancePlayers: number;
}

/** A ranking with the extra information shown on its own page. */
export interface RankingDetails extends RankingSummary {
  id: number;
  previous: { slug: string; name: string } | null; // ranking the ratings were carried over from
}

/** One line of a ranking table. */
export interface RankingRow {
  playerId: number;
  position: number;           // position in the full list (used as ~#n for low-attendance players)
  officialRank: number | null; // null when the player does not reach the minimum number of events
  qualified: boolean;
  tag: string;
  prefix: string | null;
  rating: number;
  rd: number;
  score: number;              // conservative rating: rating - 2 * RD
  eventsPlayed: number;
  setsWon: number;
  setsLost: number;
}

/**
 * Adds the computed figures (event and player counts) to a ranking record.
 *
 * @param rk - a ranking that has been computed at least once
 * @returns the summary shown publicly
 */
async function summarize(rk: RankingRecord & { computedAt: Date }): Promise<RankingSummary> {
  const db = getDb();
  const [ev] = await db.select({ n: sql<number>`count(*)::int` }).from(events).where(rankingEventsFilter(rk));
  const [pl] = await db.select({
    ranked: sql<number>`(count(*) filter (where ${rankingResults.qualified}))::int`,
    total: sql<number>`count(*)::int`,
  }).from(rankingResults).where(eq(rankingResults.rankingId, rk.id));
  return {
    slug: rk.slug, name: rk.name, startDate: rk.startDate, endDate: rk.endDate,
    minEvents: rk.minEvents, minEntrants: rk.minEntrants, computedAt: rk.computedAt,
    eventCount: ev.n, rankedPlayers: pl.ranked, lowAttendancePlayers: pl.total - pl.ranked,
  };
}

/**
 * Lists the computed rankings, most recent season first.
 *
 * @returns one summary per ranking
 */
export async function listRankings(): Promise<RankingSummary[]> {
  const list = await getDb().select().from(rankings)
    .where(isNotNull(rankings.computedAt)).orderBy(desc(rankings.startDate), desc(rankings.id));
  return Promise.all(list.map((rk) => summarize({ ...rk, computedAt: rk.computedAt! })));
}

/**
 * Loads one computed ranking by its URL slug.
 *
 * @param slug - the ranking's slug
 * @returns the ranking with its previous ranking, or null if it does not exist or was never computed
 */
export async function getRanking(slug: string): Promise<RankingDetails | null> {
  const db = getDb();
  const [rk] = await db.select().from(rankings).where(eq(rankings.slug, slug));
  if (!rk || !rk.computedAt) return null;
  let previous: RankingDetails["previous"] = null;
  if (rk.previousRankingId != null) {
    const [prev] = await db.select({ slug: rankings.slug, name: rankings.name }).from(rankings)
      .where(eq(rankings.id, rk.previousRankingId));
    previous = prev ?? null;
  }
  return { ...(await summarize({ ...rk, computedAt: rk.computedAt })), id: rk.id, previous };
}

/**
 * Loads the full table of a ranking (qualified and low-attendance players), best first.
 *
 * @param rankingId - id of the ranking
 * @returns one row per player, ordered by position
 */
export async function getRankingRows(rankingId: number): Promise<RankingRow[]> {
  const rows = await getDb().select({ r: rankingResults, tag: players.tag, prefix: players.prefix })
    .from(rankingResults).innerJoin(players, eq(players.id, rankingResults.playerId))
    .where(eq(rankingResults.rankingId, rankingId)).orderBy(rankingResults.position);
  return rows.map(({ r, tag, prefix }) => ({
    playerId: r.playerId, position: r.position, officialRank: r.officialRank, qualified: r.qualified,
    tag, prefix, rating: r.rating, rd: r.rd, score: r.score,
    eventsPlayed: r.eventsPlayed, setsWon: r.setsWon, setsLost: r.setsLost,
  }));
}
