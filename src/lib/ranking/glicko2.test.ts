import test from "node:test";
import assert from "node:assert/strict";
import { updateGlicko } from "./glicko2";
import { computeRanking, DEFAULT_CONFIG, type InputEvent } from "./compute";

/**
 * Reproduces the worked example of Glickman's paper (expected: 1464.06 / 151.52 / 0.05999).
 */
test("Glicko-2 matches Glickman's worked example", () => {
  const r = updateGlicko({ rating: 1500, rd: 200, vol: 0.06 }, [
    { opponent: { rating: 1400, rd: 30, vol: 0.06 }, score: 1 },
    { opponent: { rating: 1550, rd: 100, vol: 0.06 }, score: 0 },
    { opponent: { rating: 1700, rd: 300, vol: 0.06 }, score: 0 },
  ], 0.5);
  assert.ok(Math.abs(r.rating - 1464.06) < 0.05, `rating ${r.rating}`);
  assert.ok(Math.abs(r.rd - 151.52) < 0.05, `rd ${r.rd}`);
  assert.ok(Math.abs(r.vol - 0.05999) < 0.0001, `vol ${r.vol}`);
});

/**
 * Builds a side reference (player or guest) for the fixtures.
 */
const P = (playerId: number | null, entrantId: number) => ({ playerId, entrantId });

/**
 * Guests rate opponents but never appear; DQs count for nothing; the minimum-events rule is applied.
 */
test("ranking: guests rate opponents but never appear; DQs ignored; min events respected", () => {
  const events: InputEvent[] = [
    { id: 1, date: "2026-01-10", sets: [
      { a: P(1, 11), b: P(2, 12), winner: "a", isDq: false },
      { a: P(1, 11), b: P(null, 13), winner: "a", isDq: false },   // guest
      { a: P(3, 14), b: P(1, 11), winner: "a", isDq: true },       // DQ: must not count
    ] },
    { id: 2, date: "2026-01-17", sets: [
      { a: P(1, 21), b: P(2, 22), winner: "a", isDq: false },
    ] },
  ];
  const res = computeRanking({ events, carry: new Map(), minEvents: 2, config: DEFAULT_CONFIG });
  assert.deepEqual(res.map((r) => r.playerId), [1, 2]);        // player 3 only had a DQ, guest excluded
  const p1 = res[0], p2 = res[1];
  assert.equal(p1.eventsPlayed, 2);
  assert.equal(p1.setsWon, 3);
  assert.ok(p1.rating > 1500 && p2.rating < 1500);
  assert.equal(p1.officialRank, 1);
  assert.equal(p1.history.length, 2);
  const strict = computeRanking({ events, carry: new Map(), minEvents: 3, config: DEFAULT_CONFIG });
  assert.ok(strict.every((r) => !r.qualified && r.officialRank === null));
  assert.deepEqual(strict.map((r) => r.position), [1, 2]);
});

/**
 * A player inactive for longer comes back with a larger uncertainty.
 */
test("carry-over: inactive players regain uncertainty", () => {
  const events: InputEvent[] = [{ id: 1, date: "2026-06-01", sets: [{ a: P(1, 1), b: P(2, 2), winner: "a", isDq: false }] }];
  const carry = new Map([
    [1, { rating: 1700, rd: 60, vol: 0.06, lastDate: "2025-06-01" }],
    [2, { rating: 1700, rd: 60, vol: 0.06, lastDate: "2026-05-25" }],
  ]);
  const res = computeRanking({ events, carry, minEvents: 1, config: DEFAULT_CONFIG });
  const [a, b] = [res.find((r) => r.playerId === 1)!, res.find((r) => r.playerId === 2)!];
  assert.ok(a.rd > b.rd, "longer-inactive player should be less certain");
});
