import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  renameSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { APPROVED_LOCAL_MODEL } from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import {
  planAuthoredEditorialRequest,
  type EditorialDecision,
} from "./editorial-semantic-planning.ts";
async function main() {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination)
    throw new Error(
      "Usage: editorial-semantic-cli.ts INPUT.json NEW_OUTPUT_DIRECTORY",
    );
  const input = JSON.parse(readFileSync(resolve(source), "utf8"));
  const output = resolve(destination);
  const provider = new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: APPROVED_LOCAL_MODEL,
  });
  const digest = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  const checkpoint = join(output, "semantic-checkpoint.json");
  const retained: Record<string, EditorialDecision> = {};
  if (existsSync(output)) {
    if (!existsSync(checkpoint))
      throw new Error("Existing output has no checkpoint");
    const saved = JSON.parse(readFileSync(checkpoint, "utf8"));
    if (
      saved.digest !== digest ||
      saved.model !== APPROVED_LOCAL_MODEL ||
      saved.version !== 3
    )
      throw new Error("Checkpoint source or model mismatch");
    if (
      existsSync(join(output, "native-production-request.json")) ||
      existsSync(join(output, "semantic-planning-report.json"))
    )
      throw new Error(
        "Output already contains final artifacts; use a new directory",
      );
    Object.assign(retained, saved.retained);
  } else mkdirSync(output);
  const save = () => {
    writeFileSync(
      checkpoint + ".tmp",
      JSON.stringify(
        { version: 3, digest, model: APPROVED_LOCAL_MODEL, retained },
        null,
        2,
      ),
    );
    renameSync(checkpoint + ".tmp", checkpoint);
  };
  save();
  const result = await planAuthoredEditorialRequest(provider, input, {
    retained,
    onAccepted(sceneId, decision) {
      retained[sceneId] = decision;
      save();
      console.log("Accepted scene:", sceneId);
    },
  });
  writeFileSync(
    join(output, "native-production-request.json"),
    JSON.stringify(result.request, null, 2) + "\n",
    { flag: "wx" },
  );
  writeFileSync(
    join(output, "semantic-planning-report.json"),
    JSON.stringify(
      {
        decisions: result.decisions,
        qualityWarnings: result.qualityWarnings,
        qualification: {
          semantic: "REVIEW_REQUIRED",
          physical: "NOT_VERIFIED",
          narrationTiming: "NOT_VERIFIED",
          publication: "HOLD",
        },
        editorialApproval: false,
        model: APPROVED_LOCAL_MODEL,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  console.log("Review draft:", output);
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
