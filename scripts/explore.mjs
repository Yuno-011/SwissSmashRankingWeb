// Exploration script for the start.gg API. Run from the project root:
//   node --env-file=.env scripts/explore.mjs polymanga-dojo lucy-24-monthly
// Requires Node 20+. Writes raw responses to scripts/out/ and prints a summary.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const TOKEN = process.env.STARTGG_TOKEN;
if (!TOKEN) {
  console.error("Missing STARTGG_TOKEN. Create a .env file (see .env.example).");
  process.exit(1);
}
const slugs = process.argv.slice(2);
if (!slugs.length) {
  console.error("Usage: node --env-file=.env scripts/explore.mjs <slug> [slug...]");
  process.exit(1);
}

const API = "https://api.start.gg/gql/alpha";
const ULTIMATE_ID = 1386;
const OUT = fileURLToPath(new URL("./out/", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends a GraphQL request to start.gg with retries (exploration version of src/lib/startgg/client.ts).
 */
async function gql(query, variables, tries = 5) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429 || res.status >= 500) {
      console.warn(`  HTTP ${res.status}, retrying in ${(i + 1) * 5}s...`);
      await sleep((i + 1) * 5000);
      continue;
    }
    const json = await res.json();
    await sleep(1100); // stay well under the rate limit (~80 req / 60s)
    if (json.errors) {
      const err = new Error(JSON.stringify(json.errors));
      err.gql = json.errors;
      throw err;
    }
    return json.data;
  }
  throw new Error("Too many retries");
}

/**
 * Writes a JSON file into scripts/out/.
 */
const save = (name, data) => writeFile(join(OUT, name), JSON.stringify(data, null, 2));

// ---------- Queries ----------
const TOURNAMENT_Q = `
query Tournament($slug: String!) {
  tournament(slug: $slug) {
    id name slug startAt endAt timezone isOnline countryCode city venueAddress numAttendees
    events {
      id name slug startAt state isOnline numEntrants type teamRosterSize { minPlayers maxPlayers }
      videogame { id name }
      phases { id name numSeeds bracketType groupCount }
    }
  }
}`;

const SET_FIELDS = (withCharacter) => `
  id identifier round fullRoundText state winnerId displayScore
  startedAt completedAt totalGames hasPlaceholder
  phaseGroup { id displayIdentifier phase { id name bracketType } }
  slots {
    slotIndex
    entrant {
      id name
      participants { id gamerTag prefix user { id slug name } player { id gamerTag } }
    }
    standing { placement stats { score { value label } } }
  }
  games {
    id orderNum winnerId
    selections { id selectionType selectionValue entrant { id } ${withCharacter ? "character { id name }" : ""} }
  }`;

const SETS_Q = (withCharacter) => `
query Sets($eventId: ID!, $page: Int!, $perPage: Int!) {
  event(id: $eventId) {
    sets(page: $page, perPage: $perPage, sortType: STANDARD) {
      pageInfo { total totalPages }
      nodes { ${SET_FIELDS(withCharacter)} }
    }
  }
}`;

const STANDINGS_Q = `
query Standings($eventId: ID!, $page: Int!, $perPage: Int!) {
  event(id: $eventId) {
    standings(query: { page: $page, perPage: $perPage }) {
      pageInfo { total totalPages }
      nodes {
        placement
        entrant { id name participants { id gamerTag user { id slug } player { id } } }
      }
    }
  }
}`;

const DISCOVER_Q = `
query Discover($page: Int!, $perPage: Int!, $after: Timestamp, $before: Timestamp) {
  tournaments(query: {
    page: $page, perPage: $perPage,
    filter: { countryCode: "CH", videogameIds: [${ULTIMATE_ID}], afterDate: $after, beforeDate: $before }
  }) {
    pageInfo { total totalPages }
    nodes {
      id name slug startAt endAt isOnline city numAttendees
      events(filter: { videogameId: [${ULTIMATE_ID}] }) { id name slug startAt numEntrants type teamRosterSize { minPlayers maxPlayers } }
    }
  }
}`;

// ---------- Fetch helpers ----------
/**
 * Downloads every set of an event, falling back to a query without `character` if the field is rejected.
 */
async function fetchAllSets(eventId) {
  let withCharacter = true;
  const perPage = 20; // small pages: start.gg caps query complexity
  const nodes = [];
  let page = 1, totalPages = 1;
  while (page <= totalPages) {
    let data;
    try {
      data = await gql(SETS_Q(withCharacter), { eventId, page, perPage });
    } catch (e) {
      if (withCharacter) {
        console.warn("  Query with `character` failed, retrying without it:", e.message.slice(0, 200));
        withCharacter = false;
        continue;
      }
      throw e;
    }
    const s = data.event.sets;
    totalPages = s.pageInfo.totalPages;
    nodes.push(...(s.nodes ?? []));
    process.stdout.write(`  sets page ${page}/${totalPages}\r`);
    page++;
  }
  process.stdout.write("\n");
  return { nodes, withCharacter };
}

/**
 * Downloads the standings of an event.
 */
