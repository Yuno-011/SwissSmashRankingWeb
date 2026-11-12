// Usage: npm run db:reset [-- --yes] [-- --keep-skipped]
// Deletes ALL imported data and rankings (tables stay). --keep-skipped keeps the list of skipped events.
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { ask, closePrompt } from "@/lib/import/prompt";

const { values } = parseArgs({ options: { yes: { type: "boolean", default: false }, "keep-skipped": { type: "boolean", default: false } } });

/**
 * Asks for confirmation, then empties every data table.
 */
async function main() {
  const host = new URL(process.env.DATABASE_URL ?? "postgresql://missing").host;
  console.log(`Database: ${host}`);
  if (!values.yes) {
    const a = await ask(`This deletes ALL tournaments, players, sets and rankings${values["keep-skipped"] ? "" : " and the skipped-events list"}. Type "wipe" to confirm > `);
    if (a.trim() !== "wipe") { console.log("Cancelled."); return; }
  }
  const tables = ["import_logs", "ranking_history", "ranking_results", "rankings", "games", "sets", "entrants", "events", "tournaments", "characters", "players"];
  if (!values["keep-skipped"]) tables.push("ignored_events");
  await getDb().execute(sql.raw(`truncate table ${tables.join(", ")} restart identity cascade`));
  console.log("Done: database is empty.");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => { closePrompt(); return closeDb(); });
