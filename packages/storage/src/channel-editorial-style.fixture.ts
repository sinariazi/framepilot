import {
  ChannelEditorialStyleV1Schema,
  type StoredCreatorChannelV1,
} from "@framepilot/schemas";

// Test-only fixture, not an actual channel style or editorial approval.
export function editorialStyleFixture(channel: StoredCreatorChannelV1, version = 1) {
  return ChannelEditorialStyleV1Schema.parse({
    schemaVersion: 1,
    channelId: channel.channel.id,
    channelEditVersion: channel.editVersion,
    version,
    reviewStatus: "approved",
    identity: { audience: "Test audience", positioning: "Original technical explainers",
      promise: "Explain one mechanism", topics: ["Systems"], exclusions: [],
      language: "en", factualStandard: "Primary source verification" },
    storytelling: { tone: "Clear", hook: "Start with a problem", structure: "Cause and effect",
      pacing: "Measured speech", narrationStyle: "Original explanatory script",
      narration: { voiceId: "af_sarah", speed: 1 },
      shortForm: "One mechanism", longForm: "Chapter progression", endings: "Resolve opening", avoid: [] },
    artDirection: { visualLanguage: "Original semantic illustrations", composition: "Readable layouts",
      environments: "System workspace", camera: "Purposeful framing", typography: "Legible",
      colorAndLighting: "Selected theme", recurringObjects: ["Message"], variation: "Change visual treatment when needed", avoid: [] },
    characters: [], characterPolicy: "No characters in this fixture",
    motion: { timing: "Measured caption anchors", transitions: "Cut", cameraMotion: "None",
      objectActions: "Existing supported actions", emotionalOrTechnicalStates: "Explicit states", avoid: [] },
    artwork: { selectionPolicy: "Exact reviewed asset identifiers", roles: [], forbidden: [],
      rightsPolicy: "Technical availability is not publication approval" },
    sound: { voice: "Saved voice", music: "None", effects: "None", mix: "Clear narration", captions: "Measured" },
    packaging: { titles: "Accurate", thumbnails: "Original", descriptions: "Sources", branding: "Consistent" },
    references: [{ source: "original-direction", locator: "fixture", title: "Test direction",
      observations: [{ location: "fixture", observation: "Original concept", adapt: "Use clear original staging" }],
      doNotCopy: "No copied assets" }],
    themeStyles: channel.channel.themes.map((reference) => ({
      reference, description: "Use exact saved theme", variations: "Keep editorial identity", restrictions: [],
    })),
    qualityGates: ["No unsupported visuals"], capabilityGaps: [],
  });
}
