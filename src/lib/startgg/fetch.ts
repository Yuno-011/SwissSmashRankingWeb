/**
 * High-level start.gg queries: tournaments, sets, standings and tournament discovery.
 */

import { gql, type GqlOptions } from "./client";
import type { RawDiscoverTournament, RawEvent, RawSet, RawStanding, RawTournament } from "./types";

/**
 * start.gg videogame id of Super Smash Bros. Ultimate.
 */
export const ULTIMATE_ID = 1386;

/**
 * Extracts the tournament slug from user input.
 *
 * @param input - "slug", "tournament/slug" or a full start.gg URL
 * @returns the bare lowercase slug, e.g. "lucy-24-monthly"
 */
export function parseTournamentSlug(input: string): string {
  const m = input.match(/tournament\/([^/?#\s]+)/);
  return (m ? m[1] : input.trim().replace(/^\/+|\/+$/g, "")).toLowerCase();
}

/**
 * Tells whether an event is an Ultimate 1v1 bracket (not doubles/teams, not another game).
 *
 * @param e - an event of a tournament
 * @returns true for Ultimate singles events
 */
export function isUltimateSingles(e: RawEvent): boolean {
  return e.videogame?.id === ULTIMATE_ID && e.type === 1 && !e.teamRosterSize;
}

/**
 * Query: a tournament and all its events.
 */
const TOURNAMENT_Q = `
query Tournament($slug: String!) {
  tournament(slug: $slug) {
    id name slug startAt endAt timezone isOnline countryCode city
    events {
      id name slug startAt state isOnline numEntrants type
      teamRosterSize { minPlayers maxPlayers }
      videogame { id name }
    }
  }
}`;

// NB: real names (user.name) are deliberately not requested.
/**
 * Query: one page of the sets of an event, with slots, scores, games and characters.
 * Real names (user.name) are deliberately not requested.
 */
const SETS_Q = `
query Sets($eventId: ID!, $page: Int!, $perPage: Int!) {
  event(id: $eventId) {
    sets(page: $page, perPage: $perPage, sortType: STANDARD) {
      pageInfo { totalPages }
      nodes {
        id round fullRoundText state winnerId displayScore completedAt
        phaseGroup { phase { name } }
        slots {
          slotIndex
          entrant { id name participants { id gamerTag prefix user { id slug } player { id } } }
          standing { placement stats { score { value } } }
        }
        games { id orderNum winnerId selections { selectionType selectionValue entrant { id } character { id name } } }
      }
    }
  }
}`;

/**
 * Query: one page of the final standings of an event.
 */
const STANDINGS_Q = `
query Standings($eventId: ID!, $page: Int!, $perPage: Int!) {
  event(id: $eventId) {
    standings(query: { page: $page, perPage: $perPage }) {
      pageInfo { totalPages }
      nodes {
        placement
        entrant { id name participants { id gamerTag prefix user { id slug } player { id } } }
      }
    }
  }
}`;

/**
 * Fetches a tournament and its events.
 *
 * @param slugInput - slug, "tournament/slug" or URL
 * @param opts - request options
 * @returns the tournament, or null if it does not exist
 */
export async function fetchTournament(slugInput: string, opts?: GqlOptions): Promise<RawTournament | null> {
  const slug = parseTournamentSlug(slugInput);
  const data = await gql<{ tournament: RawTournament | null }>(TOURNAMENT_Q, { slug: `tournament/${slug}` }, opts);
  return data.tournament;
}

/** One page of results of a paginated query. */
export interface Page<T> {
  totalPages: number;
  nodes: T[];
}

/**
 * Fetches ONE page of the sets of an event.
 *
 * @param eventId - start.gg event id
 * @param page - page number, starting at 1
 * @param perPage - sets per page (smaller pages are needed for events with many games)
 * @param opts - request options
 * @returns the page's sets and the total number of pages
 */
export async function fetchSetsPage(eventId: number, page: number, perPage: number, opts?: GqlOptions): Promise<Page<RawSet>> {
  const d = await gql<{ event: { sets: { pageInfo: { totalPages: number }; nodes: RawSet[] | null } } }>(
    SETS_Q, { eventId, page, perPage }, opts);
  return { totalPages: d.event.sets.pageInfo.totalPages, nodes: d.event.sets.nodes ?? [] };
}

/**
 * Fetches ONE page of the final standings of an event.
 *
 * @param eventId - start.gg event id
 * @param page - page number, starting at 1
 * @param perPage - standings per page
 * @param opts - request options
 * @returns the page's standings and the total number of pages
 */
export async function fetchStandingsPage(eventId: number, page: number, perPage: number, opts?: GqlOptions): Promise<Page<RawStanding>> {
  const d = await gql<{ event: { standings: { pageInfo: { totalPages: number }; nodes: RawStanding[] | null } } }>(
    STANDINGS_Q, { eventId, page, perPage }, opts);
  return { totalPages: d.event.standings.pageInfo.totalPages, nodes: d.event.standings.nodes ?? [] };
}

/**
 * Tells whether an error is start.gg refusing a query because it would return too many objects.
 * The usual answer is to ask for smaller pages.
 *
 * @param e - any thrown value
 */
export function isComplexityError(e: unknown): boolean {
  return e instanceof Error && /complexity/i.test(e.message);
}

/** Sets per page used by fetchEventSets; shrinks when start.gg rejects a page as too complex. */
let setsPerPage = 20;

/**
 * Fetches every set of an event (all pages) in one go. Used by the command-line importer.
 * If start.gg rejects a page as too complex, the page size is halved and the fetch restarts.
 *
 * @param eventId - start.gg event id
 * @returns all sets, completed or not
 */
export async function fetchEventSets(eventId: number): Promise<RawSet[]> {
  for (;;) {
    const out: RawSet[] = [];
    let page = 1, totalPages = 1;
    try {
      while (page <= totalPages) {
        const d = await fetchSetsPage(eventId, page, setsPerPage);
        totalPages = d.totalPages;
        out.push(...d.nodes);
        page++;
      }
      return out;
    } catch (e) {
      if (!isComplexityError(e) || setsPerPage <= 1) throw e;
      setsPerPage = Math.max(1, Math.floor(setsPerPage / 2));
      console.warn(`   query too complex, retrying with ${setsPerPage} sets per page`);
    }
  }
}

/**
 * Fetches the final standings of an event (all pages).
 *
 * @param eventId - start.gg event id
 * @returns one entry per entrant with their placement
 */
export async function fetchEventStandings(eventId: number): Promise<RawStanding[]> {
  const out: RawStanding[] = [];
  let page = 1, totalPages = 1;
  while (page <= totalPages) {
    const d = await fetchStandingsPage(eventId, page, 50);
    totalPages = d.totalPages;
    out.push(...d.nodes);
    page++;
  }
  return out;
}

/**
 * Query: Swiss tournaments with Ultimate events in a date range.
 */
const DISCOVER_Q = `
query Discover($page: Int!, $perPage: Int!, $after: Timestamp, $before: Timestamp) {
  tournaments(query: {
    page: $page, perPage: $perPage,
    filter: { countryCode: "CH", videogameIds: [${ULTIMATE_ID}], afterDate: $after, beforeDate: $before }
  }) {
    pageInfo { totalPages }
    nodes {
      id name slug startAt endAt isOnline city numAttendees
      events(filter: { videogameId: [${ULTIMATE_ID}] }) {
        id name slug startAt state isOnline numEntrants type
        teamRosterSize { minPlayers maxPlayers }
        videogame { id name }
      }
    }
  }
}`;

/**
 * Lists Swiss Ultimate tournaments starting in a time window (all pages).
 *
 * @param afterSec - window start, unix seconds
 * @param beforeSec - window end, unix seconds
 * @returns matching tournaments with their Ultimate events
 */
export async function discoverTournaments(afterSec: number, beforeSec: number): Promise<RawDiscoverTournament[]> {
  const out: RawDiscoverTournament[] = [];
  let page = 1, totalPages = 1;
  while (page <= totalPages) {
    const d = await gql<{ tournaments: { pageInfo: { totalPages: number }; nodes: RawDiscoverTournament[] | null } }>(
      DISCOVER_Q, { page, perPage: 50, after: afterSec, before: beforeSec });
    totalPages = d.tournaments.pageInfo.totalPages;
    out.push(...(d.tournaments.nodes ?? []));
    page++;
  }
  return out;
}
