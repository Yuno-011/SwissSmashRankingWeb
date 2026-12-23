"use client";

/**
 * Live view of an import job. While the job is running, this component calls the server again and again, one small
 * step per call, and shows the progress. Closing the page only pauses the job: reopening it continues where it stopped.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { advanceImportAction, cancelImportAction } from "@/app/admin/(panel)/actions";
import type { JobView } from "@/lib/import/jobTypes";

/** Minimum delay between two start.gg requests, so the rate limit is respected across steps. */
const REQUEST_SPACING_MS = 1200;

/**
 * Waits for some time.
 *
 * @param ms - duration in milliseconds
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Drives a job to completion and displays its progress and log.
 *
 * @param props.initial - the job as loaded by the server when the page was opened
 */
export function JobRunner({ initial }: { initial: JobView }) {
  const [view, setView] = useState<JobView>(initial);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    if (initial.status !== "running") return;
    let cancelled = false;
    /** Calls the server until the job is no longer running (or the page is left). */
    async function loop() {
      while (!cancelled) {
        const startedAt = Date.now();
        const r = await advanceImportAction(initial.id);
        if (cancelled) return;
        if (r.view) setView(r.view);
        if (r.status === "done" || r.status === "cancelled" || r.status === "missing") return;
        if (r.status === "waiting" || r.status === "busy") await sleep(r.retryAfterMs ?? 5000);
        else if (r.madeRequest) await sleep(Math.max(0, REQUEST_SPACING_MS - (Date.now() - startedAt)));
      }
    }
    loop();
    return () => { cancelled = true; };
  }, [initial.id, initial.status]);

  const percent = view.total ? Math.round((view.processed / view.total) * 100) : 100;
  return (
    <div className="stack">
      <div>
        <div className="progress"><div style={{ width: `${percent}%` }} /></div>
        <p className="meta">{view.processed}/{view.total} events · {view.imported} imported · {view.failed} failed — {view.label}</p>
      </div>

      {view.status === "running" && !stopped && (
        <button className="btn secondary" onClick={async () => { setStopped(true); await cancelImportAction(view.id); }}>Cancel import</button>
      )}
      {view.status === "done" && (
        <p><Link className="btn" href="/admin/rankings">Go to rankings and recompute</Link></p>
      )}

      <ul className="log">
        {view.log.map((l, i) => <li key={i} className={l.level}><span className="muted">{l.at.slice(11, 19)}</span> {l.text}</li>)}
      </ul>
    </div>
  );
}
