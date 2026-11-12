/**
 * Small display helpers shared by the public pages.
 */

/**
 * Builds the name shown for a player: "Prefix | Tag", or just the tag when there is no sponsor prefix.
 *
 * @param prefix - sponsor/team prefix, may be null or empty
 * @param tag - the player's gamer tag
 * @returns the display name
 */
export function playerLabel(prefix: string | null, tag: string): string {
  return prefix ? `${prefix} | ${tag}` : tag;
}

/**
 * Formats a calendar day for display, e.g. "2026-01-10" becomes "10 Jan 2026".
 * Works on the plain date (no time zone shift).
 *
 * @param iso - day as YYYY-MM-DD
 * @returns the formatted date
 */
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${iso}T12:00:00Z`));
}

/**
 * Formats a date range, e.g. "1 Jan 2026 – 30 Jun 2026".
 *
 * @param start - first day, YYYY-MM-DD
 * @param end - last day, YYYY-MM-DD
 * @returns the formatted range
 */
export function formatDateRange(start: string, end: string): string {
  return `${formatDate(start)} – ${formatDate(end)}`;
}

/**
 * Picks the singular or plural form of a word for a count, e.g. (1, "event") gives "1 event" and (3, "event") gives "3 events".
 *
 * @param n - the count
 * @param word - singular form of the word
 * @returns the count followed by the correctly pluralized word
 */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
