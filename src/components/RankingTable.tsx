/**
 * The ranking table shown on a ranking page.
 */

import { playerLabel } from "@/lib/format";
import type { RankingRow } from "@/lib/queries/rankings";

/** Props of the RankingTable component. */
interface RankingTableProps {
  /** All rows of the ranking, best first (qualified and low-attendance players). */
  rows: RankingRow[];
  /** When false, low-attendance players are hidden; when true they are shown grayed out with a "~#n" position. */
  showLowAttendance: boolean;
}

/**
 * Renders the ranking as a table. Qualified players show their official rank ("#3"); low-attendance players
 * (when shown) show the position they would hold without the attendance limit ("~#7") and are grayed out.
 * On narrow screens the secondary columns (rating details, set record) are hidden by CSS.
 *
 * @param props - see RankingTableProps
 * @returns the table, or a short message when there is nothing to show
 */
export function RankingTable({ rows, showLowAttendance }: RankingTableProps) {
  const visible = showLowAttendance ? rows : rows.filter((r) => r.qualified);
  if (visible.length === 0) return <p className="muted">No player reaches the minimum attendance yet.</p>;

  return (
    <div className="table-wrap">
      <table className="ranking">
        <thead>
          <tr>
            <th scope="col" className="num">Rank</th>
            <th scope="col">Player</th>
            <th scope="col" className="num">Score</th>
            <th scope="col" className="num secondary">Rating ± RD</th>
            <th scope="col" className="num">Events</th>
            <th scope="col" className="num secondary">Sets</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <tr key={r.playerId} className={r.qualified ? undefined : "low"}>
              <td className="num">{r.officialRank != null ? `#${r.officialRank}` : `~#${r.position}`}</td>
              <td>{playerLabel(r.prefix, r.tag)}</td>
              <td className="num strong">{Math.round(r.score)}</td>
              <td className="num secondary">{Math.round(r.rating)} <span className="muted">± {Math.round(r.rd)}</span></td>
              <td className="num">{r.eventsPlayed}</td>
              <td className="num secondary">{r.setsWon}–{r.setsLost}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
