import { describe, expect, it, vi } from "vitest";
import { OllamaProvider } from "@framepilot/ai";
import {
  architectureArtworkForDiagram,
  effectiveScene,
  requiresArchitectureArtwork,
  StoryboardSchema,
  VideoManifestSchema,
  replaceSceneCaptions,
  compileIllustratedChoreographyV1,
  resolveTechnicalContinuity,
  TECHNICAL_ENTRANCE_VERSION,
  TECHNICAL_LIFECYCLE_VERSION,
  TECHNICAL_DISCONNECT_VERSION,
  TECHNICAL_CAUSAL_VERSION,
} from "@framepilot/schemas";
import { compileAudioTimeline } from "@framepilot/timeline";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import { splitIllustratedNarration } from "@framepilot/video/narrated-illustration-contracts";
import agent from "../../../examples/object-diagram-agent.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };
import {
  automaticallyChoreograph,
  planMeasuredChoreography,
} from "./measured-choreography.ts";
import { replaceRegeneratedScene } from "./regenerated-scene.ts";

function fixture() {
  const board = StoryboardSchema.parse({
    schemaVersion: 1,
    title: agent.title,
    themeId: "minimal-ink",
    format: { width: 1920, height: 1080, fps: 30 },
    scenes: [
      {
        id: "agent",
        type: "diagram",
        narration: "The browser sends a request to the API gateway.",
        estimatedDurationSec: 8,
        props: agent,
      },
      {
        id: "title",
        type: "typography",
        narration: "The end.",
        estimatedDurationSec: 2,
        props: { headline: "End", animation: "fade-up" },
      },
    ],
  });
  const manifest = compileAudioTimeline(
    board,
    theme,
    board.scenes.map((scene, index) => ({
      sceneId: scene.id,
      asset: {
        schemaVersion: 1,
        id: "audio-" + index,
        kind: "audio" as const,
        mimeType: "audio/wav" as const,
        durationMs: 2000,
        sha256: "a".repeat(64),
        sizeBytes: 1000,
        createdAt: "2026-12-06T09:00:00Z",
        provenance: { source: "generated" as const },
      },
      captions: [
        { id: "cue-1", startMs: 0, endMs: 1900, text: scene.narration },
      ],
      pauseAfterMs: 0,
    })),
    {
      manifestId: "manifest",
      projectId: "project",
      revisionId: "revision",
      componentVersion: "0.1.0",
      seed: 42,
    },
  );
  return { manifest, board };
}

function provider() {
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: {
            role: "assistant",
            content: JSON.stringify({
              cues: [
                {
                  type: "packet",
                  edge: "browser:api",
                  startCaptionId: "cue-1",
                  endCaptionId: "cue-1",
                },
              ],
            }),
          },
        }),
      ),
  );
  return {
    fetchImpl,
    ai: new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      fetchImpl,
    }),
  };
}

