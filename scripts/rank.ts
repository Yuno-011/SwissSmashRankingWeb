// Usage:
//   npm run rank -- create --name "Season 1" --start 2026-01-01 --end 2026-06-30 [--min-events 3] [--min-entrants 8] [--previous <slug>] [--slug <slug>]
//   npm run rank -- edit <slug> [--name ..] [--start ..] [--end ..] [--min-events N] [--min-entrants N] [--previous <slug|none>]
//   npm run rank -- delete <slug>
//   npm run rank -- compute [<slug>]        (no slug = recompute everything that is stale)
//   npm run rank -- show <slug> [--all]     (--all includes low-attendance players, shown as ~#n)
//   npm run rank -- list
import { parseArgs } from "node:util";
import { asc, eq } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { players, rankingResults, rankings } from "@/db/schema";
import { recomputeAllStale, recomputeRanking } from "@/lib/ranking/recompute";
import { DEFAULT_CONFIG } from "@/lib/ranking/compute";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string" }, slug: { type: "string" }, start: { type: "string" }, end: { type: "string" },
    "min-events": { type: "string" }, "min-entrants": { type: "string" }, previous: { type: "string" }, all: { type: "boolean", default: false },
  },
});
const [cmd, arg] = positionals;
/**
 * Turns a ranking name into a URL-friendly slug ("Season 1" -> "season-1").
 */
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/**
 * Checks the YYYY-MM-DD format.
 */
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Loads a ranking by slug.
 *
 * @throws if there is none
 */
async function bySlug(slug: string) {
  const [r] = await getDb().select().from(rankings).where(eq(rankings.slug, slug));
  if (!r) throw new Error(`No ranking with slug "${slug}"`);
  return r;
}

/**
 * Runs the ranking sub-command given on the command line (create, edit, delete, compute, show, list).
 */
async function main() {
  const db = getDb();
  if (cmd === "create") {
    if (!values.name || !isDate(values.start) || !isDate(values.end)) throw new Error("create needs --name, --start YYYY-MM-DD, --end YYYY-MM-DD");
    if (values.start! > values.end!) throw new Error("--start must not be after --end");
    const prev = values.previous ? await bySlug(values.previous) : null;
    if (prev && prev.endDate >= values.start!) console.warn("WARNING: the previous ranking ends after this one starts.");
    const [r] = await db.insert(rankings).values({
      name: values.name, slug: values.slug ?? slugify(values.name), startDate: values.start!, endDate: values.end!,
      minEvents: Number(values["min-events"] ?? 3), minEntrants: Number(values["min-entrants"] ?? 0), previousRankingId: prev?.id ?? null, config: DEFAULT_CONFIG,
    }).returning();
    console.log(`Created "${r.name}" (${r.slug}). Computing...`);
    console.log(await recomputeRanking(r.id));
  } else if (cmd === "edit") {
    if (!arg) throw new Error("edit needs a ranking slug");
    const r = await bySlug(arg);
    const patch: Partial<typeof rankings.$inferInsert> = {};
    if (values.name) patch.name = values.name;
    if (values.start) { if (!isDate(values.start)) throw new Error("--start must be YYYY-MM-DD"); patch.startDate = values.start; }
    if (values.end) { if (!isDate(values.end)) throw new Error("--end must be YYYY-MM-DD"); patch.endDate = values.end; }
    if (values["min-events"]) patch.minEvents = Number(values["min-events"]);
    if (values["min-entrants"]) patch.minEntrants = Number(values["min-entrants"]);
    if (values.previous) patch.previousRankingId = values.previous === "none" ? null : (await bySlug(values.previous)).id;
    if (!Object.keys(patch).length) throw new Error("Nothing to change: pass --name/--start/--end/--min-events/--min-entrants/--previous");
    if ((patch.startDate ?? r.startDate) > (patch.endDate ?? r.endDate)) throw new Error("start must not be after end");
    if (patch.previousRankingId === r.id) throw new Error("A ranking cannot be its own previous ranking");
    await db.update(rankings).set({ ...patch, stale: true }).where(eq(rankings.id, r.id));
    console.log("Updated. Recomputed ranking ids (including rankings that build on it):", await recomputeAllStale());
  } else if (cmd === "delete") {
    if (!arg) throw new Error("delete needs a ranking slug");
    const r = await bySlug(arg);
    const dependents = await db.select({ slug: rankings.slug }).from(rankings).where(eq(rankings.previousRankingId, r.id));
    await db.update(rankings).set({ stale: true }).where(eq(rankings.previousRankingId, r.id));
    await db.delete(rankings).where(eq(rankings.id, r.id));
    console.log(`Deleted "${r.name}".`);
    if (dependents.length) {
      console.log(`WARNING: ${dependents.map((d) => d.slug).join(", ")} had it as previous ranking and now start from default ratings.`);
      console.log("Recomputed:", await recomputeAllStale());
    }
  } else if (cmd === "compute") {
    if (arg) console.log(await recomputeRanking((await bySlug(arg)).id));
    else console.log("Recomputed ranking ids:", await recomputeAllStale());
  } else if (cmd === "list") {
    for (const r of await db.select().from(rankings).orderBy(asc(rankings.startDate)))
      console.log(`${r.slug} | ${r.name} | ${r.startDate} → ${r.endDate} | min ${r.minEvents} events | min ${r.minEntrants} entrants | ${r.stale ? "STALE" : "up to date"}`);
  } else if (cmd === "show") {
    if (!arg) throw new Error("show needs a ranking slug");
    const r = await bySlug(arg);
    const rows = await db.select({ x: rankingResults, tag: players.tag, prefix: players.prefix })
      .from(rankingResults).innerJoin(players, eq(players.id, rankingResults.playerId))
      .where(eq(rankingResults.rankingId, r.id)).orderBy(asc(rankingResults.position));
    console.log(`\n${r.name} (${r.startDate} → ${r.endDate}, min ${r.minEvents} events, events with ${r.minEntrants}+ entrants)${r.stale ? "  [STALE]" : ""}`);
    console.log("Rank   Player                    Score   Rating ± RD     Events  Sets");
    for (const { x, tag, prefix } of rows) {
      if (!x.qualified && !values.all) continue;
      const rank = x.officialRank != null ? `#${x.officialRank}` : `~#${x.position}`;
      const name = (prefix ? `${prefix} | ${tag}` : tag).slice(0, 24);
      console.log(`${rank.padEnd(6)} ${name.padEnd(25)} ${x.score.toFixed(0).padStart(5)}   ${x.rating.toFixed(0)} ± ${x.rd.toFixed(0)}`.padEnd(58)
        + `${String(x.eventsPlayed).padStart(4)}    ${x.setsWon}-${x.setsLost}${x.qualified ? "" : "  (low attendance)"}`);
    }
  } else {
    throw new Error("Commands: create | edit <slug> | delete <slug> | compute [slug] | show <slug> [--all] | list");
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => closeDb());
