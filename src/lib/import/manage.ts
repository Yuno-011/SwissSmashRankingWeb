/**
 * Maintenance operations on imported data.
 */

import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, ignoredEvents, importLogs, rankings, tournaments } from "@/db/schema";

/**
 * Removes an imported event with its sets, games, entrants and rating history, remembers it as skipped,
 * flags all rankings as stale, and cleans up tournaments and players left empty.
 *
 * @param startggId - start.gg id of the event
 * @returns the name of the deleted event and its tournament slug
 * @throws if the event is not in the database
 */
export async function deleteEvent(startggId: number): Promise<{ name: string; tournament: string }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ id: events.id, name: events.name, tid: events.tournamentId, tslug: tournaments.slug })
      .from(events).innerJoin(tournaments, eq(tournaments.id, events.tournamentId)).where(eq(events.startggId, startggId));
    if (!row) throw new Error(`No imported event with start.gg id ${startggId}`);

    await tx.delete(events).where(eq(events.id, row.id));
    await tx.insert(ignoredEvents).values({ startggId, tournamentSlug: row.tslug, name: row.name }).onConflictDoNothing();
    await tx.update(rankings).set({ stale: true });
    await tx.execute(sql`delete from tournaments t where t.id = ${row.tid} and not exists (select 1 from events e where e.tournament_id = t.id)`);
    // Players who only existed in this event (and are in no ranking result/history) are removed too.
    await tx.execute(sql`delete from players p where not exists (select 1 from entrants e where e.player_id = p.id)
      and not exists (select 1 from ranking_results r where r.player_id = p.id)
      and not exists (select 1 from ranking_history h where h.player_id = p.id)`);
    await tx.insert(importLogs).values({ tournamentSlug: row.tslug, eventStartggId: startggId, status: "deleted", summary: { name: row.name } });
    return { name: row.name, tournament: row.tslug };
  });
}
