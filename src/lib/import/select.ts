/**
 * Parses the answer to a "which ones?" question.
 * Accepted: empty (defaults), "a"/"all", "n"/"none", and lists with ranges like "1,3-5".
 *
 * @param input - what the user typed
 * @param count - number of selectable items
 * @param defaults - 0-based indexes returned for an empty answer
 * @returns sorted 0-based indexes, or null if the input is invalid
 */
export function parseSelection(input: string, count: number, defaults: number[]): number[] | null {
  const t = input.trim().toLowerCase();
  if (t === "") return defaults;
  if (t === "a" || t === "all") return Array.from({ length: count }, (_, i) => i);
  if (t === "n" || t === "none") return [];
  const out = new Set<number>();
  for (const tok of t.split(/[\s,]+/).filter(Boolean)) {
    const m = tok.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    const from = Number(m[1]), to = m[2] ? Number(m[2]) : from;
    if (from < 1 || to > count || from > to) return null;
    for (let n = from; n <= to; n++) out.add(n - 1);
  }
  return [...out].sort((a, b) => a - b);
}
