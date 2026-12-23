/**
 * Tests of the admin session tokens.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createSessionToken, secretsMatch, SESSION_SECONDS, verifySessionToken } from "./session";

const SECRET = "a-long-enough-test-secret";

test("a fresh token is accepted, a tampered or foreign one is not", () => {
  const now = 1_000_000;
  const token = createSessionToken(SECRET, now);
  assert.equal(verifySessionToken(token, SECRET, now + 1000), true);
  assert.equal(verifySessionToken(token, "another-secret-entirely", now + 1000), false);   // other secret
  const [exp, sig] = token.split(".");
  assert.equal(verifySessionToken(`${Number(exp) + 999999}.${sig}`, SECRET, now), false);   // extended expiry
  assert.equal(verifySessionToken(`${exp}.${"0".repeat(sig.length)}`, SECRET, now), false); // forged signature
  assert.equal(verifySessionToken(undefined, SECRET, now), false);
  assert.equal(verifySessionToken("garbage", SECRET, now), false);
});

test("a token expires after the session length", () => {
  const now = 5_000_000;
  const token = createSessionToken(SECRET, now);
  assert.equal(verifySessionToken(token, SECRET, now + SESSION_SECONDS * 1000 - 1), true);
  assert.equal(verifySessionToken(token, SECRET, now + SESSION_SECONDS * 1000 + 1), false);
});

test("secretsMatch compares exactly", () => {
  assert.equal(secretsMatch("abc", "abc"), true);
  assert.equal(secretsMatch("abc", "abd"), false);
  assert.equal(secretsMatch("abc", "abcd"), false);
});
