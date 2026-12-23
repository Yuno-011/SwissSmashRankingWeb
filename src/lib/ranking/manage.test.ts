/**
 * Tests of the ranking form validation.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { parseRankingInput, RankingError } from "./manage";

const valid = { name: "Season 1", startDate: "2026-01-01", endDate: "2026-06-30", minEvents: "3", minEntrants: "8" };

test("valid input is cleaned and the slug is generated", () => {
  const r = parseRankingInput({ ...valid, previousRankingId: "" });
  assert.deepEqual(r, { name: "Season 1", slug: "season-1", startDate: "2026-01-01", endDate: "2026-06-30", minEvents: 3, minEntrants: 8, previousRankingId: null });
  assert.equal(parseRankingInput({ ...valid, slug: "custom", previousRankingId: "4" }).previousRankingId, 4);
});

test("invalid input is rejected with a readable message", () => {
  const bad = (patch: Record<string, string>) => assert.throws(() => parseRankingInput({ ...valid, ...patch }), RankingError);
  bad({ name: "  " });
  bad({ slug: "Not Valid!" });
  bad({ startDate: "2026-02-30" });          // not a real day
  bad({ endDate: "2025-12-31" });            // before the start
  bad({ minEvents: "0" });
  bad({ minEvents: "2.5" });
  bad({ minEntrants: "-1" });
  bad({ previousRankingId: "abc" });
});
