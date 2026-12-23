/**
 * URL slug helpers.
 */

/**
 * Turns a name into a URL-friendly slug, e.g. "Season 1 (2026)" becomes "season-1-2026".
 *
 * @param name - any text
 * @returns lowercase letters, digits and single dashes
 */
export function slugify(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
