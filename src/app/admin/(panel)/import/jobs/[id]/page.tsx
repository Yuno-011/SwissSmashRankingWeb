/**
 * Page of one import job: runs it in the browser and shows progress. The job's address can be reopened later.
 */

import { notFound } from "next/navigation";
import { JobRunner } from "@/components/admin/JobRunner";
import { requireAdmin } from "@/lib/admin/auth";
import { getImportJob } from "@/lib/import/job";

/**
 * Loads the job and renders the live runner.
 *
 * @param props.params - route parameters (the job id)
 */
export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const job = await getImportJob((await params).id);
  if (!job) notFound();
  return (
    <>
      <h1>Import</h1>
      <JobRunner initial={job} />
    </>
  );
}
