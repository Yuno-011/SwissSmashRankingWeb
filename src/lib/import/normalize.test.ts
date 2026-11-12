import test from "node:test";
import assert from "node:assert/strict";
import { normalizeEvent, toZurichDate } from "./normalize";
import type { RawEntrant, RawSet } from "../startgg/types";

const maico: RawEntrant = { id: 25135945, name: "Bdia | Maico", participants: [{ id: 22968478, gamerTag: "Maico", prefix: "Bdia", user: { id: 1785563, slug: "user/b8f71f6e" }, player: { id: 2688224 } }] };
const naka: RawEntrant = { id: 25168357, name: "NakaJF", participants: [{ id: 22995287, gamerTag: "NakaJF", prefix: "", user: { id: 103438, slug: "user/e94284e4" }, player: { id: 180954 } }] };
const kili: RawEntrant = { id: 23104394, name: "kili", participants: [{ id: 21230457, gamerTag: "kili", prefix: "", user: null, player: { id: 5299983 } }] };

/**
 * Builds a set slot (entrant + score) for the fixtures.
 */
const slot = (i: number, entrant: RawEntrant, score: number | null) =>
  ({ slotIndex: i, entrant, standing: { placement: null, stats: { score: { value: score } } } });

const realSet: RawSet = {
  id: 109825220, round: 3, fullRoundText: "Winners Round 3", state: 3, winnerId: maico.id, displayScore: "Bdia | Maico 2 - NakaJF 0",
  completedAt: 1794062268, phaseGroup: { phase: { name: "Pools" } },
  slots: [slot(0, maico, 2), slot(1, naka, 0)],
  games: [
    { id: 1, orderNum: 1, winnerId: maico.id, selections: [
      { selectionType: "CHARACTER", selectionValue: 1285, entrant: { id: maico.id }, character: { id: 1285, name: "Falco" } },
      { selectionType: "CHARACTER", selectionValue: 1530, entrant: { id: naka.id }, character: { id: 1530, name: "Banjo-Kazooie" } }] },
    { id: 2, orderNum: 2, winnerId: maico.id, selections: [
      { selectionType: "CHARACTER", selectionValue: 1285, entrant: { id: maico.id }, character: { id: 1285, name: "Falco" } },
      { selectionType: "CHARACTER", selectionValue: 1530, entrant: { id: naka.id }, character: { id: 1530, name: "Banjo-Kazooie" } }] },
  ],
};
const dqSet: RawSet = {
  id: 109830970, round: 5, fullRoundText: "Winners Final", state: 3, winnerId: naka.id, displayScore: "DQ",
  completedAt: 1794079144, phaseGroup: { phase: { name: "Bracket" } },
  slots: [slot(0, kili, -1), slot(1, naka, null)], games: null,
};
const preview: RawSet = { id: "preview_1_0", round: 1, fullRoundText: "x", state: 1, winnerId: null, displayScore: null, completedAt: null, phaseGroup: null, slots: [], games: null };

const tournament = { id: 1, name: "T", slug: "tournament/t", startAt: 1794059400, endAt: null, timezone: "Europe/Zurich", isOnline: false, countryCode: "CH", city: "Luzern", events: [] };
const event = { id: 10, name: "1v1", slug: "e", startAt: 1794059400, state: null, isOnline: false, numEntrants: 3, type: 1, teamRosterSize: null, videogame: { id: 1386, name: "Ultimate" } };

/**
 * Completed sets are kept, preview sets dropped, DQs flagged, guests detected, characters extracted.
 */
test("normalizes completed sets, DQs and guests", () => {
  const n = normalizeEvent({ tournament, event, sets: [realSet, dqSet, preview], standings: [] });
  assert.equal(n.sets.length, 2);
  const real = n.sets.find((s) => s.startggId === 109825220)!;
  assert.deepEqual([real.scoreA, real.scoreB, real.isDq], [2, 0, false]);
  assert.equal(real.games[0].charA, 1285);
  assert.equal(real.games[0].charB, 1530);
  const dq = n.sets.find((s) => s.isDq)!;
  assert.deepEqual([dq.scoreA, dq.scoreB], [null, null]);
  assert.equal(n.stats.entrantsGuest, 1);
  assert.equal(n.stats.entrantsWithAccount, 2);
  assert.equal(n.entrants.find((e) => e.startggId === kili.id)!.userId, null);
  assert.equal(n.entrants.find((e) => e.startggId === maico.id)!.userSlug, "b8f71f6e");
  assert.equal(n.characters.length, 2);
});

/**
 * The event date is the Swiss-time day of the first completed non-DQ set.
 */
test("effective date = first non-DQ set day in Zurich time", () => {
  const n = normalizeEvent({ tournament, event, sets: [realSet, dqSet], standings: [] });
  assert.equal(n.event.effectiveDate, toZurichDate(new Date(1794062268 * 1000)));
});
