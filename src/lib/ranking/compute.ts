/**
 * Ranking computation: runs Glicko-2 over a list of events and produces final standings. Pure, no I/O.
 */

import { DEFAULT_GLICKO, inflateRd, updateGlicko, type Glicko } from "./glicko2";

/**
 * Algorithm settings stored with each ranking.
 */
export interface RankingConfig {
  algorithm: "glicko2";
  tau: number;        // volatility constraint (0.3 - 1.2; lower = steadier volatility)
  periodDays: number; // length of one "rating period" for uncertainty growth while inactive
  initial: Glicko;
}
/**
 * Default settings: Glicko-2, tau 0.5, one rating period = 7 days, new players at 1500/350/0.06.
 */
export const DEFAULT_CONFIG: RankingConfig = { algorithm: "glicko2", tau: 0.5, periodDays: 7, initial: DEFAULT_GLICKO };

/**
 * One side of a set. playerId is null for guests (entrants without an account).
 */
export interface SideRef { entrantId: number; playerId: number | null }
/**
 * A set as needed by the computation.
 */
export interface InputSet { a: SideRef; b: SideRef; winner: "a" | "b"; isDq: boolean }
/**
 * An event with its sets and date.
 */
export interface InputEvent { id: number; date: string; sets: InputSet[] } // date = YYYY-MM-DD
/**
 * A player's state inherited from the previous ranking, with the date of their last event.
 */
export interface CarryState extends Glicko { lastDate: string }

/**
 * Everything computeRanking needs.
 */
export interface ComputeInput {
  events: InputEvent[];                 // events inside the ranking range
  carry: Map<number, CarryState>;       // playerId -> state from the previous ranking
  minEvents: number;
  config: RankingConfig;
}
/**
 * A player's rating right after one event.
 */
export interface HistoryPoint { eventId: number; rating: number; rd: number; vol: number }
/**
 * Final standing of one player in a ranking.
 */
export interface PlayerResult {
  playerId: number;
  rating: number; rd: number; vol: number;
  score: number;                 // rating - 2 * rd (sort key)
  eventsPlayed: number; setsWon: number; setsLost: number;
  qualified: boolean;
  officialRank: number | null;   // among qualified players only
  position: number;              // rank in the full list, shown as ~#n when not qualified
  lastEventDate: string;
  history: HistoryPoint[];
}

/**
 * Number of days between two YYYY-MM-DD dates.
 *
 * @param d1 - earlier date
 * @param d2 - later date
 */
const daysBetween = (d1: string, d2: string) => (Date.parse(d2) - Date.parse(d1)) / 86_400_000;

/**
 * Mutable state of a player while the events are processed.
 */
interface PlayerState {
  g: Glicko; lastDate: string | null;
  events: number; won: number; lost: number; history: HistoryPoint[];
}

/**
 * Computes a ranking from scratch.
 *
 * Events are processed chronologically; each one is a Glicko-2 rating period. Before an event, every participant's
 * uncertainty grows with the time since their last event. Guests (no account) are fresh default players for
 * that event only and are never returned. DQ sets are ignored, so a DQ gives neither rating changes nor attendance.
 * Players are sorted by the conservative score (rating - 2 * RD).
 *
 * @param input - events, carried-over states, minimum events and settings
 * @returns one result per player who played at least one counted set, sorted best first
 */
export function computeRanking({ events, carry, minEvents, config }: ComputeInput): PlayerResult[] {
  const states = new Map<number, PlayerState>();
  const sorted = [...events].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id - y.id));

  /**
   * Gets (or lazily creates) a player's state, starting from the carried-over state or the defaults.
   */
  const stateOf = (playerId: number): PlayerState => {
    let s = states.get(playerId);
    if (!s) {
      const c = carry.get(playerId);
      s = {
        g: c ? { rating: c.rating, rd: c.rd, vol: c.vol } : { ...config.initial },
        lastDate: c?.lastDate ?? null, events: 0, won: 0, lost: 0, history: [],
      };
      states.set(playerId, s);
    }
    return s;
  };

  for (const ev of sorted) {
    // Participants = anyone with at least one non-DQ set. Entrants without an account are
    // fresh default players for this event only (key "g<entrantId>").
    /**
     * Identifies a participant inside one event: players by id, guests by their entrant id.
     */
    const key = (s: SideRef) => (s.playerId != null ? `p${s.playerId}` : `g${s.entrantId}`);
    const games = new Map<string, { playerId: number | null; list: { oppKey: string; score: number }[] }>();
    /**
     * Records the result of one set for one side.
     */
    const add = (me: SideRef, opp: SideRef, score: number) => {
      const k = key(me);
      let e = games.get(k);
      if (!e) games.set(k, (e = { playerId: me.playerId, list: [] }));
      e.list.push({ oppKey: key(opp), score });
    };
    for (const s of ev.sets) {
      if (s.isDq) continue;
      add(s.a, s.b, s.winner === "a" ? 1 : 0);
      add(s.b, s.a, s.winner === "b" ? 1 : 0);
    }

    // Snapshot of every participant's rating at the start of the event (after inactivity growth).
    const pre = new Map<string, Glicko>();
    for (const [k, e] of games) {
      if (e.playerId == null) { pre.set(k, { ...config.initial }); continue; }
      const st = stateOf(e.playerId);
      const idle = st.lastDate ? daysBetween(st.lastDate, ev.date) / config.periodDays : 0;
      pre.set(k, inflateRd(st.g, idle));
    }

    // Update players (not guests) against the snapshot.
    for (const [k, e] of games) {
      if (e.playerId == null) continue;
      const st = stateOf(e.playerId);
      const res = e.list.map((x) => ({ opponent: pre.get(x.oppKey)!, score: x.score }));
      const next = updateGlicko(pre.get(k)!, res, config.tau);
      st.g = next;
      st.lastDate = ev.date;
      st.events++;
      for (const r of res) r.score === 1 ? st.won++ : st.lost++;
      st.history.push({ eventId: ev.id, rating: next.rating, rd: next.rd, vol: next.vol });
    }
  }

  const rows: PlayerResult[] = [];
  for (const [playerId, st] of states) {
    if (st.events === 0) continue;
    rows.push({
      playerId, rating: st.g.rating, rd: st.g.rd, vol: st.g.vol,
      score: st.g.rating - 2 * st.g.rd,
      eventsPlayed: st.events, setsWon: st.won, setsLost: st.lost,
      qualified: st.events >= minEvents, officialRank: null, position: 0,
      lastEventDate: st.lastDate!, history: st.history,
    });
  }
  rows.sort((x, y) => y.score - x.score || y.rating - x.rating || x.playerId - y.playerId);
  let official = 0;
  rows.forEach((r, i) => {
    r.position = i + 1;
    if (r.qualified) r.officialRank = ++official;
  });
  return rows;
}
