import Link from "next/link";
import { notFound } from "next/navigation";
import { EditorialDraftReview } from "./review";
export const dynamic = "force-dynamic";
export default function EditorialPage() {
  if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1") notFound();
  return (
    <>
      <Link href="/projects/new?choose=1">Back to video creation</Link>
      <h1>Illustrated editorial review</h1>
      <EditorialDraftReview
        allowPlanning={process.env.FRAMEPILOT_ENABLE_EDITORIAL_PLANNING === "1"}
      />
    </>
  );
}