describe("worker measured choreography integration", () => {
  it("plans only eligible scenes and retains approved storyboard equality", async () => {
    const { manifest, board } = fixture();
    const { ai, fetchImpl } = provider();
    const before = structuredClone(manifest);
    const next = await planMeasuredChoreography(
      ai,
      manifest,
      new AbortController().signal,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(next.scenes.map((entry) => entry.scene)).toEqual(board.scenes);
    expect(manifest).toEqual(before);
    expect(next.scenes[1]).toEqual(before.scenes[1]);
    expect(automaticallyChoreograph(next.scenes[0]!)).toBe(false);
    expect(
      next.scenes[0]!.choreography!.objectAnimation.plan.events[0],
    ).toMatchObject({
      startFrame: 0,
      endFrame: 57,
      from: "browser",
      to: "api",
    });
    expect(validateNarratedManifest(next, "burned-in")).toEqual(next);
    const split = splitIllustratedNarration(next, "burned-in");
    expect(split.visuals.scenes[0]!.scene).toEqual(
      effectiveScene(next.scenes[0]!),
    );
    expect(split.visuals.scenes[0]!.choreography).toBeUndefined();
    expect(split.narration).toEqual(next);
  });

  it("replans only the regenerated scene against measured audio", async () => {
    const { manifest } = fixture();
    const { ai, fetchImpl } = provider();
    const signal = new AbortController().signal;
    const source = await planMeasuredChoreography(ai, manifest, signal);
    const before = structuredClone(source);
    const old = source.assets[0]!;
    if (old.kind !== "audio") throw Error("Expected audio");
    const replacement = {
      ...old,
      id: "new-audio",
      durationMs: 3000,
      sha256: "b".repeat(64),
    };
    const regenerated = replaceRegeneratedScene(
      source,
      "agent",
      replacement,
      [{ ...source.scenes[0]!.captions[0]!, endMs: 2900 }],
      "new-manifest",
      "narration",
    );
    expect(regenerated.scenes[0]!.choreography).toBeUndefined();
    const next = await planMeasuredChoreography(
      ai,
      regenerated,
      signal,
      "agent",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(next.scenes[0]!.choreography!.source.audioSha256).toBe(
      replacement.sha256,
    );
    expect(
      next.scenes[0]!.choreography!.objectAnimation.plan.events[0]!.endFrame,
    ).toBe(87);
    expect(next.scenes[1]).toEqual({ ...source.scenes[1], startFrame: 90 });
    expect(source).toEqual(before);
    expect(VideoManifestSchema.safeParse(next).success).toBe(true);
  });

  it("does not publish partial choreography after cancellation", async () => {
    const { manifest } = fixture();
    const { ai, fetchImpl } = provider();
    const controller = new AbortController();
    controller.abort();
    await expect(
      planMeasuredChoreography(ai, manifest, controller.signal),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(manifest.scenes.every((entry) => !entry.choreography)).toBe(true);
  });

  it("fails closed when inference fails without mutating input", async () => {
    const { manifest } = fixture();
    const before = structuredClone(manifest);
    const { ai, fetchImpl } = provider();
    fetchImpl.mockImplementation(async () => new Response("", { status: 500 }));
    await expect(
      planMeasuredChoreography(ai, manifest, new AbortController().signal),
    ).rejects.toThrow();
    expect(manifest).toEqual(before);
  });
});

describe("standard architecture artwork automatic route", () => {
  it.each([
    { policy: undefined, expected: "adjacent-architecture-causal-v6" },
    {
      policy: "adjacent-architecture-disconnect-v5" as const,
      expected: "adjacent-architecture-disconnect-v5",
    },
    {
      policy: "adjacent-architecture-lifecycle-v4" as const,
      expected: "adjacent-architecture-lifecycle-v4",
    },
    {
      policy: "adjacent-architecture-entrance-v3" as const,
      expected: "adjacent-architecture-entrance-v3",
    },
    {
      policy: "adjacent-architecture-topology-v2" as const,
      expected: "adjacent-architecture-topology-v2",
    },
    {
      policy: "adjacent-architecture-v1" as const,
      expected: "adjacent-architecture-v1",
    },
    { policy: false as const, expected: undefined },
  ])(
    "binds source concepts with continuity policy $expected",
    async ({ policy, expected }) => {
      const { manifest } = fixture();
      const scene = manifest.scenes[0]!.scene;
      if (scene.type !== "diagram" || !("objectVersion" in scene.props))
        throw Error("Unexpected fixture");
      scene.props = {
        ...scene.props,
        nodes: [
          { id: "browser", label: "Browser", kind: "browser" },
          { id: "api", label: "API Gateway", kind: "api" },
        ],
        groups: [],
        edges: [{ from: "browser", to: "api" }],
      };
      const before = structuredClone(manifest);
      const { ai, fetchImpl } = provider();
      const next = await planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        { technicalContinuity: policy },
      );
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(next.scenes[0]!.choreography?.continuity).toBe(expected);
      expect(next.scenes[0]!.architectureArtwork).toEqual({
        version: 2,
        nodes: [
          { nodeId: "browser", assetId: "generic:desktop" },
          { nodeId: "api", assetId: "generic:application" },
        ],
      });
      expect(next.scenes[0]!.scene).toEqual(before.scenes[0]!.scene);
      expect(manifest).toEqual(before);
    },
  );
});

describe("FP-060 live load balancer role regression", () => {
  it.each([
    {
      labels: ["Server 1", "Server 2", "Server 3"],
      animation: "flow" as const,
    },
    {
      labels: ["Unhealthy Server", "Healthy Server"],
      animation: "reveal" as const,
    },
  ])(
    "binds observed generated backend roles: $labels",
    async ({ labels, animation }) => {
      const { manifest } = fixture();
      const scene = manifest.scenes[0]!.scene;
      if (scene.type !== "diagram" || !("objectVersion" in scene.props))
        throw Error("Unexpected fixture");
      scene.props = {
        objectVersion: 1,
        title: "Load balancer",
        layout: "vertical",
        animation,
        groups: [],
        nodes: [
          { id: "lb_node", label: "Load Balancer", kind: "api" },
          ...labels.map((label, index) => ({
            id: "srv_" + (index + 1),
            label,
            kind: "server" as const,
          })),
        ],
        edges: labels.map((_, index) => ({
          from: "lb_node",
          to: "srv_" + (index + 1),
        })),
      };
      scene.narration =
        animation === "flow"
          ? "The load balancer sends a health check to Server 1."
          : "Mark the unhealthy server as failed.";
      manifest.scenes[0]!.captions[0]!.text = scene.narration;
      expect(requiresArchitectureArtwork(scene.props)).toBe(true);
      expect(architectureArtworkForDiagram(scene.props, 1)).toBeUndefined();
      const before = structuredClone(manifest);
      const { ai, fetchImpl } = provider();
      fetchImpl.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              model: "gemma4:12b",
              done: true,
              done_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify({
                  cues: [
                    animation === "flow"
                      ? {
                          type: "packet",
                          edge: "lb_node:srv_1",
                          startCaptionId: "cue-1",
                          endCaptionId: "cue-1",
                        }
                      : {
                          type: "state",
                          nodeId: "srv_1",
                          status: "failed",
                          startCaptionId: "cue-1",
                          endCaptionId: "cue-1",
                        },
                  ],
                }),
              },
            }),
          ),
      );
      const next = await planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
      );
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(next.scenes[0]!.architectureArtwork).toEqual({
        version: 2,
        nodes: [
          { nodeId: "lb_node", assetId: "generic:application" },
          ...labels.map((_, index) => ({
            nodeId: "srv_" + (index + 1),
            assetId: "generic:server",
          })),
        ],
      });
      expect(next.scenes[0]!.choreography).toBeDefined();
      expect(next.scenes.map((entry) => entry.scene)).toEqual(
        before.scenes.map((entry) => entry.scene),
      );
      expect(validateNarratedManifest(next, "burned-in")).toEqual(next);
      expect(manifest).toEqual(before);
    },
  );

  it("does not invent artwork for unsupported vendor or mismatched role", async () => {
    const { manifest } = fixture();
    const scene = manifest.scenes[0]!.scene;
    if (scene.type !== "diagram" || !("objectVersion" in scene.props))
      throw Error("Unexpected fixture");
    const props = {
      ...scene.props,
      groups: [],
      nodes: [
        {
          id: "lb",
          label: "Unknown vendor load balancer",
          kind: "api" as const,
        },
        { id: "srv", label: "Server 1", kind: "server" as const },
      ],
      edges: [{ from: "lb", to: "srv" }],
    };
    expect(architectureArtworkForDiagram(props, 2)).toBeUndefined();
    scene.props = props;
    const { ai, fetchImpl } = provider();
    await expect(
      planMeasuredChoreography(ai, manifest, new AbortController().signal),
    ).rejects.toMatchObject({
      code: "UNSUPPORTED_ARCHITECTURE_ARTWORK",
      sceneId: scene.id,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    props.nodes[0] = { id: "lb", label: "Load Balancer", kind: "api" };
    expect(
      architectureArtworkForDiagram(
        {
          ...props,
          nodes: [
            props.nodes[0]!,
            { id: "srv", label: "Server 1", kind: "database" },
          ],
        },
        2,
      ),
    ).toBeUndefined();
  });
});

