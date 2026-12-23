"use client";

/**
 * Form to create or edit a ranking (name, dates and the two minimum rules).
 */

import { useActionState } from "react";
import type { FormState } from "@/app/admin/(panel)/actions";

/** Initial values of the form fields. */
export interface RankingFormValues {
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  minEvents: number;
  minEntrants: number;
  previousRankingId: number | null;
}

/** Props of RankingForm. */
interface RankingFormProps {
  /** Server action receiving the previous state and the form data. */
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  /** Values the fields start with. */
  defaults: RankingFormValues;
  /** Rankings that can be chosen as "previous ranking". */
  previousOptions: { id: number; name: string; startDate: string; endDate: string }[];
  /** Label of the submit button. */
  submitLabel: string;
}

/**
 * Renders the ranking fields and any validation error returned by the action.
 *
 * @param props - see RankingFormProps
 */
export function RankingForm({ action, defaults, previousOptions, submitLabel }: RankingFormProps) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="stack">
      <label className="field"><span>Name</span><input name="name" defaultValue={defaults.name} required maxLength={80} /></label>
      <label className="field">
        <span>Web address (slug) — leave empty to generate it from the name</span>
        <input name="slug" defaultValue={defaults.slug} placeholder="season-1" />
      </label>
      <div className="row wrap">
        <label className="field"><span>First day</span><input type="date" name="startDate" defaultValue={defaults.startDate} required /></label>
        <label className="field"><span>Last day</span><input type="date" name="endDate" defaultValue={defaults.endDate} required /></label>
      </div>
      <div className="row wrap">
        <label className="field"><span>Minimum events per player</span><input type="number" name="minEvents" min={1} defaultValue={defaults.minEvents} required /></label>
        <label className="field"><span>Minimum entrants per event (0 = no limit)</span><input type="number" name="minEntrants" min={0} defaultValue={defaults.minEntrants} required /></label>
      </div>
      <label className="field">
        <span>Carry ratings over from</span>
        <select name="previousRankingId" defaultValue={defaults.previousRankingId ?? ""}>
          <option value="">Nothing (everyone starts at the default rating)</option>
          {previousOptions.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.startDate} – {o.endDate})</option>)}
        </select>
      </label>
      {state?.error && <p className="error">{state.error}</p>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Saving and computing..." : submitLabel}</button>
    </form>
  );
}
