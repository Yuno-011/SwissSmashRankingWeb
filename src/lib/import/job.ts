/**
 * Step-by-step import jobs.
 *
 * Importing a tournament means dozens of rate-limited start.gg requests, far more than one short serverless request
 * may last. A job therefore stores its progress in the database and `advanceImportJob` performs ONE small step per
 * call (about one start.gg request). The browser simply calls it again and again, and a job can be resumed later
 * because nothing lives in memory.
 *
 * Steps for each tournament: fetch the tournament -> for each chosen event: download the sets page by page, the
 * standings page by page, then normalize and save the event.
 */

import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ignoredEvents, importJobs, importStaging } from "@/db/schema";
import { StartggError } from "../startgg/client";
import { fetchSetsPage, fetchStandingsPage, fetchTournament, isComplexityError, isUltimateSingles } from "../startgg/fetch";
import type { RawSet, RawStanding } from "../startgg/types";
import type { JobState, JobStatus, JobTask, JobView, LogLevel, StepResult } from "./jobTypes";
import { normalizeEvent } from "./normalize";
import { saveEvent } from "./save";

/** A step must not wait inside start.gg's client: on a temporary failure it gives up at once and we retry later. */
const STEP_REQUEST = { maxAttempts: 1 };
/** How long a call may hold a job before another one is allowed to take over (covers crashed requests). */
const LOCK_SECONDS = 90;
/** After this many consecutive temporary failures the current event is abandoned. */
const MAX_RETRIES = 8;
/** Standings per page (they are light objects, so this is safe). */
const STANDINGS_PER_PAGE = 50;
/** Maximum number of log lines kept per job. */
const MAX_LOG_LINES = 300;

/**
 * Appends a line to the job's log (oldest lines are dropped beyond MAX_LOG_LINES).
 *
 * @param state - the job state, modified in place
 * @param level - severity
 * @param text - message
 */
function log(state: JobState, level: LogLevel, text: string): void {
  state.log.push({ at: new Date().toISOString(), level, text });
  if (state.log.length > MAX_LOG_LINES) state.log.splice(0, state.log.length - MAX_LOG_LINES);
}

/**
 * Describes what the job is doing, for the progress display.
 *
 * @param state - the job state
 * @param status - the job status
 * @returns a short sentence
 */
function describe(state: JobState, status: JobStatus): string {
  if (status === "done") return "Finished";
  if (status === "cancelled") return "Cancelled";
  const task = state.tasks[state.taskIndex];
  if (!task) return "Finishing";
  if (state.phase === "tournament") return `${task.slug}: reading the tournament`;
  const ev = state.tournament?.events.find((e) => e.id === task.eventIds[state.eventIndex]);
  const name = `${state.tournament?.name ?? task.slug} · ${ev?.name ?? "event"}`;
  if (state.phase === "sets") return `${name}: downloading sets (page ${state.page}/${Math.max(state.totalPages, state.page)})`;
  if (state.phase === "standings") return `${name}: downloading standings (page ${state.page}/${Math.max(state.totalPages, state.page)})`;
  return `${name}: saving`;
}

/**
 * Converts a stored job into what the browser displays.
 *
 * @param id - job id
 * @param status - job status
 * @param state - job state
 * @returns the display model
 */
function toView(id: string, status: JobStatus, state: JobState): JobView {
  return {
    id, status, label: describe(state, status), total: state.total, processed: state.processed,
    imported: state.imported, failed: state.failed, log: state.log,
  };
}

/**
 * Moves on to the next event of the current tournament, or to the next tournament when there is none left.
 * Counts the event that was just finished (successfully or not).
 *
 * @param state - the job state, modified in place
 */
function nextEvent(state: JobState): void {
  state.processed++;
  state.retries = 0;
  state.page = 1;
  state.totalPages = 1;
  state.eventIndex++;
  const task = state.tasks[state.taskIndex];
  if (task && state.eventIndex < task.eventIds.length) {
    state.phase = "sets";
  } else {
    state.taskIndex++;
    state.eventIndex = 0;
    state.phase = "tournament";
    state.tournament = null;
  }
}

/**
 * Gives up on the current tournament (e.g. it does not exist): all its remaining events count as failed.
 *
 * @param state - the job state, modified in place
 */
function abandonTask(state: JobState): void {
  const task = state.tasks[state.taskIndex];
  const remaining = task ? task.eventIds.length - state.eventIndex : 0;
  state.processed += remaining;
  state.failed += remaining;
  state.retries = 0;
  state.taskIndex++;
  state.eventIndex = 0;
  state.phase = "tournament";
  state.tournament = null;
}

/**
 * Creates a new import job.
 *
 * @param tasks - tournaments to import with the events to take from each
 * @returns the id of the new job (open /admin/import/jobs/<id> to run it)
 */
