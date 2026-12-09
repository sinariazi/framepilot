import {
  ChannelProfileV1Schema,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
  validateVisualPlanningSourceV1,
  type ChannelSemanticPlanV1,
  type CinematicTrack,
} from "@framepilot/schemas";

// Authored evaluation only. Production uses the same cinematic contract,
// compiler and renderer; it does not read these shot lists.
export function authoredArtExcerpt(
  channel: string,
  profileInput: unknown,
  sourceInput: unknown,
) {
  const { source } = validateVisualPlanningSourceV1(sourceInput);
  const profile = ChannelProfileV1Schema.parse(profileInput);
  const tech = channel === "systems-of-tomorrow";
  if (
    (!tech && channel !== "the-human-paradox") ||
    profile.theme.id !== channel ||
    source.sceneId !== (tech ? "agent-and-tool" : "intention-and-avoidance")
  )
    throw new Error("Unexpected art comparison source.");
  profile.revision += 1;
  const reference = { presetId: channel, presetVersion: profile.revision };
  const cinematic: CinematicTrack = tech
    ? {
        world: "system-workspace-v1",
        shots: [
          { fromCaptionId: "roles", camera: "workspace", intake: false },
          { fromCaptionId: "example", camera: "controller", intake: true },
          { fromCaptionId: "request", camera: "exchange", intake: false },
        ],
      }
    : {
        world: "illustrated-study-v1",
        shots: [
          {
            fromCaptionId: "intention",
            camera: "room",
            action: "consider",
            expression: "confused",
          },
          {
            fromCaptionId: "discomfort",
            camera: "person",
            action: "notice-phone",
            expression: "sad",
          },
          {
            fromCaptionId: "avoidance",
            camera: "phone",
            action: "pick-up",
            expression: "neutral",
          },
          {
            fromCaptionId: "relief",
            camera: "person",
            action: "use-phone",
            expression: "happy",
          },
          {
            fromCaptionId: "pressure",
            camera: "room",
            action: "put-down",
            expression: "sad",
          },
          {
            fromCaptionId: "start",
            camera: "task",
            action: "start-work",
            expression: "determined",
          },
        ],
      };
  profile.channel.visual.editorialPack = {
    version: 1,
    allowedAssets: tech ? ["ai-agent", "tool"] : ["laptop", "phone"],
    allowedWorlds: [cinematic.world],
  };
  const plan: ChannelSemanticPlanV1 = {
    version: 1,
    kind: "channel-semantic-composition",
    title: tech ? "Inside an AI agent" : "Why starting can feel hard",
    objects: tech
      ? [
          { kind: "ai-agent", label: "Agent controller" },
          { kind: "tool", label: "Tool service" },
        ]
      : [
          { kind: "person", label: "Person" },
          { kind: "laptop", label: "Unfinished task" },
          { kind: "phone", label: "Phone" },
          { kind: "clock", label: "Time" },
        ],
    cues: source.captions.map(({ id }) => {
      const base = {
        captionId: id,
        updates: [],
        annotation: null,
        event: { kind: "none" },
      } as const;
      if (tech) {
        if (id === "example")
          return {
            ...base,
            annotation: "Goal: check whether a service is available",
            updates: [{ object: 0, state: "processing" }],
          };
        if (id === "request")
          return {
            ...base,
            event: {
              kind: "delivered",
              from: 0,
              to: 1,
              label: "Structured request",
            },
            updates: [
              { object: 0, state: "waiting" },
              { object: 1, state: "processing" },
            ],
          };
        if (id === "response")
          return {
            ...base,
            event: {
              kind: "delivered",
              from: 1,
              to: 0,
              label: "Status data, not a conclusion",
            },
            updates: [
              { object: 0, state: "processing" },
              { object: 1, state: "completed" },
            ],
          };
      } else {
        if (id === "pressure")
          return { ...base, updates: [{ object: 3, state: "waiting" }] };
        if (id === "start")
          return {
            ...base,
            updates: [
              { object: 3, state: "neutral" },
              { object: 1, state: "processing" },
            ],
          };
      }
      return { ...base, updates: [] };
    }),
  };
  const composition = compileChannelSemanticPlanV1(
    profile,
    reference,
    source,
    plan,
  );
  const motion = compileChannelSemanticChoreographyV1(composition, {
    version: 1,
    kind: "channel-semantic-choreography",
    cues: plan.cues.map(({ captionId, event }) => ({
      captionId,
      shot: event.kind === "none" ? "wide" : "event",
      focus: null,
    })),
  });
  const layout = compileChannelEditorialLayoutV1(composition, motion, {
    version: 1,
    kind: "channel-editorial-layout",
    cinematic,
    cues: plan.cues.map(({ captionId }) => ({
      captionId,
      layout: "default",
      order: [],
    })),
  });
  return {
    profile,
    reference,
    source,
    plan: composition.plan,
    presentation: "editorial-v1" as const,
    choreography: motion.track,
    layoutTrack: layout.track,
  };
}