describe("automatic compact motion integration", () => {
  it("emits scene-level progress and binds the compact plan without changing the source", async () => {
    const { manifest } = fixture();
    const before = structuredClone(manifest);
    const { ai, fetchImpl } = provider();
    const onScene = vi.fn();
    const next = await planMeasuredChoreography(
      ai,
      manifest,
      new AbortController().signal,
      undefined,
      { compactLocal: true, onScene },
    );
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.think).toBe(false);
    expect(body.options.num_predict).toBe(1024);
    expect(body.options.num_ctx).toBe(8192);
    expect(next.scenes[0]!.choreography?.promptVersion).toContain(
      "/compact-local-v1",
    );
    expect(
      onScene.mock.calls.map(([event]) => [event.sceneId, event.status]),
    ).toEqual([
      ["agent", "started"],
      ["agent", "completed"],
    ]);
    expect(manifest).toEqual(before);
  });
  it.each([{ compactLocal: true }, { executionDirector: true }])(
    "preserves the scene and error code without retrying an unknown inference completion (%j)",
    async (options) => {
      const { manifest } = fixture();
      const before = structuredClone(manifest);
      const { ai, fetchImpl } = provider();
      fetchImpl.mockImplementation(
        async () => new Response("", { status: 500 }),
      );
      await expect(
        planMeasuredChoreography(
          ai,
          manifest,
          new AbortController().signal,
          undefined,
          options,
        ),
      ).rejects.toMatchObject({
        name: "AutomaticChoreographyError",
        code: "HTTP_ERROR",
        sceneId: "agent",
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(manifest).toEqual(before);
    },
  );
  it("stops a Detailed execution-director scene after its two invalid proposals", async () => {
    const { manifest } = fixture();
    const before = structuredClone(manifest);
    const { ai, fetchImpl } = provider();
    fetchImpl.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            model: "gemma4:12b",
            done: true,
            done_reason: "stop",
            message: {
              role: "assistant",
              content: JSON.stringify({ cues: [] }),
            },
          }),
        ),
    );
    const onScene = vi.fn();
    await expect(
      planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        { executionDirector: true, onScene },
      ),
    ).rejects.toMatchObject({
      name: "AutomaticChoreographyError",
      code: "SCHEMA_INVALID",
      sceneId: "agent",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onScene.mock.calls[0]?.[0]).toMatchObject({
      executionDecision: "ineligible",
      detail: "UNSUPPORTED_EXECUTION_ROSTER",
    });
    expect(manifest).toEqual(before);
  });
});

