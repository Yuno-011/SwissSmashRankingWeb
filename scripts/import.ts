// Usage:
//   npm run import -- <slug-or-url> [--dry-run] [--events=ID,ID] [--min-entrants=N] [--include-skipped] [--date=EVENTID:YYYY-MM-DD]
// One Ultimate Singles event: imported automatically. Several: you are asked which ones (or pass --events).
import { parseArgs } from "node:util";
import { closeDb } from "@/db";
import { importTournament } from "@/lib/import/importTournament";
import { chooseEventsInteractive, closePrompt } from "@/lib/import/prompt";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "dry-run": { type: "boolean", default: false },
    events: { type: "string" },
    "min-entrants": { type: "string" },
    "include-skipped": { type: "boolean", default: false },
    date: { type: "string", multiple: true },
  },
});

/**
 * Imports one tournament; see the usage at the top of the file.
 */
async function main() {
  if (!positionals[0]) throw new Error("Usage: npm run import -- <slug> [--dry-run] [--events=ID,ID] [--min-entrants=N] [--include-skipped] [--date=EVENTID:YYYY-MM-DD]");
  await importTournament(positionals[0], {
    dryRun: values["dry-run"],
    choose: chooseEventsInteractive,
    minEntrants: values["min-entrants"] ? Number(values["min-entrants"]) : 0,
    includeIgnored: values["include-skipped"],
    eventIds: values.events?.split(",").map(Number),
    dateOverrides: new Map((values.date ?? []).map((d) => { const [id, day] = d.split(":"); return [Number(id), day] as const; })),
  });
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { closePrompt(); return closeDb(); });