export async function createImportJob(tasks: JobTask[]): Promise<string> {
  const db = getDb();
  const id = randomUUID();
  const state: JobState = {
    tasks, taskIndex: 0, eventIndex: 0, phase: "tournament", tournament: null, page: 1, totalPages: 1,
    setsPerPage: 20, retries: 0, total: tasks.reduce((n, t) => n + t.eventIds.length, 0),
    processed: 0, imported: 0, failed: 0, log: [],
  };
  log(state, "info", `Job created: ${tasks.length} tournament(s), ${state.total} event(s)`);
  // Housekeeping: old jobs (and their staged pages) are not needed any more.
  await db.delete(importJobs).where(lt(importJobs.createdAt, sql`now() - interval '7 days'`));
  await db.insert(importJobs).values({ id, status: tasks.length ? "running" : "done", state });
  return id;
}

/**
 * Loads a job for display.
 *
 * @param id - job id
 * @returns the display model, or null if there is no such job
 */
export async function getImportJob(id: string): Promise<JobView | null> {
  const [row] = await getDb().select().from(importJobs).where(eq(importJobs.id, id));
  return row ? toView(row.id, row.status as JobStatus, row.state) : null;
}

/**
 * Cancels a running job (steps already saved stay saved) and drops its staged pages.
 *
 * @param id - job id
 */
export async function cancelImportJob(id: string): Promise<void> {
  const db = getDb();
  await db.update(importJobs).set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(importJobs.id, id), eq(importJobs.status, "running")));
  await db.delete(importStaging).where(eq(importStaging.jobId, id));
}

/**
 * Stores one downloaded page.
 *
 * @param jobId - job id
 * @param eventId - start.gg event id
 * @param kind - "sets" or "standings"
 * @param page - page number
 * @param payload - the page's items
 */
async function stagePage(jobId: string, eventId: number, kind: "sets" | "standings", page: number, payload: unknown): Promise<void> {
  await getDb().insert(importStaging).values({ jobId, eventId, kind, page, payload });
}

/**
 * Deletes the staged pages of an event (all kinds, or only one).
 *
 * @param jobId - job id
 * @param eventId - start.gg event id
 * @param kind - restrict to "sets" or "standings"; omit for both
 */
async function clearStaging(jobId: string, eventId: number, kind?: "sets" | "standings"): Promise<void> {
  const conditions = [eq(importStaging.jobId, jobId), eq(importStaging.eventId, eventId)];
  if (kind) conditions.push(eq(importStaging.kind, kind));
  await getDb().delete(importStaging).where(and(...conditions));
}

/**
 * Reads back all staged pages of one kind for an event, in page order.
 *
 * @param jobId - job id
 * @param eventId - start.gg event id
 * @param kind - "sets" or "standings"
 * @returns all items of all pages, concatenated
 */
async function readStaged<T>(jobId: string, eventId: number, kind: "sets" | "standings"): Promise<T[]> {
  const rows = await getDb().select({ payload: importStaging.payload }).from(importStaging)
    .where(and(eq(importStaging.jobId, jobId), eq(importStaging.eventId, eventId), eq(importStaging.kind, kind)))
    .orderBy(importStaging.page);
  return rows.flatMap((r) => r.payload as T[]);
}

/**
 * Performs the next unit of work of a job, updating `state` in place.
 * Temporary start.gg failures are thrown as retryable StartggError and leave the state unchanged.
 *
 * @param jobId - job id
 * @param state - the job state, modified in place
 * @returns true if a start.gg request was made
 */
