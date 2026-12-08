import { compileChannelSceneArtifactV1, IdSchema } from "@framepilot/schemas";
import {
  verifyChannelSceneAudio,
  type LocalAssetStore,
} from "@framepilot/media";
import {
  artifactHash,
  type ChannelSceneArtifactRepository,
} from "@framepilot/storage";

// Internal preview preparation only: no queue, approval, render or publication.
// Read through the repository so historical profile and asset bindings are
// revalidated. An expected digest is required even for qualification fixtures.
export async function prepareChannelScenePreview(
  repository: Pick<ChannelSceneArtifactRepository, "get">,
  store: LocalAssetStore,
  request: { id: string; revisionId: string; sha256: string },
  signal?: AbortSignal,
) {
  const id = IdSchema.parse(request.id);
  const revisionId = IdSchema.parse(request.revisionId);
  const sha256 = request.sha256;
  if (!/^[a-f0-9]{64}$/.test(sha256))
    throw new Error("Expected channel scene fingerprint required.");
  signal?.throwIfAborted();
  const saved = await repository.get(id, revisionId);
  if (!saved) throw new Error("Channel scene artifact not found.");
  const { artifact } = compileChannelSceneArtifactV1(saved.artifact);
  if (
    artifact.id !== id ||
    artifact.source.revisionId !== revisionId ||
    saved.sha256 !== sha256 ||
    artifactHash(artifact) !== sha256 ||
    artifactHash(artifact.profileSnapshot) !== artifact.profileSha256 ||
    artifactHash(artifact.source.captions) !== artifact.captionSha256
  )
    throw new Error("Frozen channel scene identity or fingerprint mismatch.");
  const audio = await verifyChannelSceneAudio(store, artifact, signal);
  return { artifact, sha256, audio };
}
