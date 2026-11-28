import { IdSchema } from "@framepilot/schemas";
import { renderNarrated, reportNarratedError } from "./narrated-render.ts";
async function main() {
  const [runId, hash, id, projectId, revisionId, ...extra] =
    process.argv.slice(2);
  if (extra.length || !hash)
    throw new Error("Invalid workflow render arguments.");
  await renderNarrated(
    [IdSchema.parse(runId), hash, "--burned-in", "--approve"],
    {
      id: IdSchema.parse(id),
      projectId: IdSchema.parse(projectId),
      revisionId: IdSchema.parse(revisionId),
    },
  );
}
main().catch(reportNarratedError);
