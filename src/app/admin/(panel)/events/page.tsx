/**
 * Imported events: fix a wrong date, delete an event (for example an amateur bracket), and restore skipped events.
 */

import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { requireAdmin } from "@/lib/admin/auth";
import { plural } from "@/lib/format";
import { listAdminEvents, listSkippedEvents } from "@/lib/queries/admin";
import { deleteEventAction, restoreSkippedAction, setEventDateAction } from "../actions";

/**
 * Renders the list of imported events and the list of skipped ones.
 */
export default async function EventsPage() {
  await requireAdmin();
  const [evs, skipped] = await Promise.all([listAdminEvents(), listSkippedEvents()]);
  return (
    <>
      <h1>Events</h1>
      <p className="meta">{plural(evs.length, "imported event")}. Deleting an event also removes players who only appeared there; rankings are then marked out of date.</p>
      {evs.length === 0 ? <p className="muted">Nothing imported yet.</p> : (
        <div className="table-wrap">
          <table className="ranking">
            <thead><tr><th>Date</th><th>Tournament</th><th>Event</th><th className="num">Entrants</th><th className="num">Sets</th><th /></tr></thead>
            <tbody>
              {evs.map((e) => (
                <tr key={e.startggId}>
                  <td>
                    <form action={setEventDateAction.bind(null, e.startggId)} className="row">
                      <input type="date" name="date" defaultValue={e.date} required />
                      <button type="submit" className="btn small secondary">Save</button>
                      {e.dateOverridden && <span className="muted" title="Set by hand, kept on re-import">pinned</span>}
                    </form>
                  </td>
                  <td>{e.tournamentName}</td>
                  <td>{e.name}</td>
                  <td className="num">{e.numEntrants ?? "?"}</td>
                  <td className="num">{e.sets}</td>
                  <td>
                    <form action={deleteEventAction.bind(null, e.startggId)}>
                      <ConfirmButton message={`Delete "${e.name}" (${e.tournamentName})?`} className="btn small danger">Delete</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Skipped events</h2>
      {skipped.length === 0 ? <p className="muted">None. Events you leave unticked during an import end up here.</p> : (
        <ul className="plain">
          {skipped.map((s) => (
            <li key={s.startggId} className="row">
              <span>{s.name ?? s.startggId} <span className="muted">· {s.tournamentSlug ?? "?"}</span></span>
              <form action={restoreSkippedAction.bind(null, s.startggId)}><button type="submit" className="btn small secondary">Propose again</button></form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
