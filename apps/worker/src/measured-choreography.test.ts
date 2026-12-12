import { describe, expect, it, vi } from "vitest";
import { OllamaProvider } from "@framepilot/ai";
import {
  architectureArtworkForDiagram,
  effectiveScene,
  requiresArchitectureArtwork,
  StoryboardSchema,
  VideoManifestSchema,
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
  it("binds the existing generic source concepts before caption planning", async () => {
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
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(next.scenes[0]!.architectureArtwork).toEqual({
      version: 2,
      nodes: [
        { nodeId: "browser", assetId: "generic:desktop" },
        { nodeId: "api", assetId: "generic:application" },
      ],
    });
    expect(next.scenes[0]!.scene).toEqual(before.scenes[0]!.scene);
    expect(manifest).toEqual(before);
  });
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
  it("preserves the scene and error code without retrying an unknown inference completion", async () => {
    const { manifest } = fixture();
    const before = structuredClone(manifest);
    const { ai, fetchImpl } = provider();
    fetchImpl.mockImplementation(async () => new Response("", { status: 500 }));
    await expect(
      planMeasuredChoreography(
        ai,
        manifest,
        new AbortController().signal,
        undefined,
        { compactLocal: true },
      ),
    ).rejects.toMatchObject({
      name: "AutomaticChoreographyError",
      code: "HTTP_ERROR",
      sceneId: "agent",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(manifest).toEqual(before);
  });
});