async function fetchAllStandings(eventId) {
  const nodes = [];
  let page = 1, totalPages = 1;
  while (page <= totalPages) {
    const data = await gql(STANDINGS_Q, { eventId, page, perPage: 50 });
    const s = data.event.standings;
    totalPages = s.pageInfo.totalPages;
    nodes.push(...(s.nodes ?? []));
    page++;
  }
  return nodes;
}

// ---------- Analysis ----------
/**
 * Computes data-quality statistics (DQs, byes, character coverage, accounts) for an event.
 */
function analyze(sets, standings) {
  const entrants = new Map(); // entrantId -> { name, userIds, playerIds, participants }
  let dq = 0, noScore = 0, byeLike = 0, resets = 0, gamesTotal = 0, gamesWithChars = 0, setsWithGames = 0;
  const states = {};
  const rounds = new Set();
  for (const s of sets) {
    states[s.state] = (states[s.state] ?? 0) + 1;
    rounds.add(s.fullRoundText);
    if (/reset/i.test(s.fullRoundText ?? "")) resets++;
    if (/dq/i.test(s.displayScore ?? "")) dq++;
    if (!s.displayScore) noScore++;
    if ((s.slots ?? []).some((sl) => !sl.entrant)) byeLike++;
    if (s.games?.length) setsWithGames++;
    for (const g of s.games ?? []) {
      gamesTotal++;
      if ((g.selections ?? []).some((x) => x.selectionType === "CHARACTER" && x.selectionValue != null)) gamesWithChars++;
    }
    for (const sl of s.slots ?? []) {
      const e = sl.entrant;
      if (!e) continue;
      if (!entrants.has(e.id)) entrants.set(e.id, e);
    }
  }
  let withUser = 0, withoutUser = 0, noPlayerId = 0;
  for (const e of entrants.values()) {
    const p = e.participants?.[0];
    if (p?.user?.id) withUser++; else withoutUser++;
    if (!p?.player?.id) noPlayerId++;
  }
  return {
    totalSets: sets.length,
    setStates: states,
    dqSets: dq,
    setsWithoutDisplayScore: noScore,
    setsWithEmptySlot: byeLike,
    grandFinalResetSets: resets,
    distinctRoundLabels: [...rounds],
    setsWithGameData: setsWithGames,
    gamesTotal,
    gamesWithCharacterData: gamesWithChars,
    characterCoveragePct: gamesTotal ? +((100 * gamesWithChars) / gamesTotal).toFixed(1) : null,
    entrantsSeenInSets: entrants.size,
    entrantsWithUserId: withUser,
    entrantsWithoutUserId: withoutUser,
    entrantsWithoutPlayerId: noPlayerId,
    standingsCount: standings.length,
  };
}

// ---------- Main ----------
await mkdir(OUT, { recursive: true });

for (const slug of slugs) {
  console.log(`\n=== Tournament: ${slug} ===`);
  const t = (await gql(TOURNAMENT_Q, { slug: `tournament/${slug}` })).tournament;
  if (!t) { console.warn("  Not found (check slug)."); continue; }
  await save(`${slug}.tournament.json`, t);
  console.log(`  ${t.name} | online=${t.isOnline} | country=${t.countryCode} | ${t.events.length} events`);
  for (const e of t.events) {
    console.log(`   - [${e.id}] ${e.name} | game=${e.videogame?.name} (${e.videogame?.id}) | type=${e.type} | roster=${e.teamRosterSize ? e.teamRosterSize.maxPlayers + "p" : "none"} | entrants=${e.numEntrants} | ${new Date(e.startAt * 1000).toISOString()}`);
  }

  const candidates = t.events.filter((e) => e.videogame?.id === ULTIMATE_ID);
  console.log(`  Ultimate events: ${candidates.length}`);
  for (const e of candidates) {
    console.log(`\n  -> Fetching event ${e.id}: ${e.name}`);
    const { nodes: sets, withCharacter } = await fetchAllSets(e.id);
    const standings = await fetchAllStandings(e.id);
    await save(`${slug}.event-${e.id}.sets.json`, sets);
    await save(`${slug}.event-${e.id}.standings.json`, standings);
    const report = { event: { id: e.id, name: e.name }, characterFieldAvailable: withCharacter, ...analyze(sets, standings) };
    await save(`${slug}.event-${e.id}.report.json`, report);
    console.log(report);
  }
}

// Discover test: Swiss Ultimate tournaments over the last 90 days
console.log("\n=== Discover test (CH, Ultimate, last 90 days) ===");
const now = Math.floor(Date.now() / 1000);
const disc = await gql(DISCOVER_Q, { page: 1, perPage: 50, after: now - 90 * 86400, before: now });
await save("discover.json", disc);
for (const n of disc.tournaments.nodes) {
  console.log(` ${new Date(n.startAt * 1000).toISOString().slice(0, 10)} | ${n.name} | online=${n.isOnline} | ${n.city} | events: ${n.events.map((x) => x.name).join(", ")}`);
}
console.log("\nDone. Files are in scripts/out/");