describe("measured reusable illustration motion", () => {
  describe("creator-authored illustrated motion", () => {
    function authoredFixture() {
      const manifest = illustratedFixture();
      const entry = manifest.scenes[0]!;

      if (entry.scene.type !== "illustrated-composition")
        throw new Error("Expected illustrated fixture.");

      const character = {
        id: "alex",
        kind: "person" as const,
        label: "Alex",
        appearance: {
          kind: "person" as const,
          expression: "neutral" as const,
          pose: "neutral" as const,
        },
      };

      const caption = entry.captions[0]!;

      return VideoManifestSchema.parse({
        ...manifest,
        durationInFrames: entry.durationInFrames,
        scenes: [
          {
            ...entry,
            illustratedMotion: undefined,
            scene: {
              ...entry.scene,
              props: {
                version: 1,
                packVersion: 1,
                title: "Thinking",
                layout: "character-story",
                objects: [character],
                relationships: [],
                storybook: {
                  version: 1,
                  setting: "paper",
                  composition: "solo",
                },
                authoredCharacterActions: {
                  version: 1,
                  actions: [
                    {
                      id: "authored-reaction-1",
                      objectId: character.id,
                      phrase: caption.text,
                      expression: "confused",
                      pose: "thinking",
                    },
                  ],
                },
              },
            },
          },
        ],
      });
    }

    it("compiles approved reactions without an AI call", async () => {
      const manifest = authoredFixture();
      const before = structuredClone(manifest);
      const { ai, fetchImpl } = illustratedProvider({ cues: [] });

      const result = await planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        {
          authoredOnly: true,
          authoredMixedCompositions: true,
        },
      );

      expect(fetchImpl).not.toHaveBeenCalled();
      expect(manifest).toEqual(before);

      const binding = result.scenes[0]!.illustratedMotion!;

      expect(binding.origin).toBe("creator");
      expect(binding.promptVersion).toBe("authored-character-actions-v1");
      expect(binding).not.toHaveProperty("model");
      expect(binding.source.cues).toHaveLength(1);
      expect(result.scenes[0]!.scene).toEqual(before.scenes[0]!.scene);

      expect(
        compileIllustratedChoreographyV1(binding.source).events,
      ).toHaveLength(1);

      expect(VideoManifestSchema.safeParse(result).success).toBe(true);
    });

    it("rejects modified authored cue identities", async () => {
      const manifest = authoredFixture();
      const { ai, fetchImpl } = illustratedProvider({ cues: [] });

      const result = await planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        {
          authoredOnly: true,
          authoredMixedCompositions: true,
        },
      );

      const changed = structuredClone(result);

      changed.scenes[0]!.illustratedMotion!.source.cues[0]!.id =
        "modified-reaction";

      expect(VideoManifestSchema.safeParse(changed).success).toBe(false);

      expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("rejects changed measured captions", async () => {
      const manifest = authoredFixture();
      const { ai, fetchImpl } = illustratedProvider({ cues: [] });

      const result = await planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        {
          authoredOnly: true,
          authoredMixedCompositions: true,
        },
      );

      const changed = structuredClone(result);
      changed.scenes[0]!.captions[0]!.text =
        "Unapproved replacement narration.";

      expect(VideoManifestSchema.safeParse(changed).success).toBe(false);

      expect(fetchImpl).not.toHaveBeenCalled();
    });
  });

  function illustratedFixture() {
    const { manifest } = fixture();
    const entry = manifest.scenes[0]!;
    entry.scene = {
      id: entry.scene.id,
      type: "illustrated-composition",
      narration: "The person thinks, then feels relief.",
      estimatedDurationSec: entry.scene.estimatedDurationSec,
      props: {
        version: 1,
        packVersion: 1,
        title: "Thinking and relief",
        layout: "character-story",
        objects: [
          { id: "person", kind: "person", label: "Person" },
          { id: "clock", kind: "clock", label: "Time" },
        ],
        relationships: [{ from: "person", to: "clock" }],
      },
    };
    entry.captions = [
      { id: "cue-1", startMs: 0, endMs: 1000, text: "The person thinks," },
      { id: "cue-2", startMs: 1000, endMs: 1900, text: "then feels relief." },
    ];
    return VideoManifestSchema.parse(manifest);
  }

  const cues = [
    {
      type: "appearance",
      objectId: "person",
      startCaptionId: "cue-1",
      endCaptionId: "cue-1",
      appearance: { kind: "person", expression: "neutral", pose: "thinking" },
    },
    {
      type: "appearance",
      objectId: "person",
      startCaptionId: "cue-2",
      endCaptionId: "cue-2",
      appearance: { kind: "person", expression: "happy", pose: "neutral" },
    },
  ];

  function illustratedProvider(...answers: unknown[]) {
    const { ai, fetchImpl } = provider();
    for (const answer of answers)
      fetchImpl.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: "gemma4:12b",
            done: true,
            done_reason: "stop",
            message: { role: "assistant", content: JSON.stringify(answer) },
          }),
        ),
      );
    return { ai, fetchImpl };
  }

  it.each([false, true])(
    "plans measured illustration in both modes (automatic=%s)",
    async (compactLocal) => {
      const manifest = illustratedFixture();
      const before = structuredClone(manifest);
      const { ai, fetchImpl } = illustratedProvider({ cues });
      const result = await planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        { compactLocal },
      );
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
      expect(body.think).toBe(false);
      expect(body.options.num_ctx).toBe(8192);
      expect(body.options.num_predict).toBe(1024);
      expect(result.scenes.map((e) => e.scene)).toEqual(
        before.scenes.map((e) => e.scene),
      );
      expect(result.scenes[1]).toEqual(before.scenes[1]);
      expect(manifest).toEqual(before);
      const binding = result.scenes[0]!.illustratedMotion!;
      expect(binding.origin).toBe("ai");

      if (binding.origin !== "ai")
        throw new Error("Expected AI-generated illustrated motion.");

      expect(binding.model).toBe("gemma4:12b");
      expect(binding.continuity).toBe("adjacent-identical-roster-v1");
      expect(
        compileIllustratedChoreographyV1(binding.source).events.map((e) => [
          e.startFrame,
          e.endFrame,
        ]),
      ).toEqual([
        [0, 30],
        [30, 57],
      ]);
      expect(automaticallyChoreograph(result.scenes[0]!)).toBe(false);
      expect(validateNarratedManifest(result, "burned-in")).toEqual(result);
      const split = splitIllustratedNarration(result, "burned-in");
      expect(split.visuals.scenes[0]!.illustratedMotion).toBeUndefined();
      expect(split.narration.scenes[0]!.illustratedMotion).toEqual(binding);
      const invalid = structuredClone(result);
      invalid.scenes[0]!.illustratedMotion!.source.audioSha256 = "b".repeat(64);
      expect(VideoManifestSchema.safeParse(invalid).success).toBe(false);
      const changed = structuredClone(result);
      changed.scenes[0]!.captions[0]!.text = "Changed.";
      expect(VideoManifestSchema.safeParse(changed).success).toBe(false);
    },
  );

  it("repairs invalid object appearance, then stops at the bounded limit", async () => {
    const manifest = illustratedFixture();
    const bad = {
      cues: [{ ...cues[0], appearance: { kind: "server", state: "error" } }],
    };
    const { ai, fetchImpl } = illustratedProvider(bad, { cues });
    const result = await planMeasuredChoreography(
      ai,
      manifest,
      new AbortController().signal,
    );
    expect(result.scenes[0]!.illustratedMotion).toBeDefined();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const failure = illustratedProvider(bad, bad);
    await expect(
      planMeasuredChoreography(
        failure.ai,
        manifest,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({
      name: "AutomaticChoreographyError",
      code: "SCHEMA_INVALID",
      sceneId: "agent",
    });
    expect(failure.fetchImpl).toHaveBeenCalledTimes(2);
    expect(manifest.scenes[0]!.illustratedMotion).toBeUndefined();
  });

  it("rebinds timing-only edits and requires replanning after text or audio changes", async () => {
    const manifest = illustratedFixture();
    const { ai } = illustratedProvider({ cues }, { cues });
    const signal = new AbortController().signal;
    const result = await planMeasuredChoreography(ai, manifest, signal);
    const entry = result.scenes[0]!;
    const changed = entry.captions.map((cue, i) =>
      i === 0 ? { ...cue, endMs: 900 } : cue,
    );
    const edit = {
      expectedManifestId: result.id,
      sceneId: entry.scene.id,
      captions: changed,
    };
    const retimed = replaceSceneCaptions(result, edit, "retimed");
    expect(retimed.scenes[0]!.illustratedMotion!.source.captions).toEqual(
      changed,
    );
    expect(() =>
      replaceSceneCaptions(
        result,
        {
          ...edit,
          captions: changed.map((cue) => ({ ...cue, text: "Changed" })),
        },
        "bad",
      ),
    ).toThrow("Illustrated motion");
    const audio = result.assets[0]!;
    if (audio.kind !== "audio") throw Error("Expected audio");
    const regenerated = replaceRegeneratedScene(
      result,
      entry.scene.id,
      { ...audio, id: "new-audio", sha256: "b".repeat(64) },
      changed,
      "regenerated",
      "narration",
    );
    expect(regenerated.scenes[0]!.illustratedMotion).toBeUndefined();
    const replanned = await planMeasuredChoreography(
      ai,
      regenerated,
      signal,
      entry.scene.id,
    );
    expect(replanned.scenes[0]!.illustratedMotion!.source.audioAssetId).toBe(
      "new-audio",
    );
    expect(replanned.scenes[1]).toEqual(result.scenes[1]);
  });
});

