/**
 * Home page: the list of published rankings, most recent first.
 */

import Link from "next/link";
import { formatDateRange, plural } from "@/lib/format";
import { listRankings } from "@/lib/queries/rankings";

/** Always rendered on request for now (caching will be added at deployment time). */
export const dynamic = "force-dynamic";

/**
 * Lists every computed ranking with its date range and size.
 *
 * @returns the page content
 */
export default async function HomePage() {
  const rankings = await listRankings();
  return (
    <>
      <h1>Rankings</h1>
      <p className="meta">Pick a season to see the standings.</p>
      {rankings.length === 0 ? (
        <p className="muted">No ranking has been published yet.</p>
      ) : (
        <ul className="cards">
          {rankings.map((r) => (
            <li key={r.slug}>
              <Link href={`/rankings/${r.slug}`} className="card">
                <div className="name">{r.name}</div>
                <div className="muted">{formatDateRange(r.startDate, r.endDate)}</div>
                <div className="muted">{plural(r.eventCount, "event")} · {plural(r.rankedPlayers, "ranked player")}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
