import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { findWorkspaceRoot } from "@framepilot/runtime";
import {
  OllamaProvider,
  mechanismNarrationBudget,
  reviseMechanismNarration,
} from "@framepilot/ai";
import {
  APPROVED_LOCAL_MODEL,
  AUTHORED_CACHE_DIRECTOR_VERSION,
  CreativeBriefSchema,
  VideoManifestSchema,
  compileBoundExecution,
} from "@framepilot/schemas";
import { retainedPacingRejectedScript } from "./retained-mechanism.ts";

const sha = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
// One private pacing revision; never create a project, mutate an existing
// revision, regenerate narration media or claim a full storyboard approved.
async function main() {
  assert.equal(
    process.argv.length,
    3,
    "Supply retained measured mechanism evidence directory.",
  );
  const root = findWorkspaceRoot(),
    source = resolve(root, process.argv[2]!);
  const read = async (name: string) =>
    JSON.parse(await readFile(join(source, name), "utf8"));
  const outcome = await read("outcome.json");
  assert.equal(outcome.passed, true);
  assert.equal(
    outcome.scope,
    "retained-domain-valid-pacing-rejected-worked-example",
  );
  assert.equal(outcome.fullScriptAccepted, false);
  assert.equal(outcome.inferenceRequests, 0);
  assert.equal(outcome.directorRequests, 0);
  assert.equal(outcome.productionMutation, false);
  const brief = CreativeBriefSchema.parse(await read("brief.json"));
  const receipt = await read("retained-example-source.json");
  const raw = await readFile(join(source, "prior-structured-response.json"));
  const model = await readFile(join(source, "prior-model-result.json"));
  const prior = await readFile(join(source, "prior-outcome.json"));
  assert.equal(sha(raw), receipt.structuredResponseSha256);
  assert.equal(sha(model), receipt.modelResultSha256);
  assert.equal(sha(prior), receipt.outcomeSha256);
  assert.equal(receipt.manualCreativeEdits, false);
  assert.equal(receipt.fullScriptAccepted, false);
  const retained = retainedPacingRejectedScript(
    JSON.parse(raw.toString("utf8")),
    JSON.parse(model.toString("utf8")),
    JSON.parse(prior.toString("utf8")),
    brief,
  );
  assert.deepEqual(
    retained.script,
    await read("domain-validated-script-pacing-rejected.json"),
  );
  const bytes = await readFile(join(source, "prepared-manifest.json"));
  const manifest = VideoManifestSchema.parse(
    JSON.parse(bytes.toString("utf8")),
  );
  assert.equal(manifest.scenes.length, 1);
  const entry = manifest.scenes[0]!;
  assert.ok(entry.executionBinding && entry.scene.type === "diagram");
  assert.equal(
    entry.executionBinding.promptVersion,
    AUTHORED_CACHE_DIRECTOR_VERSION,
  );
  const frozen = retained.script.segments.find(
    (segment) => segment.cacheExample,
  )!;
  assert.equal(entry.scene.id, frozen.id);
  assert.equal(entry.scene.narration, frozen.narration);
  assert.deepEqual(entry.scene.cacheExample, frozen.cacheExample);
  compileBoundExecution(manifest, entry, entry.executionBinding);
  const asset = manifest.assets.find(
    (asset) => asset.id === entry.audioAssetId,
  );
  assert.ok(asset?.kind === "audio");
  const wav = await readFile(join(source, "narration.wav"));
  assert.equal(sha(wav), asset.sha256);
  assert.equal(wav.byteLength, asset.sizeBytes);
  const budget = mechanismNarrationBudget(retained.script, brief);
  await mkdir(join(root, "tmp"), { recursive: true });
  const target = await mkdtemp(join(root, "tmp", "fp060-mechanism-pacing-"));
  console.log("Evidence: " + target);
  const save = (name: string, data: unknown) =>
    writeFile(join(target, name), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  await save("source.json", {
    source,
    preparedManifestSha256: sha(bytes),
    structuredResponseSha256: sha(raw),
    modelResultSha256: sha(model),
    audioSha256: sha(wav),
    fullScriptPreviouslyAccepted: false,
  });
  await save("budget.json", budget);
  console.log(JSON.stringify(budget, null, 2));
  let inferenceRequests = 0;
  try {
    const provider = new OllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: APPROVED_LOCAL_MODEL,
      timeoutMs: 180000,
    });
    const installed = (await provider.listModels()).find(
      (item) => item.name === APPROVED_LOCAL_MODEL,
    );
    assert.equal(
      installed?.digest,
      "c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6",
    );
    assert.equal(
      (await provider.listRunningModels()).length,
      0,
      "Another model is active.",
    );
    await save("model.json", installed);
    inferenceRequests++;
    const result = await reviseMechanismNarration(
      provider,
      brief,
      retained.script,
      {
        onStructuredResponse: (evidence) =>
          save("structured-response.json", evidence),
      },
    );
    assert.deepEqual(
      result.data.segments.find((segment) => segment.cacheExample),
      frozen,
    );
    await save("accepted-script.json", result);
    await save("brief.json", brief);
    await save("outcome.json", {
      passed: true,
      scope: "retained-mechanism-ordinary-narration-pacing",
      previousWords: retained.words,
      words: result.words,
      budget: result.budget,
      frozenExampleUnchanged: true,
      fullScriptPacingAccepted: true,
      fullStoryboardApproved: false,
      measuredFullVideoDurationVerified: false,
      inferenceRequests,
      newSpeech: 0,
      newCaptionAlignment: 0,
      rendered: false,
      productionMutation: false,
      editorialApproval: false,
    });
    console.log(
      "SCRIPT PACING QUALIFIED: " +
        retained.words +
        " -> " +
        result.words +
        " words; frozen example unchanged; full storyboard and duration HOLD",
    );
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : "Pacing review failed";
    await save("outcome.json", {
      passed: false,
      detail,
      inferenceRequests,
      fullScriptPacingAccepted: false,
      newSpeech: 0,
      newCaptionAlignment: 0,
      rendered: false,
      productionMutation: false,
    });
    console.error(detail);
    process.exitCode = 1;
  } finally {
    console.log("Evidence: " + target);
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Pacing review failed",
  );
  process.exitCode = 1;
});
