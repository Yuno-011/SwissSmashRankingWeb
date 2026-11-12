// Raw shapes returned by the start.gg GraphQL API (only the fields we request).

/**
 * A person registered in an event. `user` is null when they have no start.gg account.
 */
export interface RawParticipant {
  id: number;
  gamerTag: string;
  prefix: string | null;
  user: { id: number; slug: string | null } | null;
  player: { id: number } | null;
}
/**
 * A bracket entry. In singles it holds exactly one participant.
 */
export interface RawEntrant {
  id: number;
  name: string;
  participants: RawParticipant[] | null;
}
/**
 * One side of a set: the entrant, their score and final placement.
 */
export interface RawSlot {
  slotIndex: number;
  entrant: RawEntrant | null;
  standing: { placement: number | null; stats: { score: { value: number | null } | null } | null } | null;
}
/**
 * A per-game selection (here: the character picked by one entrant).
 */
export interface RawSelection {
  selectionType: string | null;
  selectionValue: number | null;
  entrant: { id: number } | null;
  character: { id: number; name: string } | null;
}
/**
 * One game of a set, with its winner and character selections.
 */
export interface RawGame {
  id: number;
  orderNum: number;
  winnerId: number | null;
  selections: RawSelection[] | null;
}
/**
 * A match as returned by start.gg. `state === 3` means completed.
 */
export interface RawSet {
  id: number | string; // unplayed sets have string "preview_..." ids
  round: number | null;
  fullRoundText: string | null;
  state: number;
  winnerId: number | null;
  displayScore: string | null;
  completedAt: number | null; // unix seconds
  phaseGroup: { phase: { name: string | null } | null } | null;
  slots: RawSlot[] | null;
  games: RawGame[] | null;
}
/**
 * Final placement of an entrant in an event.
 */
export interface RawStanding {
  placement: number | null;
  entrant: RawEntrant | null;
}
/**
 * A bracket of a tournament. `type === 1` is singles, `type === 5` is teams.
 */
export interface RawEvent {
  id: number;
  name: string;
  slug: string;
  startAt: number | null;
  state: string | null;
  isOnline: boolean | null;
  numEntrants: number | null;
  type: number | null; // 1 = singles, 5 = teams
  teamRosterSize: { minPlayers: number | null; maxPlayers: number | null } | null;
  videogame: { id: number; name: string } | null;
}
/**
 * A tournament with all its events (all games, not only Ultimate).
 */
export interface RawTournament {
  id: number;
  name: string;
  slug: string; // "tournament/xyz"
  startAt: number | null;
  endAt: number | null;
  timezone: string | null;
  isOnline: boolean | null;
  countryCode: string | null;
  city: string | null;
  events: RawEvent[];
}

/**
 * A tournament as returned by the discovery search, with its Ultimate events.
 */
export interface RawDiscoverTournament {
  id: number; name: string; slug: string; startAt: number | null; endAt: number | null;
  isOnline: boolean | null; city: string | null; numAttendees: number | null;
  events: RawEvent[];
}
