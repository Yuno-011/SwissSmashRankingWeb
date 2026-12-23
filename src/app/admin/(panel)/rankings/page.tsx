/**
 * Rankings management: list with state, recompute, create, edit.
 */

import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { formatDateRange } from "@/lib/format";
import { listAdminRankings } from "@/lib/queries/admin";
import { recomputeStaleAction } from "../actions";

/**
 * Renders every ranking with its rules and whether it is up to date.
 */
export default async function AdminRankingsPage() {
  await requireAdmin();
  const list = await listAdminRankings();
  const stale = list.filter((r) => r.stale).length;
  return (
    <>
      <h1>Rankings</h1>
      <div className="row wrap">
        <Link className="btn" href="/admin/rankings/new">New ranking</Link>
        {stale > 0 && <form action={recomputeStaleAction}><button type="submit" className="btn secondary">Recompute {stale} out-of-date ranking{stale > 1 ? "s" : ""}</button></form>}
      </div>
      {list.length === 0 ? <p className="muted">No ranking yet.</p> : (
        <div className="table-wrap">
          <table className="ranking">
            <thead><tr><th>Name</th><th>Period</th><th className="num">Min events</th><th className="num">Min entrants</th><th>State</th><th /></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}{r.previousName && <div className="muted">from {r.previousName}</div>}</td>
                  <td>{formatDateRange(r.startDate, r.endDate)}</td>
                  <td className="num">{r.minEvents}</td>
                  <td className="num">{r.minEntrants}</td>
                  <td>{r.stale ? <span className="badge warn">out of date</span> : <span className="badge ok">up to date</span>}</td>
                  <td className="row">
                    {r.computedAt && <Link href={`/rankings/${r.slug}`}>View</Link>}
                    <Link href={`/admin/rankings/${r.id}`}>Edit</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
