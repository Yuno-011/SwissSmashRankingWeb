// Prints compact samples from scripts/out/ to paste back. Run: node scripts/samples.mjs
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const OUT = fileURLToPath(new URL("./out/", import.meta.url));
const files = await readdir(OUT);
/**
 * Reads and parses a JSON file from scripts/out/.
 */
const read = async (f) => JSON.parse(await readFile(join(OUT, f), "utf8"));
/**
 * Prints a section title.
 */
const section = (t) => console.log(`\n##### ${t}`);

section("EVENTS PER TOURNAMENT");
for (const f of files.filter((f) => f.endsWith(".tournament.json"))) {
  const t = await read(f);
  console.log(JSON.stringify({ name: t.name, slug: t.slug, isOnline: t.isOnline, countryCode: t.countryCode,
    events: t.events.map((e) => ({ id: e.id, name: e.name, game: e.videogame?.name, type: e.type, roster: e.teamRosterSize, entrants: e.numEntrants, startAt: e.startAt })) }));
}

section("REPORTS");
for (const f of files.filter((f) => f.endsWith(".report.json"))) {
  const r = await read(f);
  delete r.distinctRoundLabels;
  console.log(f, JSON.stringify(r));
}

let withUser, withoutUser, withChars, dqSet, noSlot;
for (const f of files.filter((f) => f.endsWith(".sets.json"))) {
  for (const s of await read(f)) {
    for (const sl of s.slots ?? []) {
      const p = sl.entrant?.participants?.[0];
      if (sl.entrant && p?.user?.id && !withUser) withUser = sl.entrant;
      if (sl.entrant && !p?.user?.id && !withoutUser) withoutUser = sl.entrant;
    }
    if (!withChars && s.games?.some((g) => g.selections?.length)) withChars = s;
    if (!dqSet && /dq/i.test(s.displayScore ?? "")) dqSet = s;
    if (!noSlot && s.slots?.some((sl) => !sl.entrant)) noSlot = s;
  }
}
section("ENTRANT WITH USER ID"); console.log(JSON.stringify(withUser));
section("ENTRANT WITHOUT USER ID"); console.log(JSON.stringify(withoutUser));
section("SET WITH CHARACTER SELECTIONS"); console.log(JSON.stringify(withChars));
section("DQ SET"); console.log(JSON.stringify(dqSet));
section("SET WITH EMPTY SLOT"); console.log(JSON.stringify(noSlot));

const rounds = new Set();
for (const f of files.filter((f) => f.endsWith(".report.json"))) (await read(f)).distinctRoundLabels?.forEach((x) => rounds.add(x));
section("ROUND LABELS"); console.log([...rounds].join(" | "));

if (files.includes("discover.json")) {
  const d = await read("discover.json");
  section("DISCOVER");
  for (const n of d.tournaments.nodes)
    console.log(`${new Date(n.startAt * 1000).toISOString().slice(0, 10)} | ${n.name} | online=${n.isOnline} | ${n.city} | ${n.events.map((e) => e.name).join(", ")}`);
}
