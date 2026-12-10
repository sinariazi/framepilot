import {
  OllamaProvider,
  proposeChannelVisualPlanV1,
  type AiProvider,
} from "@framepilot/ai";
import {
  APPROVED_LOCAL_MODEL,
  LEGACY_LOCAL_MODEL,
  ChannelDirectorReceiptV1Schema,
  compileChannelSceneArtifactV1,
  GenerationSelectionSchema,
  IdSchema,
} from "@framepilot/schemas";
import {
  artifactHash,
  checkedCacheKey,
  type ChannelSceneArtifactRepository,
} from "@framepilot/storage";
import { openDirectorJournal } from "./channel-narration-journal.ts";
import type { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";

type Narration = Pick<
  ReturnType<typeof createChannelNarrationWorkflow>,
  "get" | "verifyScene"
>;
type Scenes = Pick<ChannelSceneArtifactRepository, "freeze" | "get">;
type Scope = { projectId: string; revisionId: string; sceneId: string };
type Request = {
  id: string;
  narrationReceiptSha256: string;
};
type Reference = Request & { directorSha256: string; sceneSha256: string };

const model = APPROVED_LOCAL_MODEL;
const json = (input: unknown): unknown => JSON.parse(JSON.stringify(input));
const hash = (input: unknown) => artifactHash(json(input));

function checkScope(scope: Scope, request: Request) {
  IdSchema.parse(scope.projectId);
  IdSchema.parse(scope.revisionId);
  IdSchema.parse(scope.sceneId);
  IdSchema.parse(request.id);
  checkedCacheKey(request.narrationReceiptSha256);
}

async function modelDigest(provider: AiProvider, signal: AbortSignal) {
  const matches = (await provider.listModels(signal)).filter(
    (entry) => entry.name === model,
  );
  if (matches.length !== 1 || !matches[0]?.digest)
    throw new Error("Exact local director model required.");
  return checkedCacheKey(matches[0].digest);
}

// Private Worker boundary. Provider, journal key and directory are trusted
// dependencies; never expose this signing operation as a public endpoint.
export function createChannelDirectorWorkflow(
  narration: Narration,
  scenes: Scenes,
  provider: AiProvider,
  directory: string,
  keyInput: Uint8Array,
) {
  if (keyInput.byteLength !== 32)
    throw new Error("Expected private director journal key.");
  const key = Buffer.from(keyInput);

  async function boundNarration(
    scope: Scope,
    request: Request,
    signal?: AbortSignal,
  ) {
    checkScope(scope, request);
    signal?.throwIfAborted();
    const bound = await narration.get(
      scope,
      request.narrationReceiptSha256,
      signal,
    );
    if (
      !bound ||
      bound.sha256 !== request.narrationReceiptSha256 ||
      hash(bound.receipt) !== bound.sha256 ||
      bound.receipt.projectId !== scope.projectId ||
      bound.receipt.source.revisionId !== scope.revisionId ||
      bound.receipt.source.sceneId !== scope.sceneId ||
      bound.snapshot.revisionSha256 !== bound.receipt.revisionSha256 ||
      bound.snapshot.profileSha256 !== bound.receipt.profileSha256
    )
      throw new Error("Exact authenticated narration binding required.");
    return bound;
  }

  async function recover(
    scope: Scope,
    request: Reference,
    signal?: AbortSignal,
  ) {
    checkScope(scope, request);
    checkedCacheKey(request.directorSha256);
    checkedCacheKey(request.sceneSha256);
    signal?.throwIfAborted();
    const journal = await openDirectorJournal(directory, key);
    const evidence = ChannelDirectorReceiptV1Schema.parse(
      await journal.read(request.directorSha256),
    );
    const { artifact } = compileChannelSceneArtifactV1(evidence.artifact);
    const bound = await boundNarration(scope, request, signal);
    const receipt = bound.receipt;
    if (
      hash(evidence) !== request.directorSha256 ||
      evidence.sceneSha256 !== request.sceneSha256 ||
      hash(artifact) !== request.sceneSha256 ||
      evidence.narrationReceiptSha256 !== bound.sha256 ||
      evidence.revisionSha256 !== receipt.revisionSha256 ||
      artifact.id !== request.id ||
      artifact.projectId !== scope.projectId ||
      artifact.origin !== "director-output" ||
      (artifact.director.model !== model &&
        artifact.director.model !== LEGACY_LOCAL_MODEL) ||
      artifact.profileSha256 !== receipt.profileSha256 ||
      hash(artifact.profileSnapshot) !== receipt.profileSha256 ||
      hash(artifact.reference) !== hash(receipt.reference) ||
      hash(artifact.source) !== hash(receipt.source) ||
      hash(artifact.audioAsset) !== hash(receipt.audioAsset) ||
      hash(artifact.format) !== hash(receipt.format) ||
      hash(artifact.narrationSettings) !== hash(receipt.settings) ||
      artifact.captionSha256 !== hash(receipt.source.captions)
    )
      throw new Error("Director receipt differs from exact channel scene.");
    signal?.throwIfAborted();
    return { evidence, artifact };
  }

  async function verify(
    scope: Scope,
    request: Reference,
    signal?: AbortSignal,
  ) {
    const { evidence } = await recover(scope, request, signal);
    const verified = await narration.verifyScene(
      scenes,
      scope,
      {
        id: request.id,
        sceneSha256: request.sceneSha256,
        receiptSha256: request.narrationReceiptSha256,
      },
      signal,
    );
    if (
      hash(verified.artifact) !== evidence.sceneSha256 ||
      verified.receiptSha256 !== evidence.narrationReceiptSha256
    )
      throw new Error("Persisted scene differs from director receipt.");
    return { ...verified, evidence, directorSha256: request.directorSha256 };
  }

  return {
    // Explicit, bounded local execution only. Recovery and publication never
    // invoke the AI provider. A failed issue is not automatically retried.
    async issue(
      scope: Scope,
      request: Request,
      selectionInput: unknown,
      expectedModelDigest: string,
      signal: AbortSignal,
    ): Promise<Reference> {
      const selection = GenerationSelectionSchema.parse(selectionInput);
      if (selection.provider !== "ollama" || selection.documentaryEngine)
        throw new Error("Only explicit local scene director is enabled.");
      checkedCacheKey(expectedModelDigest);
      const bounded = AbortSignal.any([signal, AbortSignal.timeout(600000)]);
      const journal = await openDirectorJournal(directory, key);
      const bound = await boundNarration(scope, request, bounded);
      const receipt = bound.receipt;
      if ((await modelDigest(provider, bounded)) !== expectedModelDigest)
        throw new Error("Local director model digest mismatch.");
      const result = await proposeChannelVisualPlanV1(
        provider,
        receipt.source,
        bound.snapshot.profile,
        receipt.reference,
        selection,
        { signal: bounded, timeoutMs: 120000 },
      );
      if ((await modelDigest(provider, bounded)) !== expectedModelDigest)
        throw new Error("Local director model changed during execution.");
      if (result.model !== model)
        throw new Error("Retired model cannot publish new director output.");
      const { artifact } = compileChannelSceneArtifactV1({
        version: 1,
        id: request.id,
        projectId: receipt.projectId,
        reference: receipt.reference,
        profileSha256: receipt.profileSha256,
        profileSnapshot: bound.snapshot.profile,
        source: result.source,
        narrationSettings: receipt.settings,
        audioAsset: receipt.audioAsset,
        format: receipt.format,
        captionSha256: hash(receipt.source.captions),
        plan: result.plan,
        origin: "director-output",
        director: {
          promptVersion: result.promptVersion,
          model: result.model,
          attempts: result.attempts,
          decisions: result.decisions,
        },
      });
      const evidence = ChannelDirectorReceiptV1Schema.parse({
        version: 1,
        kind: "channel-local-director",
        selection,
        modelDigest: expectedModelDigest,
        revisionSha256: receipt.revisionSha256,
        narrationReceiptSha256: bound.sha256,
        sceneSha256: hash(artifact),
        artifact,
      });
      bounded.throwIfAborted();
      const directorSha256 = await journal.seal(json(evidence));
      return {
        id: request.id,
        narrationReceiptSha256: bound.sha256,
        sceneSha256: evidence.sceneSha256,
        directorSha256,
      };
    },
    async publish(scope: Scope, request: Reference, signal?: AbortSignal) {
      const { artifact } = await recover(scope, request, signal);
      const { profileSnapshot, audioAsset, format, captionSha256, ...input } =
        artifact;
      // The repository resolves these fields independently. Never accept
      // caller-supplied media or profile metadata as registration evidence.
      const saved = await scenes.freeze(input);
      if (
        hash(saved.artifact.profileSnapshot) !== hash(profileSnapshot) ||
        hash(saved.artifact.audioAsset) !== hash(audioAsset) ||
        hash(saved.artifact.format) !== hash(format) ||
        saved.artifact.captionSha256 !== captionSha256 ||
        saved.sha256 !== request.sceneSha256 ||
        hash(saved.artifact) !== request.sceneSha256
      )
        throw new Error("Frozen scene differs from director receipt.");
      return verify(scope, request, signal);
    },
    verify,
  };
}

// Concrete host-only local adapter; no environment-based paid fallback.
export function createLocalChannelDirectorWorkflow(
  narration: Narration,
  scenes: Scenes,
  directory: string,
  key: Uint8Array,
) {
  return createChannelDirectorWorkflow(
    narration,
    scenes,
    new OllamaProvider({ baseUrl: "http://127.0.0.1:11434", model }),
    directory,
    key,
  );
}
