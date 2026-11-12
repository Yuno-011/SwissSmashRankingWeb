// Usage:
//   npm run discover -- <from YYYY-MM-DD> <to YYYY-MM-DD> [--weekends] [--min-entrants=N] [--import] [--include-skipped]
// Lists Swiss offline Ultimate tournaments of the range. With --import, every tournament not yet imported is processed:
//   - exactly one Ultimate Singles event -> imported automatically, no question
//   - several Ultimate Singles events    -> you are asked which ones to import (events you don't pick are remembered
//                                           as skipped and never proposed again; --include-skipped shows them again)
// --weekends keeps only tournaments touching a Saturday or Sunday (Europe/Zurich).
// --min-entrants=N ignores events with fewer than N entrants (so they are neither imported nor asked about).
import { parseArgs } from "node:util";
import { closeDb, getDb } from "@/db";
import { events, ignoredEvents } from "@/db/schema";
import { discoverTournaments, isUltimateSingles } from "@/lib/startgg/fetch";
import { importTournament } from "@/lib/import/importTournament";
import { chooseEventsInteractive, closePrompt } from "@/lib/import/prompt";
import { toZurichDate } from "@/lib/import/normalize";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    weekends: { type: "boolean", default: false }, import: { type: "boolean", default: false },
    "include-skipped": { type: "boolean", default: false }, "min-entrants": { type: "string" },
  },
});
const minEntrants = values["min-entrants"] ? Number(values["min-entrants"]) : 0;

/**
 * Tells whether a tournament has at least one Saturday or Sunday (Swiss time) between its start and end.
 *
 * @param startAt - start, unix seconds
 * @param endAt - end, unix seconds (or null for single-day tournaments)
 */
function touchesWeekend(startAt: number, endAt: number | null): boolean {
  const first = Date.parse(toZurichDate(new Date(startAt * 1000)) + "T12:00:00Z");
  const last = endAt ? Date.parse(toZurichDate(new Date(endAt * 1000)) + "T12:00:00Z") : first;
  for (let t = first, i = 0; t <= last && i < 8; t += 86_400_000, i++) {
    const d = new Date(t).getUTCDay();
    if (d === 0 || d === 6) return true;
  }
  return false;
}

/**
 * Lists tournaments of a date range and, with --import, imports the ones not yet in the database.
 */
async function main() {
  const [from, to] = positionals;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? ""))
    throw new Error("Usage: npm run discover -- <from YYYY-MM-DD> <to YYYY-MM-DD> [--weekends] [--min-entrants=N] [--import] [--include-skipped]");
  const db = getDb();
  const found = await discoverTournaments(Date.parse(from + "T00:00:00Z") / 1000, Date.parse(to + "T23:59:59Z") / 1000);
  const known = new Set((await db.select({ id: events.startggId }).from(events)).map((e) => e.id));
  const ignored = new Set((await db.select({ id: ignoredEvents.startggId }).from(ignoredEvents)).map((e) => e.id));

  const picked = found
    .filter((t) => t.isOnline === false && t.startAt)
    .filter((t) => !values.weekends || touchesWeekend(t.startAt!, t.endAt))
    .map((t) => ({ t, singles: t.events.filter((e) => isUltimateSingles(e) && (e.numEntrants ?? 0) >= minEntrants) }))
    .filter((x) => x.singles.length > 0)
    .sort((a, b) => a.t.startAt! - b.t.startAt!)
    .map((x) => ({
      ...x,
      pending: x.singles.filter((e) => !known.has(e.id) && (values["include-skipped"] || !ignored.has(e.id))),
      skipped: x.singles.every((e) => !known.has(e.id) && ignored.has(e.id)),
    }));

  console.log(`${found.length} tournaments found, ${picked.length} offline with Ultimate singles${values.weekends ? " on a weekend" : ""}` +
    `${minEntrants ? ` (events with at least ${minEntrants} entrants)` : ""}:\n`);
  const todo: typeof picked = [];
  for (const x of picked) {
    if (x.pending.length) todo.push(x);
    const status = !x.pending.length ? (x.skipped ? "  [skipped before]" : "  [done]")
      : x.pending.length > 1 ? "  [will ask which events]" : "  [will import automatically]";
    console.log(`${toZurichDate(new Date(x.t.startAt! * 1000))} | ${x.t.slug.replace("tournament/", "").padEnd(38)} | ${x.t.name} | ${x.t.city ?? "?"} | ` +
      `${x.singles.map((e) => `${e.name} (${e.numEntrants})`).join(", ")}${status}`);
  }
  if (!values.import) { console.log(`\n${todo.length} tournament(s) can be imported. Add --import to import them.`); return; }
  if (!todo.length) { console.log("\nNothing to import."); return; }

  for (const x of todo) {
    try {
      await importTournament(x.t.slug, { choose: chooseEventsInteractive, minEntrants, includeIgnored: values["include-skipped"] });
    } catch (e) { console.error(`FAILED ${x.t.slug}:`, e instanceof Error ? e.message : e); }
  }
  console.log("\nDone. Next: npm run rank -- compute");
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { closePrompt(); return closeDb(); });
