import {
  artifactHash,
  type ChannelNarrationBindingRepository,
  type ChannelSceneArtifactRepository,
} from "@framepilot/storage";
import type { createChannelNarrationProducer } from "./channel-narration-producer.ts";

type Producer = ReturnType<typeof createChannelNarrationProducer>;
type Scope = { projectId: string; revisionId: string; sceneId: string };

// Trusted operator configuration; no caller or model may supply the key,
// directory or authenticator through the public Studio API.
export function createChannelNarrationWorkflow(
  repository: Pick<ChannelNarrationBindingRepository, "bind" | "get">,
  producer: Producer,
  directory: string,
  keyInput: Uint8Array,
) {
  if (keyInput.byteLength !== 32)
    throw new Error("Expected private narration journal key.");
  const key = Buffer.from(keyInput);
  const authenticate =
    (
      signal?: AbortSignal,
    ): Parameters<ChannelNarrationBindingRepository["bind"]>[2] =>
    async (snapshot, sha256) => {
      const recovered = await producer.recover(
        directory,
        key,
        sha256,
        snapshot.revision,
        snapshot.profile,
        signal,
      );
      return recovered.receipt;
    };
  return {
    bind(scope: Scope, sha256: string, signal?: AbortSignal) {
      return repository.bind(scope, sha256, authenticate(signal));
    },
    get(scope: Scope, sha256: string, signal?: AbortSignal) {
      return repository.get(scope, sha256, authenticate(signal));
    },
    // Verify a separately frozen scene against the authenticated narration.
    // Director execution and approval are NOT established by this check.
    async verifyScene(
      scenes: Pick<ChannelSceneArtifactRepository, "get">,
      scope: Scope,
      request: { id: string; sceneSha256: string; receiptSha256: string },
      signal?: AbortSignal,
    ) {
      const bound = await repository.get(
        scope,
        request.receiptSha256,
        authenticate(signal),
      );
      if (!bound) throw new Error("Authenticated narration binding required.");
      const saved = await scenes.get(request.id, scope.revisionId);
      if (
        !saved ||
        saved.artifact.id !== request.id ||
        saved.artifact.source.sceneId !== scope.sceneId ||
        saved.sha256 !== request.sceneSha256 ||
        artifactHash(saved.artifact) !== request.sceneSha256
      )
        throw new Error("Exact frozen channel scene required.");
      const recovered = await producer.recover(
        directory,
        key,
        bound.sha256,
        bound.snapshot.revision,
        bound.snapshot.profile,
        signal,
      );
      return producer.verify(
        recovered.handle,
        saved.artifact,
        bound.snapshot.revision,
        bound.snapshot.profile,
        signal,
      );
    },
  };
}
