"use server";

/**
 * Server actions of the admin area. Each action is a public endpoint, so each one starts by checking the admin
 * session (requireAdmin) before doing anything.
 */

import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { ignoredEvents } from "@/db/schema";
import { endAdminSession, requireAdmin } from "@/lib/admin/auth";
import { advanceImportJob, cancelImportJob, createImportJob } from "@/lib/import/job";
import type { JobTask, StepResult } from "@/lib/import/jobTypes";
import { deleteEvent, restoreSkippedEvent, setEventDate } from "@/lib/import/manage";
import { createRanking, deleteRanking, parseRankingInput, RankingError, updateRanking } from "@/lib/ranking/manage";
import { recomputeAllStale } from "@/lib/ranking/recompute";

/** State returned by form actions: an error message to display, or nothing. */
export type FormState = { error?: string } | null;

/**
 * Accepts only paths inside the admin area, so a forged form field cannot redirect elsewhere.
 *
 * @param value - the submitted path
 * @param fallback - path used when the value is not acceptable
 */
function safeAdminPath(value: FormDataEntryValue | null, fallback: string): string {
  return typeof value === "string" && value.startsWith("/admin/") && !value.startsWith("//") ? value : fallback;
}

/**
 * Parses a comma separated list of ids from a hidden form field.
 *
 * @param value - e.g. "12,13,14"
 */
function parseIds(value: FormDataEntryValue | null): number[] {
  return typeof value === "string" ? value.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
}

/** Logs the admin out and returns to the login page. */
export async function logoutAction(): Promise<void> {
  await endAdminSession();
  redirect("/admin/login");
}

/**
 * Remembers events as skipped so they are not proposed again.
 *
 * @param events - start.gg id, name and tournament slug of each event
 */
async function rememberSkipped(events: { id: number; name: string; slug: string }[]): Promise<void> {
  if (!events.length) return;
  await getDb().insert(ignoredEvents).values(events.map((e) => ({ startggId: e.id, name: e.name, tournamentSlug: e.slug }))).onConflictDoNothing();
}

/**
 * Starts an import job from the import form. Ticked tournaments are imported with their ticked events;
 * events left unticked in a multi-event tournament are remembered as skipped.
 *
 * Form fields: `pick` (ticked tournament slugs), `ev:<slug>` (ids of the events to import), `new:<slug>` (ids of the
 * new events that were offered), `pool:<slug>` (ids of all offered events) and `ename:<id>` (event names).
 */
export async function startImportAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const picks = formData.getAll("pick").map(String);
  const tasks: JobTask[] = [];
  const skipped: { id: number; name: string; slug: string }[] = [];
  for (const slug of picks) {
    const chosen = new Set(formData.getAll(`ev:${slug}`).map(Number));
    if (chosen.size) tasks.push({ slug, eventIds: [...chosen] });
    const pool = parseIds(formData.get(`pool:${slug}`));
    if (pool.length > 1) {
      for (const id of parseIds(formData.get(`new:${slug}`))) {
        if (!chosen.has(id)) skipped.push({ id, name: String(formData.get(`ename:${id}`) ?? ""), slug });
      }
    }
  }
  await rememberSkipped(skipped);
  if (!tasks.length) redirect(safeAdminPath(formData.get("back"), "/admin/import"));
  redirect(`/admin/import/jobs/${await createImportJob(tasks)}`);
}

/**
 * Marks every offered but unticked tournament as skipped (all its new events), so the list gets shorter next time.
 * Uses the same form fields as startImportAction plus `offered` (all slugs shown).
 */
export async function skipUnselectedAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const picked = new Set(formData.getAll("pick").map(String));
  const skipped: { id: number; name: string; slug: string }[] = [];
  for (const slug of formData.getAll("offered").map(String)) {
    if (picked.has(slug)) continue;
    for (const id of parseIds(formData.get(`new:${slug}`))) skipped.push({ id, name: String(formData.get(`ename:${id}`) ?? ""), slug });
  }
  await rememberSkipped(skipped);
  redirect(safeAdminPath(formData.get("back"), "/admin/import"));
}

/**
 * Performs one step of an import job (called repeatedly by the job screen).
 *
 * @param jobId - the job id
 * @returns what happened and the updated progress
 */
export async function advanceImportAction(jobId: string): Promise<StepResult> {
  await requireAdmin();
  return advanceImportJob(jobId);
}

/**
 * Cancels a running import job.
 *
 * @param jobId - the job id
 */
export async function cancelImportAction(jobId: string): Promise<void> {
  await requireAdmin();
  await cancelImportJob(jobId);
}

/** Recomputes every stale ranking, oldest first, then returns to the rankings list. */
export async function recomputeStaleAction(): Promise<void> {
  await requireAdmin();
  await recomputeAllStale();
  redirect("/admin/rankings");
}

/**
 * Creates a ranking from the form, computes it, and returns to the list.
 *
 * @param _prev - previous form state (unused)
 * @param formData - the ranking form fields
 * @returns an error message to show, if the input was rejected
 */
export async function createRankingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  try {
    await createRanking(parseRankingInput(Object.fromEntries(Array.from(formData, ([k, v]) => [k, String(v)]))));
    await recomputeAllStale();
  } catch (e) {
    if (e instanceof RankingError) return { error: e.message };
    throw e;
  }
  redirect("/admin/rankings");
}

/**
 * Updates a ranking from the form, recomputes it (and the rankings built on it), and returns to the list.
 *
 * @param id - ranking id
 * @param _prev - previous form state (unused)
 * @param formData - the ranking form fields
 * @returns an error message to show, if the input was rejected
 */
export async function updateRankingAction(id: number, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  try {
    await updateRanking(id, parseRankingInput(Object.fromEntries(Array.from(formData, ([k, v]) => [k, String(v)]))));
    await recomputeAllStale();
  } catch (e) {
    if (e instanceof RankingError) return { error: e.message };
    throw e;
  }
  redirect("/admin/rankings");
}

/**
 * Deletes a ranking, recomputes the rankings that built on it, and returns to the list.
 *
 * @param id - ranking id
 */
export async function deleteRankingAction(id: number): Promise<void> {
  await requireAdmin();
  await deleteRanking(id);
  await recomputeAllStale();
  redirect("/admin/rankings");
}

/**
 * Deletes an imported event (it is remembered as skipped) and returns to the events list.
 *
 * @param startggId - start.gg id of the event
 */
export async function deleteEventAction(startggId: number): Promise<void> {
  await requireAdmin();
  await deleteEvent(startggId);
  redirect("/admin/events");
}

/**
 * Pins the date of an event from the form field `date`.
 *
 * @param startggId - start.gg id of the event
 * @param formData - contains the `date` field (YYYY-MM-DD)
 */
export async function setEventDateAction(startggId: number, formData: FormData): Promise<void> {
  await requireAdmin();
  await setEventDate(startggId, String(formData.get("date") ?? ""));
  redirect("/admin/events");
}

/**
 * Makes a skipped event proposable again.
 *
 * @param startggId - start.gg id of the event
 */
export async function restoreSkippedAction(startggId: number): Promise<void> {
  await requireAdmin();
  await restoreSkippedEvent(startggId);
  redirect("/admin/events");
}

