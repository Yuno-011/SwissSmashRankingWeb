/**
 * Admin dashboard: totals, a reminder when rankings are out of date, and the latest import activity.
 */

import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { plural } from "@/lib/format";
import { getDashboard } from "@/lib/queries/admin";
import { recomputeStaleAction } from "./actions";

/**
 * Renders the dashboard.
 */
export default async function DashboardPage() {
  await requireAdmin();
  const d = await getDashboard();
  return (
    <>
      <h1>Dashboard</h1>
      <p className="meta">
        {plural(d.counts.tournaments, "tournament")} · {plural(d.counts.events, "event")} · {plural(d.counts.players, "player")} · {plural(d.counts.sets, "set")}
      </p>

      {d.staleRankings > 0 && (
        <div className="notice">
          <strong>{plural(d.staleRankings, "ranking")} out of date.</strong> New data was imported since they were computed.
          <form action={recomputeStaleAction}><button type="submit" className="btn">Recompute now</button></form>
        </div>
      )}

      <p><Link className="btn" href="/admin/import">Import tournaments</Link></p>

      <h2>Recent activity</h2>
      {d.recentLogs.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="plain">
          {d.recentLogs.map((l, i) => (
            <li key={i}><span className="muted">{l.at.toISOString().slice(0, 16).replace("T", " ")}</span> · {l.slug ?? "?"} · {l.text}</li>
          ))}
        </ul>
      )}
    </>
  );
}