async function runStep(jobId: string, state: JobState): Promise<boolean> {
  const task = state.tasks[state.taskIndex];

  // --- read the tournament and check the requested events
  if (state.phase === "tournament") {
    const t = await fetchTournament(task.slug, STEP_REQUEST);
    if (!t) {
      log(state, "error", `Tournament "${task.slug}" not found`);
      abandonTask(state);
      return true;
    }
    const valid = task.eventIds.filter((id) => t.events.some((e) => e.id === id && isUltimateSingles(e)));
    const dropped = task.eventIds.length - valid.length;
    if (dropped) {
      log(state, "warn", `${dropped} requested event(s) of ${t.name} are not Ultimate singles events and were skipped`);
      state.processed += dropped;
      state.failed += dropped;
    }
    task.eventIds = valid;
    state.tournament = t;
    state.eventIndex = 0;
    state.page = 1;
    state.totalPages = 1;
    state.retries = 0;
    if (valid.length) state.phase = "sets";
    else { state.taskIndex++; state.tournament = null; }
    return true;
  }

  const eventId = task.eventIds[state.eventIndex];

  // --- download sets, one page per step
  if (state.phase === "sets") {
    try {
      const p = await fetchSetsPage(eventId, state.page, state.setsPerPage, STEP_REQUEST);
      await stagePage(jobId, eventId, "sets", state.page, p.nodes);
      state.totalPages = p.totalPages;
      state.retries = 0;
      if (state.page >= p.totalPages) { state.phase = "standings"; state.page = 1; state.totalPages = 1; }
      else state.page++;
      return true;
    } catch (e) {
      if (!isComplexityError(e) || state.setsPerPage <= 1) throw e;
      // start.gg refuses pages with too many objects: restart this event's sets with smaller pages.
      state.setsPerPage = Math.max(1, Math.floor(state.setsPerPage / 2));
      state.page = 1;
      await clearStaging(jobId, eventId, "sets");
      log(state, "warn", `Page too large for start.gg, using ${state.setsPerPage} sets per page`);
      return true;
    }
  }

  // --- download standings, one page per step
  if (state.phase === "standings") {
    const p = await fetchStandingsPage(eventId, state.page, STANDINGS_PER_PAGE, STEP_REQUEST);
    await stagePage(jobId, eventId, "standings", state.page, p.nodes);
    state.totalPages = p.totalPages;
    state.retries = 0;
    if (state.page >= p.totalPages) { state.phase = "save"; state.page = 1; }
    else state.page++;
    return true;
  }

  // --- save: normalize everything that was downloaded and write it to the database
  const event = state.tournament!.events.find((e) => e.id === eventId)!;
  const sets = await readStaged<RawSet>(jobId, eventId, "sets");
  const standings = await readStaged<RawStanding>(jobId, eventId, "standings");
  const n = normalizeEvent({ tournament: state.tournament!, event, sets, standings });
  const saved = await saveEvent(n);
  await getDb().delete(ignoredEvents).where(eq(ignoredEvents.startggId, eventId)); // imported now: no longer "skipped"
  await clearStaging(jobId, eventId);
  log(state, "info", `Imported ${state.tournament!.name} · ${event.name}: ${saved.sets} sets, ${saved.entrants} entrants (${n.stats.entrantsGuest} without account), date ${saved.effectiveDate}`);
  for (const w of n.warnings) log(state, "warn", `${event.name}: ${w}`);
  state.imported++;
  nextEvent(state);
  return false;
}

/**
 * Advances a job by one step. Safe to call from several tabs: only one call works on a job at a time.
 *
 * Outcomes: a normal step returns the job's new view; "busy" means another call holds the job; "waiting" means
 * start.gg asked us to slow down (the state is unchanged, call again after `retryAfterMs`); a permanent error
 * abandons the current event (logged) and the job continues with the next one.
 *
 * @param id - job id
 * @returns what happened and the updated view
 */
export async function advanceImportJob(id: string): Promise<StepResult> {
  const db = getDb();

  // Take the job's lock; fails when another call is working on it or the job does not exist.
  const [row] = await db.update(importJobs).set({ lockUntil: sql`now() + make_interval(secs => ${LOCK_SECONDS})` })
    .where(and(eq(importJobs.id, id), or(isNull(importJobs.lockUntil), lt(importJobs.lockUntil, sql`now()`))))
    .returning();
  if (!row) {
    const current = await getImportJob(id);
    if (!current) return { status: "missing", madeRequest: false, view: null };
    return { status: current.status === "running" ? "busy" : current.status, madeRequest: false, retryAfterMs: 2000, view: current };
  }

  let status = row.status as JobStatus;
  const state = row.state;
  let madeRequest = false;
  let waiting = false;

  if (status === "running") {
    try {
      madeRequest = await runStep(id, state);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (e instanceof StartggError && e.retryable && ++state.retries <= MAX_RETRIES) {
        waiting = true; // temporary problem: keep the state, the caller retries later
        if (state.retries === 1) log(state, "warn", `start.gg is busy or unreachable (${message}); retrying...`);
      } else {
        // Permanent problem (or too many temporary ones): give up on this event only.
        const task = state.tasks[state.taskIndex];
        const eventId = task?.eventIds[state.eventIndex];
        log(state, "error", `${task?.slug ?? "?"}${eventId ? ` · event ${eventId}` : ""}: ${message.slice(0, 300)}`);
        if (state.phase === "tournament" || eventId === undefined) abandonTask(state);
        else { await clearStaging(id, eventId); state.failed++; nextEvent(state); }
      }
    }
    if (state.taskIndex >= state.tasks.length) {
      status = "done";
      log(state, "info", `Done: ${state.imported} imported, ${state.failed} failed. Recompute the rankings to use the new data.`);
    }
  }

  await db.update(importJobs).set({ status, state, lockUntil: null, updatedAt: new Date() }).where(eq(importJobs.id, id));
  return {
    status: waiting ? "waiting" : status, madeRequest, retryAfterMs: waiting ? 8000 : undefined,
    view: toView(id, status, state),
  };
}
