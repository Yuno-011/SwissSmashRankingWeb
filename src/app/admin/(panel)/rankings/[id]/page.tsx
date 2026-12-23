/**
 * Page to edit or delete a ranking.
 */

import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/admin/ConfirmButton";
import { RankingForm } from "@/components/admin/RankingForm";
import { requireAdmin } from "@/lib/admin/auth";
import { getRankingForEdit, listRankingOptions } from "@/lib/queries/admin";
import { deleteRankingAction, updateRankingAction } from "../../actions";

/**
 * Renders the ranking form filled with the current settings, and a delete button.
 *
 * @param props.params - route parameters (the ranking id)
 */
export default async function EditRankingPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = Number((await params).id);
  const ranking = Number.isInteger(id) ? await getRankingForEdit(id) : null;
  if (!ranking) notFound();
  const options = await listRankingOptions(ranking.id);
  return (
    <>
      <h1>Edit “{ranking.name}”</h1>
      <p className="meta">Saving recomputes this ranking and every ranking that carries its ratings over.</p>
      <RankingForm
        action={updateRankingAction.bind(null, ranking.id)}
        previousOptions={options}
        submitLabel="Save and recompute"
        defaults={{
          name: ranking.name, slug: ranking.slug, startDate: ranking.startDate, endDate: ranking.endDate,
          minEvents: ranking.minEvents, minEntrants: ranking.minEntrants, previousRankingId: ranking.previousRankingId,
        }}
      />
      <h2>Delete</h2>
      <form action={deleteRankingAction.bind(null, ranking.id)}>
        <ConfirmButton message={`Delete the ranking "${ranking.name}"? Rankings that build on it will start from default ratings.`}>Delete this ranking</ConfirmButton>
      </form>
    </>
  );
}
