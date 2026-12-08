import {
  ChannelProfileV1Schema,
  ProjectRevisionSchema,
  resolveChannelVideoV1,
} from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";
import profileInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };

export const profile = ChannelProfileV1Schema.parse(profileInput);
export const profileSha256 = artifactHash(profile);
const format = { width: 1920, height: 1080, fps: 30 };
const { brief } = resolveChannelVideoV1(profile, {
  profile: { presetId: profile.theme.id, presetVersion: profile.revision },
  topic: "Why reliable networks retry",
  kind: "short",
  format,
});
export const revision = ProjectRevisionSchema.parse({
  schemaVersion: 1,
  id: "local-narration-qualification",
  projectId: "isolated-channel-narration",
  revisionNumber: 1,
  status: "draft",
  createdAt: "2026-12-08T10:00:00Z",
  brief,
  storyboard: {
    schemaVersion: 1,
    title: "Why reliable networks retry",
    themeId: profile.theme.id,
    format,
    scenes: [
      {
        id: "retry-explanation",
        type: "typography",
        estimatedDurationSec: 30,
        narration:
          "A network can lose a packet for many different reasons. A sender cannot always tell whether the packet arrived. It waits for an acknowledgment from the receiver. If the acknowledgment does not arrive before the timeout, the sender can try again. A successful retry allows the conversation to continue. Reliable protocols use this basic idea to recover from temporary failures without requiring a person to restart the connection.",
        props: { headline: "Why networks retry", animation: "fade-up" },
      },
    ],
  },
});