describe("Measured topology production", () => {
  it.each([
    TECHNICAL_ENTRANCE_VERSION,
    TECHNICAL_LIFECYCLE_VERSION,
    TECHNICAL_DISCONNECT_VERSION,
    TECHNICAL_CAUSAL_VERSION,
  ])(
    "plans a scale-out in order and preserves the following entrance during regeneration: %s",
    async (policy) => {
      const { manifest } = fixture();
      const first = manifest.scenes[0]!;
      const second = manifest.scenes[1]!;
      if (
        first.scene.type !== "diagram" ||
        !("objectVersion" in first.scene.props)
      )
        throw Error("Unexpected fixture");
      first.scene.props = {
        objectVersion: 1,
        title: "Load balancer",
        layout: "horizontal",
        animation: "flow",
        nodes: [
          { id: "lb", label: "Load Balancer", kind: "api" },
          { id: "srv1", label: "Server 1", kind: "server" },
        ],
        edges: [{ from: "lb", to: "srv1" }],
        groups: [],
      };
      first.scene.narration = "Server 1 fails.";
      first.captions[0]!.text = first.scene.narration;
      second.scene = {
        ...first.scene,
        id: second.scene.id,
        narration: "Server 2 is added and receives a request.",
        props: {
          ...first.scene.props,
          nodes: [
            ...first.scene.props.nodes,
            { id: "srv2", label: "Server 2", kind: "server" },
          ],
          edges: [...first.scene.props.edges, { from: "lb", to: "srv2" }],
        },
      };
      second.captions[0]!.text = second.scene.narration;
      const source = VideoManifestSchema.parse(manifest);
      const before = structuredClone(source);
      const { ai, fetchImpl } = provider();
      const anchor = { startCaptionId: "cue-1", endCaptionId: "cue-1" };
      const failure = {
        ...anchor,
        type: "state",
        nodeId: "srv1",
        status: "failed",
      };
      const enter = { ...anchor, type: "enter", nodeId: "srv2" };
      const transfer = { ...anchor, type: "packet", edge: "lb:srv2" };
      function reply(cues: unknown[]) {
        return new Response(
          JSON.stringify({
            model: "gemma4:12b",
            done: true,
            done_reason: "stop",
            message: { role: "assistant", content: JSON.stringify({ cues }) },
          }),
        );
      }
      fetchImpl
        .mockResolvedValueOnce(reply([failure]))
        .mockResolvedValueOnce(reply([enter, transfer]));
      const signal = new AbortController().signal;
      const bound = await planMeasuredChoreography(
        ai,
        source,
        signal,
        undefined,
        { compactLocal: true, technicalContinuity: policy },
      );
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(
        bound.scenes.map((entry) => entry.choreography?.continuity),
      ).toEqual([policy, policy]);
      expect(
        bound.scenes[1]!.choreography!.objectAnimation.plan.events.map(
          (event) => event.type,
        ),
      ).toEqual(["enter", "packet"]);
      expect(
        resolveTechnicalContinuity(bound.scenes).starts.get(second.scene.id),
      ).toEqual([{ nodeId: "srv1", status: "failed" }]);
      expect(bound.scenes.map((entry) => entry.scene)).toEqual(
        before.scenes.map((entry) => entry.scene),
      );
      expect(source).toEqual(before);
      const old = bound.assets[0]!;
      if (old.kind !== "audio") throw Error("Expected audio");
      const replacement = {
        ...old,
        id: "regen-audio",
        durationMs: 2300,
        sha256: "b".repeat(64),
      };
      const regenerated = replaceRegeneratedScene(
        bound,
        first.scene.id,
        replacement,
        [{ ...bound.scenes[0]!.captions[0]!, endMs: 2200 }],
        "regenerated",
        "narration",
      );
      fetchImpl.mockResolvedValueOnce(reply([failure]));
      const next = await planMeasuredChoreography(
        ai,
        regenerated,
        signal,
        first.scene.id,
        {
          technicalContinuity: bound.scenes[0]!.choreography!.continuity,
        },
      );
      expect(fetchImpl).toHaveBeenCalledTimes(3);
      expect(next.scenes[1]).toEqual({ ...bound.scenes[1], startFrame: 69 });
      expect(
        resolveTechnicalContinuity(next.scenes).starts.get(second.scene.id),
      ).toEqual([{ nodeId: "srv1", status: "failed" }]);
      expect(validateNarratedManifest(next, "burned-in")).toEqual(next);
    },
  );
});

