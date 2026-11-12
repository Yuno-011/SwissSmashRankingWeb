/**
 * Shared SQL condition describing which events count for a ranking.
 * Used both by the computation and by the public pages, so they can never disagree.
 */

import { and, gte, lte, type SQL } from "drizzle-orm";
import { events, type rankings } from "@/db/schema";

/**
 * Builds the condition selecting the events a ranking counts: effective date inside the ranking's date range,
 * and at least `minEntrants` entrants (no entrant limit when minEntrants is 0).
 *
 * @param rk - the ranking's range and entrant rule
 * @returns a Drizzle SQL condition to use in a `where` on the events table
 */
export function rankingEventsFilter(
  rk: Pick<typeof rankings.$inferSelect, "startDate" | "endDate" | "minEntrants">,
): SQL | undefined {
  return and(
    gte(events.effectiveDate, rk.startDate),
    lte(events.effectiveDate, rk.endDate),
    rk.minEntrants > 0 ? gte(events.numEntrants, rk.minEntrants) : undefined,
  );
}
