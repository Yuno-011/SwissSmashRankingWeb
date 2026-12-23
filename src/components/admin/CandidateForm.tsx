/**
 * The import form: a list of tournaments with the events that will be imported.
 *
 * Rule shown to the admin: a tournament with exactly one Ultimate Singles event is imported automatically; a
 * tournament with several lets the admin tick the events to import (the biggest one is pre-ticked).
 */

import { defaultSelection, type Candidate } from "@/lib/import/candidates";
import { skipUnselectedAction, startImportAction } from "@/app/admin/(panel)/actions";

/** Props of CandidateForm. */
interface CandidateFormProps {
  /** Tournaments to propose. */
  candidates: Candidate[];
  /** Admin path to return to after "skip" (keeps the search the admin made). */
  back: string;
  /** Show the "skip unselected" button (only useful for search results, not for a single tournament). */
  allowSkip: boolean;
}

/**
 * Renders the tournaments as a form whose submit buttons start an import job or skip the unticked ones.
 * Everything the server needs travels in plain form fields (see startImportAction), so no client script is required.
 *
 * @param props - see CandidateFormProps
 */
export function CandidateForm({ candidates, back, allowSkip }: CandidateFormProps) {
  return (
    <form action={startImportAction} className="stack">
      <input type="hidden" name="back" value={back} />
      {candidates.map((c) => {
        const ticked = defaultSelection(c.pool);
        const newIds = c.pool.filter((e) => e.status === "new").map((e) => e.id);
        return (
          <fieldset key={c.slug} className="candidate">
            <input type="hidden" name="offered" value={c.slug} />
            <input type="hidden" name={`pool:${c.slug}`} value={c.pool.map((e) => e.id).join(",")} />
            <input type="hidden" name={`new:${c.slug}`} value={newIds.join(",")} />
            {c.pool.map((e) => <input key={e.id} type="hidden" name={`ename:${e.id}`} value={e.name} />)}
            <label className="strong">
              <input type="checkbox" name="pick" value={c.slug} defaultChecked />{" "}
              {c.name} <span className="muted">· {c.date}{c.city ? ` · ${c.city}` : ""}</span>
            </label>
            {c.pool.length === 1 ? (
              <div className="muted indent">
                <input type="hidden" name={`ev:${c.slug}`} value={c.pool[0].id} />
                {c.pool[0].name} ({c.pool[0].entrants ?? "?"} entrants){c.pool[0].status === "imported" ? " · already imported, will be replaced" : ""} — imported automatically
              </div>
            ) : (
              <div className="indent">
                <div className="muted">Several Ultimate Singles events — choose which to import:</div>
                {c.pool.map((e) => (
                  <label key={e.id} className="block">
                    <input type="checkbox" name={`ev:${c.slug}`} value={e.id} defaultChecked={ticked.has(e.id)} />{" "}
                    {e.name} <span className="muted">({e.entrants ?? "?"} entrants{e.status === "imported" ? ", already imported" : ""})</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        );
      })}
      <div className="row">
        <button type="submit" className="btn">Import selected</button>
        {allowSkip && <button type="submit" formAction={skipUnselectedAction} className="btn secondary">Skip unticked tournaments</button>}
      </div>
    </form>
  );
}