describe("V4 automatic departure lookahead", () => {
  it("plans a narrated scale-in before the next artwork binding and preserves it through regeneration", async () => {
    const { manifest } = fixture();
    const first = manifest.scenes[0]!;
    const second = manifest.scenes[1]!;
    if (
      first.scene.type !== "diagram" ||
      !("objectVersion" in first.scene.props)
    )
      throw Error("Unexpected fixture");
    first.scene.props = {
      objectVersion: 1,
      title: "Load balancer",
      layout: "horizontal",
      animation: "flow",
      nodes: [
        { id: "lb", label: "Load Balancer", kind: "api" },
        { id: "srv1", label: "Server 1", kind: "server" },
        { id: "srv2", label: "Server 2", kind: "server" },
      ],
      edges: [
        { from: "lb", to: "srv1" },
        { from: "lb", to: "srv2" },
      ],
      groups: [],
    };
    first.scene.narration = "Server 1 fails and is removed.";
    first.captions[0]!.text = first.scene.narration;
    second.scene = {
      ...first.scene,
      id: second.scene.id,
      narration: "The load balancer forwards a request to Server 2.",
      props: {
        ...first.scene.props,
        nodes: first.scene.props.nodes.filter((node) => node.id !== "srv1"),
        edges: first.scene.props.edges.filter((edge) => edge.to !== "srv1"),
      },
    };
    second.captions[0]!.text = second.scene.narration;
    const source = VideoManifestSchema.parse(manifest);
    const before = structuredClone(source);
    const { ai, fetchImpl } = provider();
    const anchor = { startCaptionId: "cue-1", endCaptionId: "cue-1" };
    const failure = {
      ...anchor,
      type: "state",
      nodeId: "srv1",
      status: "failed",
    };
    const exit = { ...anchor, type: "exit", nodeId: "srv1" };
    const transfer = { ...anchor, type: "packet", edge: "lb:srv2" };
    function reply(cues: unknown[]) {
      return new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify({ cues }) },
        }),
      );
    }
    fetchImpl
      .mockResolvedValueOnce(reply([failure, exit]))
      .mockResolvedValueOnce(reply([transfer]));
    const signal = new AbortController().signal;
    const bound = await planMeasuredChoreography(
      ai,
      source,
      signal,
      undefined,
      { technicalContinuity: TECHNICAL_LIFECYCLE_VERSION },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bound.scenes.map((entry) => entry.choreography?.continuity)).toEqual(
      [TECHNICAL_LIFECYCLE_VERSION, TECHNICAL_LIFECYCLE_VERSION],
    );
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).allowedExits).toEqual(["srv1"]);
    expect(
      bound.scenes[0]!.choreography!.objectAnimation.plan.events.map(
        (event) => event.type,
      ),
    ).toEqual(["state", "exit"]);
    expect(
      resolveTechnicalContinuity(bound.scenes).starts.get(second.scene.id),
    ).toEqual([]);
    expect(bound.scenes.map((entry) => entry.scene)).toEqual(
      before.scenes.map((entry) => entry.scene),
    );
    expect(source).toEqual(before);
    const old = bound.assets[0]!;
    if (old.kind !== "audio") throw Error("Expected audio");
    const replacement = {
      ...old,
      id: "regen-audio",
      durationMs: 2300,
      sha256: "b".repeat(64),
    };
    const regenerated = replaceRegeneratedScene(
      bound,
      first.scene.id,
      replacement,
      [{ ...bound.scenes[0]!.captions[0]!, endMs: 2200 }],
      "regenerated",
      "narration",
    );
    fetchImpl.mockResolvedValueOnce(reply([failure, exit]));
    const next = await planMeasuredChoreography(
      ai,
      regenerated,
      signal,
      first.scene.id,
      {
        technicalContinuity: bound.scenes[0]!.choreography!.continuity,
      },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(next.scenes[1]).toEqual({ ...bound.scenes[1], startFrame: 69 });
    expect(
      next.scenes[0]!.choreography!.objectAnimation.plan.events[1]!.endFrame,
    ).toBe(66);
    expect(validateNarratedManifest(next, "burned-in")).toEqual(next);
  });
});

