// Usage:
//   npm run discover -- <from YYYY-MM-DD> <to YYYY-MM-DD> [--weekends] [--min-entrants=N] [--import] [--include-skipped]
// Lists Swiss offline Ultimate tournaments of the range. With --import, every tournament not yet imported is processed:
//   - exactly one Ultimate Singles event -> imported automatically, no question
//   - several Ultimate Singles events    -> you are asked which ones to import (events you don't pick are remembered
//                                           as skipped and never proposed again; --include-skipped shows them again)
// --weekends keeps only tournaments touching a Saturday or Sunday (Europe/Zurich).
// --min-entrants=N ignores events with fewer than N entrants (so they are neither imported nor asked about).
import { parseArgs } from "node:util";
import { closeDb } from "@/db";
import { findCandidates, needsImport } from "@/lib/import/candidates";
import { importTournament } from "@/lib/import/importTournament";
import { chooseEventsInteractive, closePrompt } from "@/lib/import/prompt";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    weekends: { type: "boolean", default: false }, import: { type: "boolean", default: false },
    "include-skipped": { type: "boolean", default: false }, "min-entrants": { type: "string" },
  },
});
const minEntrants = values["min-entrants"] ? Number(values["min-entrants"]) : 0;

/**
 * Lists the tournaments of a date range and, with --import, imports the ones that still have something new.
 * The search and classification rules are shared with the admin interface (see lib/import/candidates.ts).
 */
async function main() {
  const [from, to] = positionals;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? ""))
    throw new Error("Usage: npm run discover -- <from YYYY-MM-DD> <to YYYY-MM-DD> [--weekends] [--min-entrants=N] [--import] [--include-skipped]");
  const { found, candidates } = await findCandidates({
    from, to, weekendsOnly: values.weekends, minEntrants, includeSkipped: values["include-skipped"],
  });

  console.log(`${found} tournaments found, ${candidates.length} offline with Ultimate singles${values.weekends ? " on a weekend" : ""}` +
    `${minEntrants ? ` (events with at least ${minEntrants} entrants)` : ""}:\n`);
  for (const c of candidates) {
    const status = needsImport(c) ? (c.pool.length > 1 ? "  [will ask which events]" : "  [will import automatically]")
      : c.pool.length === 0 ? "  [skipped before]" : "  [done]";
    console.log(`${c.date} | ${c.slug.padEnd(38)} | ${c.name} | ${c.city ?? "?"} | ${c.events.map((e) => `${e.name} (${e.entrants})`).join(", ")}${status}`);
  }
  const todo = candidates.filter(needsImport);
  if (!values.import) { console.log(`\n${todo.length} tournament(s) can be imported. Add --import to import them.`); return; }
  if (!todo.length) { console.log("\nNothing to import."); return; }

  for (const c of todo) {
    try {
      await importTournament(c.slug, { choose: chooseEventsInteractive, minEntrants, includeIgnored: values["include-skipped"] });
    } catch (e) { console.error(`FAILED ${c.slug}:`, e instanceof Error ? e.message : e); }
  }
  console.log("\nDone. Next: npm run rank -- compute");
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { closePrompt(); return closeDb(); });
