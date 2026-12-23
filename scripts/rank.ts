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
import { createRanking, deleteRanking, parseRankingInput, RankingError, updateRanking } from "@/lib/ranking/manage";
import { recomputeAllStale, recomputeRanking } from "@/lib/ranking/recompute";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string" }, slug: { type: "string" }, start: { type: "string" }, end: { type: "string" },
    "min-events": { type: "string" }, "min-entrants": { type: "string" }, previous: { type: "string" },
    all: { type: "boolean", default: false },
  },
});
const [cmd, arg] = positionals;

/**
 * Loads a ranking by slug.
 *
 * @param slug - the ranking's slug
 * @returns the ranking row
 * @throws if there is none
 */
async function bySlug(slug: string) {
  const [r] = await getDb().select().from(rankings).where(eq(rankings.slug, slug));
  if (!r) throw new Error(`No ranking with slug "${slug}"`);
  return r;
}

/**
 * Turns the --previous option into the text value expected by the form parser.
 *
 * @param slug - slug of the previous ranking, "none" or undefined
 * @param fallback - value used when the option is absent
 * @returns the previous ranking's id as text ("" for none)
 */
async function previousId(slug: string | undefined, fallback: string): Promise<string> {
  if (slug === undefined) return fallback;
  return slug === "none" ? "" : String((await bySlug(slug)).id);
}

/**
 * Runs the sub-command given on the command line: create, edit, delete, compute, list or show.
 */
async function main() {
  const db = getDb();
  if (cmd === "create") {
    const id = await createRanking(parseRankingInput({
      name: values.name, slug: values.slug, startDate: values.start, endDate: values.end,
      minEvents: values["min-events"] ?? "3", minEntrants: values["min-entrants"] ?? "0",
      previousRankingId: await previousId(values.previous, ""),
    }));
    console.log("Created. Computing...", await recomputeRanking(id));
  } else if (cmd === "edit") {
    if (!arg) throw new Error("edit needs a ranking slug");
    const r = await bySlug(arg);
    await updateRanking(r.id, parseRankingInput({
      name: values.name ?? r.name, slug: values.slug ?? r.slug, startDate: values.start ?? r.startDate, endDate: values.end ?? r.endDate,
      minEvents: values["min-events"] ?? String(r.minEvents), minEntrants: values["min-entrants"] ?? String(r.minEntrants),
      previousRankingId: await previousId(values.previous, r.previousRankingId ? String(r.previousRankingId) : ""),
    }));
    console.log("Updated. Recomputed ranking ids (including rankings that build on it):", await recomputeAllStale());
  } else if (cmd === "delete") {
    if (!arg) throw new Error("delete needs a ranking slug");
    const dependents = await deleteRanking((await bySlug(arg)).id);
    console.log("Deleted.");
    if (dependents.length) {
      console.log(`WARNING: ${dependents.join(", ")} had it as previous ranking and now start from default ratings.`);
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

main().catch((e) => { console.error(e instanceof RankingError ? e.message : e); process.exitCode = 1; }).finally(() => closeDb());