describe("V6 automatic directed route disconnection", () => {
  it("plans a disconnect before the future artwork is bound and preserves it on regeneration", async () => {
    const { manifest } = fixture();
    const first = manifest.scenes[0]!;
    const second = manifest.scenes[1]!;
    if (
      first.scene.type !== "diagram" ||
      !("objectVersion" in first.scene.props)
    )
      throw Error("Unexpected fixture");
    first.scene.props = {
      objectVersion: 1,
      title: "Load balancer",
      layout: "horizontal",
      animation: "flow",
      nodes: [
        { id: "lb", label: "Load Balancer", kind: "api" },
        { id: "srv1", label: "Server 1", kind: "server" },
        { id: "srv2", label: "Server 2", kind: "server" },
      ],
      edges: [
        { from: "lb", to: "srv1" },
        { from: "lb", to: "srv2" },
      ],
      groups: [],
    };
    first.scene.narration =
      "Forward the final request to Server 1 and disconnect that route.";
    first.captions[0]!.text = first.scene.narration;
    second.scene = {
      ...first.scene,
      id: second.scene.id,
      narration: "Forward a request to Server 2 instead.",
      props: {
        ...first.scene.props,
        edges: first.scene.props.edges.filter((edge) => edge.to !== "srv1"),
      },
    };
    second.captions[0]!.text = second.scene.narration;
    const source = VideoManifestSchema.parse(manifest);
    const before = structuredClone(source);
    const { ai, fetchImpl } = provider();
    const anchor = { startCaptionId: "cue-1", endCaptionId: "cue-1" };
    const transfer = { ...anchor, type: "packet", edge: "lb:srv1" };
    const disconnect = { ...anchor, type: "disconnect", edge: "lb:srv1" };
    const nextTransfer = { ...anchor, type: "packet", edge: "lb:srv2" };
    function reply(cues: unknown[]) {
      return new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify({ cues }) },
        }),
      );
    }
    fetchImpl
      .mockResolvedValueOnce(reply([transfer, disconnect]))
      .mockResolvedValueOnce(reply([nextTransfer]));
    const signal = new AbortController().signal;
    const bound = await planMeasuredChoreography(ai, source, signal);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bound.scenes.map((entry) => entry.choreography?.continuity)).toEqual(
      [TECHNICAL_CAUSAL_VERSION, TECHNICAL_CAUSAL_VERSION],
    );
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content)).toMatchObject({
      allowedDisconnects: ["lb:srv1"],
      allowedExits: [],
    });
    expect(
      bound.scenes[0]!.choreography!.objectAnimation.plan.events.map(
        (event) => event.type,
      ),
    ).toEqual(["packet", "disconnect"]);
    expect(bound.scenes.map((entry) => entry.scene)).toEqual(
      before.scenes.map((entry) => entry.scene),
    );
    expect(source).toEqual(before);
    const old = bound.assets[0]!;
    if (old.kind !== "audio") throw Error("Expected audio");
    const replacement = {
      ...old,
      id: "regen-audio",
      durationMs: 2300,
      sha256: "b".repeat(64),
    };
    const regenerated = replaceRegeneratedScene(
      bound,
      first.scene.id,
      replacement,
      [{ ...bound.scenes[0]!.captions[0]!, endMs: 2200 }],
      "regenerated",
      "narration",
    );
    fetchImpl.mockResolvedValueOnce(reply([transfer, disconnect]));
    const next = await planMeasuredChoreography(
      ai,
      regenerated,
      signal,
      first.scene.id,
      {
        technicalContinuity: bound.scenes[0]!.choreography!.continuity,
      },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(next.scenes[1]).toEqual({ ...bound.scenes[1], startFrame: 69 });
    expect(
      next.scenes[0]!.choreography!.objectAnimation.plan.events[1]!.endFrame,
    ).toBe(66);
    expect(validateNarratedManifest(next, "burned-in")).toEqual(next);
  });
});

describe("V6 automatic causal recovery", () => {
  it("carries a completed attempt into the next scene without implying success", async () => {
    const { manifest } = fixture();
    const first = manifest.scenes[0]!;
    const second = manifest.scenes[1]!;
    if (
      first.scene.type !== "diagram" ||
      !("objectVersion" in first.scene.props)
    )
      throw Error("Unexpected fixture");
    first.scene.props = {
      objectVersion: 1,
      title: "Recovery",
      layout: "horizontal",
      animation: "flow",
      nodes: [
        { id: "gate", label: "API Gateway", kind: "api" },
        { id: "service", label: "Inventory Service", kind: "server" },
      ],
      edges: [{ from: "gate", to: "service" }],
      groups: [],
    };
    first.scene.narration =
      "The gateway enters a trial and sends a limited probe.";
    first.captions[0]!.text = first.scene.narration;
    second.scene = {
      ...first.scene,
      id: second.scene.id,
      narration: "The trial succeeds. Ordinary traffic resumes.",
    };
    second.captions[0]!.text = second.scene.narration;
    const source = VideoManifestSchema.parse(manifest);
    const before = structuredClone(source);
    const { ai, fetchImpl } = provider();
    const anchor = { startCaptionId: "cue-1", endCaptionId: "cue-1" };
    const trial = { ...anchor, type: "state", nodeId: "gate", status: "trial" };
    const probe = { ...anchor, type: "probe", edge: "gate:service" };
    const result = { ...trial, status: "succeeded" };
    const transfer = { ...anchor, type: "packet", edge: "gate:service" };
    function reply(cues: unknown[]) {
      return new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify({ cues }) },
        }),
      );
    }
    fetchImpl
      .mockResolvedValueOnce(reply([trial, probe]))
      .mockResolvedValueOnce(reply([result, transfer]));
    const signal = new AbortController().signal;
    const bound = await planMeasuredChoreography(ai, source, signal);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bound.scenes.map((entry) => entry.choreography?.continuity)).toEqual(
      [TECHNICAL_CAUSAL_VERSION, TECHNICAL_CAUSAL_VERSION],
    );
    const proof = [{ nodeId: "gate", status: "trial", probeCompleted: true }];
    expect(
      resolveTechnicalContinuity(bound.scenes).starts.get(second.scene.id),
    ).toEqual(proof);
    const body = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).inheritedStates).toEqual(proof);
    expect(resolveTechnicalContinuity(bound.scenes).previous?.states).toEqual([
      { nodeId: "gate", status: "succeeded" },
    ]);
    expect(source).toEqual(before);
    const old = bound.assets[0]!;
    if (old.kind !== "audio") throw Error("Expected audio");
    const replacement = {
      ...old,
      id: "regen-audio",
      durationMs: 2300,
      sha256: "b".repeat(64),
    };
    const regenerated = replaceRegeneratedScene(
      bound,
      first.scene.id,
      replacement,
      [{ ...bound.scenes[0]!.captions[0]!, endMs: 2200 }],
      "regenerated",
      "narration",
    );
    fetchImpl.mockResolvedValueOnce(reply([trial, probe]));
    const next = await planMeasuredChoreography(
      ai,
      regenerated,
      signal,
      first.scene.id,
      {
        technicalContinuity: TECHNICAL_CAUSAL_VERSION,
      },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(
      resolveTechnicalContinuity(next.scenes).starts.get(second.scene.id),
    ).toEqual(proof);
    expect(next.scenes[1]).toEqual({ ...bound.scenes[1], startFrame: 69 });
    expect(validateNarratedManifest(next, "burned-in")).toEqual(next);
  });
});

