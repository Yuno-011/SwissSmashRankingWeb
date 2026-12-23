/**
 * Import page: find tournaments by date range (discovery) or open one by slug/URL, then start an import job.
 */

import { CandidateForm } from "@/components/admin/CandidateForm";
import { requireAdmin } from "@/lib/admin/auth";
import { findCandidates, inspectTournament, needsImport, type Candidate } from "@/lib/import/candidates";
import { toZurichDate } from "@/lib/import/normalize";

/** Query-string parameters of the page. */
interface PageProps {
  searchParams: Promise<Record<string, string | undefined>>;
}

/**
 * Returns a date a number of days before today (Swiss time).
 *
 * @param days - how many days back
 */
function daysAgo(days: number): string {
  return toZurichDate(new Date(Date.now() - days * 86_400_000));
}

/**
 * Renders the two ways of choosing what to import and, when a search was made, the matching tournaments.
 *
 * @param props - the query string
 */
export default async function ImportPage({ searchParams }: PageProps) {
  await requireAdmin();
  const q = await searchParams;

  // ---- form values (weekends are ticked by default on the first visit)
  const searched = q.run === "1";
  const from = q.from ?? daysAgo(90);
  const to = q.to ?? daysAgo(0);
  const weekends = searched ? q.weekends === "1" : true;
  const minEntrants = Number(q.min ?? 0) || 0;
  const includeSkipped = q.skipped === "1";
  const slug = (q.slug ?? "").trim();

  // ---- run the search or the slug lookup
  let error: string | null = null;
  let candidates: Candidate[] = [];
  let found = 0;
  let single: Candidate | null = null;
  try {
    if (slug) {
      single = await inspectTournament(slug);
      if (!single) error = "Tournament not found, or it has no Ultimate Singles event.";
    } else if (searched) {
      const r = await findCandidates({ from, to, weekendsOnly: weekends, minEntrants, includeSkipped });
      found = r.found;
      candidates = r.candidates;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const todo = candidates.filter(needsImport);
  const back = `/admin/import?${new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1])).toString()}`;

  return (
    <>
      <h1>Import</h1>

      <h2>Find tournaments</h2>
      <form method="get" className="row wrap">
        <input type="hidden" name="run" value="1" />
        <label className="field"><span>From</span><input type="date" name="from" defaultValue={from} required /></label>
        <label className="field"><span>To</span><input type="date" name="to" defaultValue={to} required /></label>
        <label className="field"><span>Min. entrants per event</span><input type="number" name="min" min={0} defaultValue={minEntrants} /></label>
        <label className="check"><input type="checkbox" name="weekends" value="1" defaultChecked={weekends} /> Weekends only</label>
        <label className="check"><input type="checkbox" name="skipped" value="1" defaultChecked={includeSkipped} /> Include skipped events</label>
        <button type="submit" className="btn">Search</button>
      </form>

      <h2>Or import one tournament by slug / URL</h2>
      <form method="get" className="row wrap">
        <label className="field grow"><span>Slug or start.gg link</span><input type="text" name="slug" defaultValue={slug} placeholder="polymanga-dojo" /></label>
        <button type="submit" className="btn">Look up</button>
      </form>

      {error && <p className="error">{error}</p>}

      {single && (
        <>
          <h2>{single.name}</h2>
          <CandidateForm candidates={[single]} back={back} allowSkip={false} />
        </>
      )}

      {searched && !slug && !error && (
        <>
          <h2>Results</h2>
          <p className="muted">
            {found} tournaments found, {candidates.length} with Ultimate Singles events, {todo.length} with something new to import.
          </p>
          {todo.length > 0 ? <CandidateForm candidates={todo} back={back} allowSkip /> : <p>Nothing new to import in this range.</p>}
        </>
      )}
    </>
  );
}
