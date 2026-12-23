/**
 * Creating, editing and deleting rankings, with validation. Used by the admin interface and the command line.
 * Changing a ranking only marks it (and the rankings built on it) stale; call recomputeAllStale() afterwards.
 */

import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { rankings } from "@/db/schema";
import { slugify } from "../slug";
import { DEFAULT_CONFIG } from "./compute";

/** A validated set of ranking settings. */
export interface RankingInput {
  name: string;
  slug: string;
  startDate: string;              // YYYY-MM-DD
  endDate: string;                // YYYY-MM-DD
  minEvents: number;              // events a player needs to be officially ranked
  minEntrants: number;            // events with fewer entrants are ignored (0 = no limit)
  previousRankingId: number | null;
}

/** Error with a message that is safe to show to the admin. */
export class RankingError extends Error {}

/**
 * Tells whether text is a real calendar date written as YYYY-MM-DD.
 *
 * @param s - text to check
 */
function isValidDate(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
    && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}

/**
 * Parses an integer field within bounds.
 *
 * @param raw - the text typed by the admin
 * @param label - field name for error messages
 * @param min - smallest allowed value
 * @param max - largest allowed value
 * @returns the number
 * @throws RankingError if it is not an integer in range
 */
function parseInteger(raw: string | undefined, label: string, min: number, max: number): number {
  const n = Number(raw);
  if (raw === undefined || raw.trim() === "" || !Number.isInteger(n) || n < min || n > max)
    throw new RankingError(`${label} must be a whole number between ${min} and ${max}.`);
  return n;
}

/**
 * Validates the raw form fields of a ranking.
 *
 * @param raw - text fields: name, slug (optional), startDate, endDate, minEvents, minEntrants, previousRankingId (optional)
 * @returns the cleaned settings
 * @throws RankingError describing the first problem found
 */
export function parseRankingInput(raw: Record<string, string | undefined>): RankingInput {
  const name = (raw.name ?? "").trim();
  if (!name || name.length > 80) throw new RankingError("Name is required (80 characters at most).");
  const slug = (raw.slug ?? "").trim() || slugify(name);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new RankingError("Slug may only contain lowercase letters, digits and dashes.");
  if (!isValidDate(raw.startDate)) throw new RankingError("Start date is not a valid date.");
  if (!isValidDate(raw.endDate)) throw new RankingError("End date is not a valid date.");
  if (raw.startDate > raw.endDate) throw new RankingError("The start date must not be after the end date.");
  const prev = (raw.previousRankingId ?? "").trim();
  return {
    name, slug, startDate: raw.startDate, endDate: raw.endDate,
    minEvents: parseInteger(raw.minEvents, "Minimum events", 1, 100),
    minEntrants: parseInteger(raw.minEntrants, "Minimum entrants", 0, 1000),
    previousRankingId: prev === "" ? null : parseInteger(prev, "Previous ranking", 1, 1_000_000_000),
  };
}

/**
 * Checks that choosing `previousId` as previous ranking of `rankingId` would not create a loop
 * (a ranking cannot descend from itself) and that the previous ranking exists.
 *
 * @param rankingId - the ranking being edited (null when creating a new one)
 * @param previousId - the proposed previous ranking
 * @throws RankingError if it does not exist or would create a loop
 */
async function assertValidPrevious(rankingId: number | null, previousId: number): Promise<void> {
  const db = getDb();
  let cursor: number | null = previousId;
  for (let i = 0; cursor !== null && i < 1000; i++) {
    if (cursor === rankingId) throw new RankingError("A ranking cannot build on itself (directly or through other rankings).");
    const [row] = await db.select({ prev: rankings.previousRankingId }).from(rankings).where(eq(rankings.id, cursor));
    if (!row) throw new RankingError("The chosen previous ranking does not exist.");
    cursor = row.prev;
  }
}

/**
 * Checks that no other ranking already uses the slug.
 *
 * @param slug - the proposed slug
 * @param exceptId - ranking to ignore (the one being edited)
 * @throws RankingError if the slug is taken
 */
async function assertSlugFree(slug: string, exceptId: number | null): Promise<void> {
  const [row] = await getDb().select({ id: rankings.id }).from(rankings).where(eq(rankings.slug, slug));
  if (row && row.id !== exceptId) throw new RankingError(`The slug "${slug}" is already used by another ranking.`);
}

/**
 * Creates a ranking (stale until computed).
 *
 * @param input - validated settings
 * @returns the new ranking's id
 * @throws RankingError if the slug is taken or the previous ranking is invalid
 */
export async function createRanking(input: RankingInput): Promise<number> {
  await assertSlugFree(input.slug, null);
  if (input.previousRankingId !== null) await assertValidPrevious(null, input.previousRankingId);
  const [row] = await getDb().insert(rankings).values({ ...input, config: DEFAULT_CONFIG, stale: true }).returning({ id: rankings.id });
  return row.id;
}

/**
 * Updates a ranking's settings and marks it stale.
 *
 * @param id - ranking id
 * @param input - validated settings
 * @throws RankingError if the ranking does not exist, the slug is taken or the previous ranking is invalid
 */
export async function updateRanking(id: number, input: RankingInput): Promise<void> {
  const db = getDb();
  const [existing] = await db.select({ id: rankings.id }).from(rankings).where(eq(rankings.id, id));
  if (!existing) throw new RankingError("This ranking does not exist any more.");
  await assertSlugFree(input.slug, id);
  if (input.previousRankingId !== null) await assertValidPrevious(id, input.previousRankingId);
  await db.update(rankings).set({ ...input, stale: true }).where(eq(rankings.id, id));
}

/**
 * Deletes a ranking with its results. Rankings that built on it lose their previous ranking and become stale.
 *
 * @param id - ranking id
 * @returns the slugs of the rankings that were built on it
 */
export async function deleteRanking(id: number): Promise<string[]> {
  const db = getDb();
  const dependents = await db.select({ slug: rankings.slug }).from(rankings).where(eq(rankings.previousRankingId, id));
  await db.update(rankings).set({ stale: true }).where(eq(rankings.previousRankingId, id));
  await db.delete(rankings).where(eq(rankings.id, id));
  return dependents.map((d) => d.slug);
}
