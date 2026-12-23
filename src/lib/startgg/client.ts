/**
 * Minimal start.gg GraphQL client: authentication, rate limiting and retries.
 */

/**
 * start.gg GraphQL endpoint. STARTGG_API_URL exists only so automated tests can point at a fake server.
 */
const API = process.env.STARTGG_API_URL ?? "https://api.start.gg/gql/alpha";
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
 * `retryable` is true for temporary problems (rate limit, server error, network): trying again later may work.
 */
export class StartggError extends Error {
  /**
   * @param message - what went wrong
   * @param retryable - whether the same request may succeed later
   */
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

/** Options of a request. */
export interface GqlOptions {
  /** Number of attempts before giving up on temporary failures (default 5). Use 1 inside short-lived requests. */
  maxAttempts?: number;
}

/**
 * Sends one GraphQL request to start.gg, respecting the rate limit.
 * Temporary failures (HTTP 429/5xx, network errors) are retried with growing delays, up to `maxAttempts`.
 *
 * @param query - GraphQL query text
 * @param variables - query variables
 * @param opts - request options
 * @returns the `data` part of the response, typed as T
 * @throws StartggError on GraphQL errors (not retryable) or when the attempts are exhausted (retryable)
 */
export async function gql<T>(query: string, variables: Record<string, unknown>, opts: GqlOptions = {}): Promise<T> {
  const token = process.env.STARTGG_TOKEN;
  if (!token) throw new StartggError("STARTGG_TOKEN is not set");
  const maxAttempts = opts.maxAttempts ?? 5;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const wait = lastCall + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();

    let res: Response;
    try {
      res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query, variables }),
      });
    } catch (e) {
      if (attempt + 1 >= maxAttempts) throw new StartggError(`Network error: ${e instanceof Error ? e.message : e}`, true);
      await sleep((attempt + 1) * 5000);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt + 1 >= maxAttempts) throw new StartggError(`start.gg answered HTTP ${res.status}`, true);
      await sleep((attempt + 1) * 5000);
      continue;
    }
    const json = (await res.json()) as { data?: T; errors?: unknown };
    if (json.errors || !json.data) throw new StartggError(JSON.stringify(json.errors ?? "empty response"));
    return json.data;
  }
  throw new StartggError("start.gg: too many retries", true);
}
