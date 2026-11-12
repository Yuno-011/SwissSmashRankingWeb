import test from "node:test";
import assert from "node:assert/strict";
import { parseSelection } from "./select";

/**
 * Covers defaults, all/none, lists, ranges and invalid input.
 */
test("parseSelection", () => {
  assert.deepEqual(parseSelection("", 3, [1]), [1]);
  assert.deepEqual(parseSelection("a", 3, [1]), [0, 1, 2]);
  assert.deepEqual(parseSelection("n", 3, [1]), []);
  assert.deepEqual(parseSelection("3, 1", 3, [1]), [0, 2]);
  assert.deepEqual(parseSelection("2 2", 3, [1]), [1]);
  assert.deepEqual(parseSelection("1,3-5,8", 10, []), [0, 2, 3, 4, 7]);
  assert.equal(parseSelection("4", 3, [1]), null);
  assert.equal(parseSelection("x", 3, [1]), null);
  assert.equal(parseSelection("0", 3, [1]), null);
  assert.equal(parseSelection("5-3", 9, [1]), null);
});