it("rejects an unsupported technical scene before any model request", async () => {
  const { manifest } = fixture();
  const { ai, fetchImpl } = provider();
  const first = manifest.scenes[0]!;
  if (first.scene.type !== "diagram") throw Error("Unexpected fixture");
  first.scene.props = {
    objectVersion: 1,
    title: "Architecture",
    layout: "horizontal",
    animation: "reveal",
    nodes: [
      { id: "browser", label: "Browser", kind: "browser" },
      { id: "api", label: "API Gateway", kind: "api" },
    ],
    groups: [],
    edges: [{ from: "browser", to: "api" }],
  };
  const before = structuredClone(manifest);
  await expect(
    planMeasuredChoreography(
      ai,
      VideoManifestSchema.parse(manifest),
      new AbortController().signal,
      undefined,
      { requireStandardArtwork: true },
    ),
  ).rejects.toMatchObject({
    code: "UNSUPPORTED_ARCHITECTURE_ARTWORK",
    sceneId: "title",
  });
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(manifest).toEqual(before);
});

it("binds real artwork even for reveal scenes under the required catalog policy", async () => {
  const { manifest } = fixture();
  const first = manifest.scenes[0]!;
  const second = manifest.scenes[1]!;
  if (first.scene.type !== "diagram") throw Error("Unexpected fixture");
  first.scene.props = {
    objectVersion: 1,
    title: "Architecture",
    layout: "horizontal",
    animation: "reveal",
    nodes: [
      { id: "browser", label: "Browser", kind: "browser" },
      { id: "api", label: "API Gateway", kind: "api" },
    ],
    groups: [],
    edges: [{ from: "browser", to: "api" }],
  };
  second.scene = {
    ...first.scene,
    id: second.scene.id,
    narration: "The browser sends another request to the API gateway.",
  };
  second.captions[0]!.text = second.scene.narration;
  const source = VideoManifestSchema.parse(manifest);
  const { ai, fetchImpl } = provider();
  const next = await planMeasuredChoreography(
    ai,
    source,
    new AbortController().signal,
    undefined,
    { requireStandardArtwork: true },
  );
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(
    next.scenes.map((entry) =>
      entry.architectureArtwork?.nodes.map((node) => node.assetId),
    ),
  ).toEqual([
    ["generic:desktop", "generic:application"],
    ["generic:desktop", "generic:application"],
  ]);
  expect(next.scenes.map((entry) => entry.scene)).toEqual(
    source.scenes.map((entry) => entry.scene),
  );
});

describe("worker conceptual intent", () => {
  it("does not inherit operational state even when the ordinary technical continuity default is enabled", async () => {
    const { manifest } = fixture();
    const entry = manifest.scenes[0]!;
    if (
      entry.scene.type !== "diagram" ||
      !("objectVersion" in entry.scene.props)
    )
      throw Error("Expected diagram");
    entry.scene.visualIntent = "conceptual-v1";
    entry.scene.props = {
      objectVersion: 1,
      title: "Conceptual architecture",
      layout: "horizontal",
      animation: "reveal",
      nodes: [
        { id: "browser", label: "Browser", kind: "browser" },
        { id: "api", label: "API Gateway", kind: "api" },
      ],
      groups: [],
      edges: [{ from: "browser", to: "api" }],
    };
    const source = VideoManifestSchema.parse(manifest);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: {
            role: "assistant",
            content: JSON.stringify({
              cues: [
                {
                  type: "highlight",
                  nodeId: entry.scene.props.nodes[0]!.id,
                  startCaptionId: "cue-1",
                  endCaptionId: "cue-1",
                },
              ],
            }),
          },
        }),
      ),
    );
    const provider = new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      fetchImpl,
    });
    const result = await planMeasuredChoreography(
      provider,
      source,
      new AbortController().signal,
      entry.scene.id,
      { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.scenes[0]!.choreography?.continuity).toBeUndefined();
    expect(
      result.scenes[0]!.choreography?.objectAnimation.plan.events.map(
        (event) => event.type,
      ),
    ).toEqual(["highlight"]);
  });
});
