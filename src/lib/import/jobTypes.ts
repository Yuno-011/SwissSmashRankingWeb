/**
 * Types of the step-by-step import job (see job.ts). They live in their own file so the database schema can use them
 * without importing the job engine itself.
 */

import type { RawTournament } from "../startgg/types";

/** One tournament to import: its slug and the start.gg ids of the events to take. */
export interface JobTask {
  slug: string;
  eventIds: number[];
}

/** Severity of a log line shown in the job screen. */
export type LogLevel = "info" | "warn" | "error";

/** One line of the job's activity log. */
export interface LogLine {
  at: string;       // ISO timestamp
  level: LogLevel;
  text: string;
}

/** What the job is currently doing for the current event. */
export type JobPhase = "tournament" | "sets" | "standings" | "save";

/**
 * Complete, persisted state of an import job. Every step reads it, does a small amount of work and writes it back,
 * which is what lets a job survive closing the browser tab and run on short-lived serverless functions.
 */
export interface JobState {
  tasks: JobTask[];
  taskIndex: number;                    // tournament being processed
  eventIndex: number;                   // event of that tournament being processed
  phase: JobPhase;
  tournament: RawTournament | null;     // fetched at the start of each task
  page: number;                         // next page to fetch in the sets/standings phases
  totalPages: number;
  setsPerPage: number;                  // shrinks when start.gg says a page is too complex
  retries: number;                      // consecutive temporary failures of the current step
  total: number;                        // events requested
  processed: number;                    // events finished (imported or failed)
  imported: number;
  failed: number;
  log: LogLine[];
}

/** Lifecycle of a job. */
export type JobStatus = "running" | "done" | "cancelled";

/** What the browser needs to display a job. */
export interface JobView {
  id: string;
  status: JobStatus;
  label: string;        // human readable description of the current step
  total: number;
  processed: number;
  imported: number;
  failed: number;
  log: LogLine[];
}

/** Outcome of one call to advanceImportJob. */
export interface StepResult {
  /** "busy" = another call is working on the job, "waiting" = start.gg asked us to slow down, "missing" = unknown job. */
  status: JobStatus | "busy" | "waiting" | "missing";
  madeRequest: boolean;     // true when a start.gg request was made (the caller should pace itself)
  retryAfterMs?: number;    // suggested delay before calling again (busy/waiting)
  view: JobView | null;
}
