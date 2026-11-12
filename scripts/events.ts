// Usage:
//   npm run events -- list                    imported events with their start.gg ids
//   npm run events -- delete <id> [<id> ...]  remove events (e.g. amateur brackets) and never propose them again
// After deleting, run: npm run rank -- compute
import { asc, count, eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { entrants, events, tournaments } from "@/db/schema";
import { deleteEvent } from "@/lib/import/manage";

const [cmd, ...args] = process.argv.slice(2);

/**
 * Runs the events sub-command (list, delete).
 */
async function main() {
  if (cmd === "list") {
    const rows = await getDb().select({ id: events.startggId, date: events.effectiveDate, name: events.name, t: tournaments.name, n: count(entrants.id) })
      .from(events).innerJoin(tournaments, eq(tournaments.id, events.tournamentId)).leftJoin(entrants, eq(entrants.eventId, events.id))
      .groupBy(events.id, tournaments.id).orderBy(asc(events.effectiveDate), asc(events.id));
    for (const r of rows) console.log(`${r.id} | ${r.date} | ${r.t} | ${r.name} | ${r.n} entrants`);
  } else if (cmd === "delete" && args.length) {
    for (const a of args) {
      const r = await deleteEvent(Number(a));
      console.log(`Deleted "${r.name}" (${r.tournament}).`);
    }
    console.log("Rankings are now stale. Run: npm run rank -- compute");
  } else {
    throw new Error("Commands: list | delete <startgg event id> [...]");
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => closeDb());
