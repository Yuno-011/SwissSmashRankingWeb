/**
 * Pure session-token functions for the admin gate (no framework imports, so they are easy to test).
 *
 * The admin proves they know ADMIN_SECRET once; the server then hands out a signed, expiring token stored in a cookie.
 * The token is `<expiry in ms>.<HMAC-SHA256 signature>`. Changing ADMIN_SECRET invalidates every existing session.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Name of the cookie holding the session token. */
export const SESSION_COOKIE = "admin_session";
/** How long a session lasts. */
export const SESSION_SECONDS = 7 * 24 * 3600;
/** Shortest ADMIN_SECRET accepted; shorter secrets disable the admin area. */
export const MIN_SECRET_LENGTH = 16;

/**
 * Reads the admin secret from the environment.
 *
 * @returns the secret, or null when it is missing or too short (which keeps the admin area closed)
 */
export function getAdminSecret(): string | null {
  const s = process.env.ADMIN_SECRET;
  return s && s.length >= MIN_SECRET_LENGTH ? s : null;
}

/**
 * Compares two strings without leaking, through timing, how many leading characters match.
 *
 * @param a - first string
 * @param b - second string
 * @returns true if they are identical
 */
export function secretsMatch(a: string, b: string): boolean {
  // Hashing first makes both buffers the same length, which timingSafeEqual requires.
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Computes the signature of a payload with a key derived from the admin secret.
 *
 * @param payload - the text to sign
 * @param secret - the admin secret
 * @returns the signature as hex
 */
function sign(payload: string, secret: string): string {
  const key = createHash("sha256").update(`swiss-smash-session:${secret}`).digest();
  return createHmac("sha256", key).update(payload).digest("hex");
}

/**
 * Creates a signed session token valid for SESSION_SECONDS.
 *
 * @param secret - the admin secret
 * @param nowMs - current time in ms (injectable for tests)
 * @returns the token to store in the cookie
 */
export function createSessionToken(secret: string, nowMs = Date.now()): string {
  const expires = String(nowMs + SESSION_SECONDS * 1000);
  return `${expires}.${sign(expires, secret)}`;
}

/**
 * Checks a session token: the signature must be valid for this secret and the token must not have expired.
 *
 * @param token - the cookie value (may be undefined or garbage)
 * @param secret - the admin secret
 * @param nowMs - current time in ms (injectable for tests)
 * @returns true if the token is genuine and still valid
 */
export function verifySessionToken(token: string | undefined, secret: string, nowMs = Date.now()): boolean {
  if (!token) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || !/^\d+$/.test(expires)) return false;
  if (!secretsMatch(signature, sign(expires, secret))) return false;
  return Number(expires) > nowMs;
}
