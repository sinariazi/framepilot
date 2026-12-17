import { IdSchema } from "@framepilot/schemas";
import { renderNarrated, reportNarratedError } from "./narrated-render.ts";
import { renderModularNarrated } from "./modular-render.ts";
async function main() {
  const [runId, hash, id, projectId, revisionId, ...extra] =
    process.argv.slice(2);
  if (
    !hash ||
    (extra.length !== 0 && (extra.length !== 1 || extra[0] !== "--modular"))
  )
    throw new Error("Invalid workflow render arguments.");
  const attempt = IdSchema.parse(runId);
  const expected = {
    id: IdSchema.parse(id),
    projectId: IdSchema.parse(projectId),
    revisionId: IdSchema.parse(revisionId),
  };
  if (extra[0] === "--modular") {
    if (process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY !== "1")
      throw new Error("Modular documentary rendering is disabled.");
    await renderModularNarrated(attempt, hash, expected, true);
  } else {
    await renderNarrated([attempt, hash, "--burned-in", "--approve"], expected, true);
  }
}
main().catch(reportNarratedError);
