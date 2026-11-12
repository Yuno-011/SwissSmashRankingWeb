/**
 * Ranking page: the standings of one season, with an option to show low-attendance players.
 * URL: /rankings/<slug>  (add ?all=1 to include low-attendance players, grayed out)
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RankingTable } from "@/components/RankingTable";
import { formatDate, formatDateRange, plural } from "@/lib/format";
import { getRanking, getRankingRows } from "@/lib/queries/rankings";

/** Always rendered on request for now (caching will be added at deployment time). */
export const dynamic = "force-dynamic";

/** Route data Next.js passes to the page (both are promises since Next 15). */
interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ all?: string }>;
}

/**
 * Sets the browser tab title to the ranking's name.
 *
 * @param props - route params
 * @returns the page metadata
 */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const ranking = await getRanking((await params).slug);
  return { title: ranking?.name ?? "Ranking not found" };
}

/**
 * Renders one ranking: title, rules, the table, and the low-attendance toggle.
 *
 * @param props - route params and query string
 * @returns the page content (404 if the ranking does not exist or was never computed)
 */
export default async function RankingPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const showAll = (await searchParams).all === "1";

  const ranking = await getRanking(slug);
  if (!ranking) notFound();
  const rows = await getRankingRows(ranking.id);

  const base = `/rankings/${ranking.slug}`;
  return (
    <>
      <h1>{ranking.name}</h1>
      <p className="meta">
        {formatDateRange(ranking.startDate, ranking.endDate)} · {plural(ranking.eventCount, "event")} counted · players need
        at least {plural(ranking.minEvents, "event")}{ranking.minEntrants > 0 ? `, events need at least ${ranking.minEntrants} entrants` : ""}
        {ranking.previous && (
          <> · ratings carried over from <Link href={`/rankings/${ranking.previous.slug}`}>{ranking.previous.name}</Link></>
        )}
      </p>

      <div className="toolbar">
        <span className="muted">Updated {formatDate(ranking.computedAt.toISOString().slice(0, 10))}</span>
        {ranking.lowAttendancePlayers > 0 && (
          <Link href={showAll ? base : `${base}?all=1`}>
            {showAll ? "Hide" : "Show"} players with low attendance ({ranking.lowAttendancePlayers})
          </Link>
        )}
      </div>

      <RankingTable rows={rows} showLowAttendance={showAll} />
    </>
  );
}
