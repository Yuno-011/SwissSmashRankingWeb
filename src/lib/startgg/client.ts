/**
 * Minimal start.gg GraphQL client: authentication, rate limiting and retries.
 */

/**
 * start.gg GraphQL endpoint.
 */
const API = "https://api.start.gg/gql/alpha";
/**
 * Minimum delay between two requests. start.gg allows about 80 requests per 60 seconds.
 */
const MIN_INTERVAL_MS = 1100; // start.gg allows ~80 requests / 60 s
/**
 * Timestamp (ms) of the last request, used to space requests out.
 */
let lastCall = 0;

/**
 * Waits for `ms` milliseconds.
 *
 * @param ms - duration in milliseconds
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Error raised when start.gg refuses a request (GraphQL errors, empty response, too many retries).
 */
export class StartggError extends Error {}

/**
 * Sends one GraphQL request to start.gg, respecting the rate limit.
 * Retries (with growing delays) on HTTP 429 and 5xx answers.
 *
 * @param query - GraphQL query text
 * @param variables - query variables
 * @returns the `data` part of the response, typed as T
 * @throws StartggError on GraphQL errors or when all retries fail
 */
export async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = process.env.STARTGG_TOKEN;
  if (!token) throw new StartggError("STARTGG_TOKEN is not set");

  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = lastCall + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();

    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429 || res.status >= 500) {
      await sleep((attempt + 1) * 5000);
      continue;
    }
    const json = (await res.json()) as { data?: T; errors?: unknown };
    if (json.errors || !json.data) throw new StartggError(JSON.stringify(json.errors ?? "empty response"));
    return json.data;
  }
  throw new StartggError("start.gg: too many retries");
}
