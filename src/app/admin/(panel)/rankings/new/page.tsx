/**
 * Page to create a ranking.
 */

import { RankingForm } from "@/components/admin/RankingForm";
import { requireAdmin } from "@/lib/admin/auth";
import { listRankingOptions } from "@/lib/queries/admin";
import { createRankingAction } from "../../actions";

/**
 * Renders the empty ranking form. The new ranking is computed as soon as it is created.
 */
export default async function NewRankingPage() {
  await requireAdmin();
  const options = await listRankingOptions();
  return (
    <>
      <h1>New ranking</h1>
      <RankingForm
        action={createRankingAction}
        previousOptions={options}
        submitLabel="Create and compute"
        defaults={{ name: "", slug: "", startDate: "", endDate: "", minEvents: 3, minEntrants: 0, previousRankingId: null }}
      />
    </>
  );
}
