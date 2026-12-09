import { z } from "zod";
import { ChannelSceneArtifactV1Schema } from "./channel-scene-artifact.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);

// This is a structural contract, not authority to execute inference or render.
// The private Worker journal authenticates the exact serialized payload.
export const ChannelDirectorReceiptV1Schema = z.strictObject({
  version: z.literal(1),
  kind: z.literal("channel-local-director"),
  selection: z.strictObject({ provider: z.literal("ollama") }),
  modelDigest: digest,
  revisionSha256: digest,
  narrationReceiptSha256: digest,
  sceneSha256: digest,
  artifact: ChannelSceneArtifactV1Schema,
});
