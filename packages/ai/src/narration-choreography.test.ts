import { describe, expect, it, vi } from "vitest";
import {
  bindArchitectureArtwork,
  bindChoreography,
  effectiveScene,
  replaceSceneCaptions,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import {
  compileNarrationChoreography,
  proposeNarrationChoreography,
} from "./narration-choreography.ts";

function input(fps: VideoFormat["fps"] = 30) {
  const manifest = VideoManifestSchema.parse({
    schemaVersion: 1,
    id: "manifest",
    projectId: "project",
    revisionId: "revision",
    componentVersion: "0.1.0",
    seed: 42,
    title: "Request and response",
    format: { width: 1920, height: 1080, fps },
    theme: {
      schemaVersion: 1,
      id: "minimal-ink",
      name: "Minimal Ink",
      background: "#F5F2EA",
      foreground: "#202020",
      accent: "#285C75",
      font: "sans",
    },
    durationInFrames: Math.ceil(3.5 * fps),
    assets: [
      {
        schemaVersion: 1,
        id: "audio",
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 3200,
        sha256: "a".repeat(64),
        sizeBytes: 1000,
        createdAt: "2026-12-06T09:00:00Z",
        provenance: { source: "generated" },
      },
    ],
    scenes: [
      {
        scene: {
          id: "request",
          type: "diagram",
          estimatedDurationSec: 8,
          narration: "The browser sends a request. The API returns a response.",
          props: {
            objectVersion: 1,
            title: "Request and response",
            layout: "horizontal",
            animation: "flow",
            nodes: [
              { id: "browser", label: "Browser", kind: "browser" },
              { id: "api", label: "API", kind: "api" },
            ],
            groups: [],
            edges: [
              { from: "browser", to: "api" },
              { from: "api", to: "browser" },
            ],
          },
        },
        startFrame: 0,
        durationInFrames: Math.ceil(3.5 * fps),
        audioAssetId: "audio",
        audioDurationMs: 3200,
        assetIds: [],
        captions: [
          {
            id: "cue-1",
            startMs: 100,
            endMs: 900,
            text: "The browser sends a request.",
          },
          {
            id: "cue-2",
            startMs: 1200,
            endMs: 3100,
            text: "The API returns a response.",
          },
        ],
        transition: { type: "cut" },
      },
    ],
  });
  return { manifest, sceneId: "request" };
}

const request = {
  type: "packet" as const,
  edge: "browser:api",
  startCaptionId: "cue-1",
  endCaptionId: "cue-1",
};
const response = {
  ...request,
  edge: "api:browser",
  startCaptionId: "cue-2",
  endCaptionId: "cue-2",
};
const candidate = { cues: [request, response] };

function setup(...responses: unknown[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const data of responses)
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(data) },
        }),
      ),
    );
  const provider = new OllamaProvider({
    baseUrl: "http://localhost:11434",
    model: "gemma4:12b",
    fetchImpl,
  });
  return { provider, fetchImpl };
}

describe("caption-grounded narration choreography", () => {
  it.each([24, 30, 60] as const)(
    "compiles measured caption boundaries at %i fps without mutation",
    (fps) => {
      const data = input(fps);
      const before = structuredClone(data);
      const result = compileNarrationChoreography(data, candidate);
      expect(result.timingPrecision).toBe("caption-segment");
      expect(result.objectAnimation.plan.durationInFrames).toBe(
        Math.ceil(3.5 * fps),
      );
      expect(result.objectAnimation.plan.events).toEqual([
        {
          id: "narration-1",
          type: "packet",
          from: "browser",
          to: "api",
          startFrame: Math.ceil(0.1 * fps),
          endFrame: Math.ceil(0.9 * fps),
        },
        {
          id: "narration-2",
          type: "packet",
          from: "api",
          to: "browser",
          startFrame: Math.ceil(1.2 * fps),
          endFrame: Math.ceil(3.1 * fps),
        },
      ]);
      expect(result.source.audioSha256).toBe("a".repeat(64));
      expect(result.source.revisionId).toBe("revision");
      expect(data).toEqual(before);
      expect(compileNarrationChoreography(data, candidate)).toEqual(result);
    },
  );

  it("allocates successive actions inside the same caption window", () => {
    const result = compileNarrationChoreography(input(), {
      cues: [
        request,
        { ...response, startCaptionId: "cue-1", endCaptionId: "cue-1" },
      ],
    });
    expect(
      result.objectAnimation.plan.events.map((e) => [e.startFrame, e.endFrame]),
    ).toEqual([
      [3, 15],
      [15, 27],
    ]);
  });

  it("allows a spoken action to span consecutive caption segments", () => {
    const result = compileNarrationChoreography(input(), {
      cues: [{ ...request, endCaptionId: "cue-2" }],
    });
    expect(result.objectAnimation.plan.events[0]).toMatchObject({
      startFrame: 3,
      endFrame: 93,
    });
  });

  it("supports typed node actions without arbitrary animation parameters", () => {
    const result = compileNarrationChoreography(input(), {
      cues: [
        {
          type: "highlight",
          nodeId: "api",
          startCaptionId: "cue-1",
          endCaptionId: "cue-1",
        },
        {
          type: "move",
          nodeId: "browser",
          direction: "right",
          startCaptionId: "cue-2",
          endCaptionId: "cue-2",
        },
      ],
    });
    expect(result.objectAnimation.plan.events.map((e) => e.type)).toEqual([
      "highlight",
      "move",
    ]);
  });

  it.each([
    { cues: [] },
    { cues: [{ ...request, edge: "api:api" }] },
    { cues: [{ ...request, startCaptionId: "missing" }] },
    { cues: [{ ...request, startFrame: 1 }] },
    { cues: [{ ...request, startCaptionId: "cue-2" }] },
    { cues: [response, request] },
    { cues: [{ ...request, endCaptionId: "cue-2" }, response] },
    { cues: Array.from({ length: 13 }, () => request) },
    {
      cues: [
        request,
        {
          type: "draw",
          edge: "browser:api",
          startCaptionId: "cue-2",
          endCaptionId: "cue-2",
        },
      ],
    },
  ])("rejects malformed or incompatible cue sequences", (cues) => {
    expect(() => compileNarrationChoreography(input(), cues)).toThrow();
  });

  it("rejects more actions than the caption window has visible frames", () => {
    const data = input();
    data.manifest.scenes[0]!.captions[0]!.startMs = 101;
    data.manifest.scenes[0]!.captions[0]!.endMs = 102;
    expect(() => compileNarrationChoreography(data, candidate)).toThrow(
      "insufficient frames",
    );
  });

  it("rejects missing captions, unknown scenes and existing creator animation", () => {
    const data = input();
    expect(() =>
      compileNarrationChoreography({ ...data, sceneId: "missing" }, candidate),
    ).toThrow();
    const animation = compileNarrationChoreography(
      data,
      candidate,
    ).objectAnimation;
    const entry = data.manifest.scenes[0]!;
    if (entry.scene.type !== "diagram") throw Error("Unexpected fixture");
    entry.scene.objectAnimation = animation;
    expect(() => compileNarrationChoreography(data, candidate)).toThrow();
    const missing = input();
    missing.manifest.scenes[0]!.captions = [];
    expect(() => compileNarrationChoreography(missing, candidate)).toThrow();
  });

  it("recompiles explicitly supplied cues against changed measured caption timing", () => {
    const data = input();
    const previous = compileNarrationChoreography(data, candidate);
    data.manifest.scenes[0]!.captions[0]!.endMs = 1000;
    const next = compileNarrationChoreography(data, candidate);
    expect(next.objectAnimation.plan.events[0]!.endFrame).toBe(30);
    expect(previous.objectAnimation.plan.events[0]!.endFrame).toBe(27);
    expect(previous.source.captions[0]!.endMs).toBe(900);
  });

  it("requests only semantic caption and graph references, then compiles the result", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const result = await proposeNarrationChoreography(provider, input());
    expect(result.attempts).toBe(1);
    expect(result.objectAnimation.plan.events).toHaveLength(2);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.think).toBe(true);
    expect(body.options.num_predict).toBe(4096);
    expect(body.options.num_ctx).toBe(12288);
    expect(body.format.properties.cues.items.properties.type).toMatchObject({
      const: "packet",
    });
    expect(body.keep_alive).toBe(0);
    const creative = JSON.parse(body.messages[1].content);
    expect(creative.captions).toEqual([
      { id: "cue-1", text: "The browser sends a request." },
      { id: "cue-2", text: "The API returns a response." },
    ]);
    expect(creative.edges[0]).toEqual({
      id: "browser:api",
      source: "Browser",
      destination: "API",
    });
    expect(JSON.stringify(creative)).not.toContain("audioSha256");
  });

  it("repairs one invalid response without synthetic fallback", async () => {
    const { provider, fetchImpl } = setup(
      { cues: [response, request] },
      candidate,
    );
    const result = await proposeNarrationChoreography(provider, input());
    expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries explicit length exhaustion with a larger bounded budget", async () => {
    const { provider, fetchImpl } = setup(candidate, candidate);
    fetchImpl.mockReset();
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "length",
          message: { role: "assistant", content: "" },
          eval_count: 4096,
        }),
      ),
    );
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: JSON.stringify(candidate) },
        }),
      ),
    );
    const result = await proposeNarrationChoreography(provider, input());
    expect(result.attempts).toBe(2);
    expect(
      fetchImpl.mock.calls.map(
        (call) => JSON.parse(String(call[1]?.body)).options.num_predict,
      ),
    ).toEqual([4096, 8192]);
  });

  it("does not retry unknown completion failures", async () => {
    const { provider, fetchImpl } = setup();
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: false,
          message: { role: "assistant", content: "" },
        }),
      ),
    );
    await expect(
      proposeNarrationChoreography(provider, input()),
    ).rejects.toMatchObject({ code: "GENERATION_FAILED" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("preserves general action planning for reveal diagrams", async () => {
    const data = input();
    const scene = data.manifest.scenes[0]!.scene;
    if (scene.type !== "diagram" || !("objectVersion" in scene.props))
      throw Error("Unexpected fixture");
    scene.props.animation = "reveal";
    const { provider, fetchImpl } = setup({
      cues: [
        {
          type: "highlight",
          nodeId: "api",
          startCaptionId: "cue-1",
          endCaptionId: "cue-1",
        },
      ],
    });
    const result = await proposeNarrationChoreography(provider, data);
    expect(result.objectAnimation.plan.events[0]?.type).toBe("highlight");
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.options.num_ctx).toBeUndefined();
  });

  it("fails closed after two invalid responses", async () => {
    const invalid = { cues: [{ ...request, edge: "unknown:api" }] };
    const { provider, fetchImpl } = setup(invalid, invalid);
    await expect(
      proposeNarrationChoreography(provider, input()),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("honors cancellation without inference", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const controller = new AbortController();
    controller.abort();
    await expect(
      proposeNarrationChoreography(provider, input(), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("frozen measured choreography", () => {
  const provenance = {
    origin: "ai" as const,
    model: "gemma4:12b",
    promptVersion: "narration-choreography-1.1.0",
  };

  function bound() {
    const data = input();
    return bindChoreography(data.manifest, data.sceneId, candidate, provenance);
  }

  it("preserves the approved scene and projects the exact compiled plan", () => {
    const data = input();
    const before = structuredClone(data.manifest);
    const manifest = bound();
    const entry = manifest.scenes[0]!;
    expect(entry.scene).toEqual(before.scenes[0]!.scene);
    expect(data.manifest).toEqual(before);
    expect(effectiveScene(entry)).toEqual({
      ...entry.scene,
      objectAnimation: compileNarrationChoreography(data, candidate)
        .objectAnimation,
    });
    expect(
      VideoManifestSchema.parse(JSON.parse(JSON.stringify(manifest))),
    ).toEqual(manifest);
  });

  it.each(["caption", "audio", "scene", "plan", "revision"] as const)(
    "rejects a stale or tampered %s binding",
    (kind) => {
      const manifest = bound();
      const entry = manifest.scenes[0]!;
      if (kind === "caption") entry.captions[0]!.endMs = 1000;
      if (kind === "audio") manifest.assets[0]!.sha256 = "b".repeat(64);
      if (kind === "scene") entry.scene.narration += " More.";
      if (kind === "plan")
        entry.choreography!.objectAnimation.plan.events[0]!.endFrame -= 1;
      if (kind === "revision") manifest.revisionId = "different";
      expect(VideoManifestSchema.safeParse(manifest).success).toBe(false);
    },
  );

  it("recompiles timing without replacing or mutating the old snapshot", () => {
    const source = bound();
    const before = structuredClone(source);
    const captions = structuredClone(source.scenes[0]!.captions);
    captions[0]!.endMs = 1000;
    const updated = replaceSceneCaptions(
      source,
      {
        expectedManifestId: source.id,
        sceneId: "request",
        captions,
      },
      "new-manifest",
    );
    expect(
      updated.scenes[0]!.choreography!.objectAnimation.plan.events[0]!.endFrame,
    ).toBe(30);
    expect(updated.scenes[0]!.choreography!.origin).toBe("ai");
    expect(updated.scenes[0]!.scene).toEqual(source.scenes[0]!.scene);
    expect(source).toEqual(before);
  });

  it("requires explicit reviewed cues for changed caption text", () => {
    const source = bound();
    const captions = structuredClone(source.scenes[0]!.captions);
    captions[0]!.text += " Corrected.";
    const edit = {
      expectedManifestId: source.id,
      sceneId: "request",
      captions,
    };
    expect(() => replaceSceneCaptions(source, edit, "new-manifest")).toThrow(
      "explicit choreography",
    );
    const updated = replaceSceneCaptions(
      source,
      {
        ...edit,
        choreographyCues: candidate,
      },
      "new-manifest",
    );
    expect(updated.scenes[0]!.choreography!.origin).toBe("creator");
    expect(updated.scenes[0]!.choreography!.model).toBeUndefined();
    expect(updated.scenes[0]!.choreography!.source.captions).toEqual(captions);
    expect(() =>
      replaceSceneCaptions(
        source,
        {
          ...edit,
          expectedManifestId: "stale",
          choreographyCues: candidate,
        },
        "new-manifest",
      ),
    ).toThrow("snapshot conflict");
  });
});

describe("source artwork measured planning", () => {
  it("binds without changing the approved scene and requests a bounded non-thinking plan", async () => {
    const source = input();
    const before = structuredClone(source.manifest);
    const manifest = bindArchitectureArtwork(source.manifest, source.sceneId);
    expect(source.manifest).toEqual(before);
    expect(manifest.scenes[0]!.scene).toEqual(before.scenes[0]!.scene);
    expect(
      manifest.scenes[0]!.architectureArtwork?.nodes.map(
        (node) => node.assetId,
      ),
    ).toEqual(["framepilot:browser-v1", "tabler:api"]);
    const cues = [
      {
        type: "state",
        nodeId: "api",
        status: "blocked",
        startCaptionId: "cue-1",
        endCaptionId: "cue-1",
      },
      {
        type: "reject",
        nodeId: "api",
        startCaptionId: "cue-2",
        endCaptionId: "cue-2",
      },
    ];
    const { provider, fetchImpl } = setup({ cues });
    const result = await proposeNarrationChoreography(provider, {
      manifest,
      sceneId: source.sceneId,
    });
    expect(
      result.objectAnimation.plan.events.map((event) => event.type),
    ).toEqual(["state", "reject"]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.think).toBe(false);
    expect(body.options.num_predict).toBe(1024);
    expect(body.options.num_ctx).toBe(8192);
    const bound = bindChoreography(
      manifest,
      source.sceneId,
      { cues: result.cues },
      {
        origin: "ai",
        model: result.model,
        promptVersion: result.promptVersion,
      },
    );
    expect(bound.scenes[0]!.scene).toEqual(before.scenes[0]!.scene);
    expect(effectiveScene(bound.scenes[0]!).props).toMatchObject({
      artworkPresentation: bound.scenes[0]!.architectureArtwork,
    });
  });
  it("holds unknown named products instead of assigning a generic icon", () => {
    const source = input();
    const scene = source.manifest.scenes[0]!.scene;
    if (scene.type !== "diagram" || !("objectVersion" in scene.props))
      throw Error("Unexpected fixture");
    scene.props.nodes[1]!.label = "Amazon API Gateway";
    expect(() =>
      bindArchitectureArtwork(source.manifest, source.sceneId),
    ).toThrow("HOLD");
  });
});

describe("vendor-neutral application services", () => {
  it.each(["Inventory Service", "Payment Service", "Order Service (failed)"])(
    "binds %s without rewriting the approved label or adding an edge",
    (label) => {
      const source = input();
      const scene = source.manifest.scenes[0]!.scene;
      if (scene.type !== "diagram" || !("objectVersion" in scene.props))
        throw Error("Unexpected fixture");
      scene.props.nodes = [
        { id: "browser", label: "API Gateway", kind: "api" },
        { id: "api", label, kind: "server" },
      ];
      scene.props.edges = [];
      scene.props.animation = "reveal";
      const before = structuredClone(scene);
      const bound = bindArchitectureArtwork(source.manifest, source.sceneId);
      expect(bound.scenes[0]!.scene).toEqual(before);
      expect(bound.scenes[0]!.architectureArtwork?.nodes).toEqual([
        { nodeId: "browser", assetId: "framepilot:gateway-v1" },
        { nodeId: "api", assetId: "tabler:server" },
      ]);
    },
  );

  it.each(["Amazon Inventory Service", "Azure App Service", "Unknown Service"])(
    "holds an unrecognized or branded server label: %s",
    (label) => {
      const source = input();
      const scene = source.manifest.scenes[0]!.scene;
      if (scene.type !== "diagram" || !("objectVersion" in scene.props))
        throw Error("Unexpected fixture");
      scene.props.nodes[1] = { id: "api", label, kind: "server" };
      expect(() =>
        bindArchitectureArtwork(source.manifest, source.sceneId),
      ).toThrow("HOLD");
    },
  );
});

describe("retained standard architecture concepts", () => {
  it.each([
    [
      "API Gateway",
      "Inventory Service",
      "generic:application",
      "generic:server",
    ],
    ["Amazon API Gateway", "AWS Lambda", "aws:api-gateway", "aws:lambda"],
  ])(
    "binds exact source concepts without rewriting labels",
    (gateway, service, a, b) => {
      const source = input();
      const scene = source.manifest.scenes[0]!.scene;
      if (scene.type !== "diagram" || !("objectVersion" in scene.props))
        throw Error("Unexpected fixture");
      scene.props.nodes = [
        { id: "browser", label: gateway, kind: "api" },
        { id: "api", label: service, kind: "server" },
      ];
      const before = structuredClone(scene);
      const bound = bindArchitectureArtwork(source.manifest, source.sceneId, 2);
      expect(bound.scenes[0]!.scene).toEqual(before);
      expect(bound.scenes[0]!.architectureArtwork).toEqual({
        version: 2,
        nodes: [
          { nodeId: "browser", assetId: a },
          { nodeId: "api", assetId: b },
        ],
      });
      expect(effectiveScene(bound.scenes[0]!).props).toMatchObject({
        artworkPresentation: bound.scenes[0]!.architectureArtwork,
      });
    },
  );
  it("does not map unknown branded services to generic server art", () => {
    const source = input();
    const scene = source.manifest.scenes[0]!.scene;
    if (scene.type !== "diagram" || !("objectVersion" in scene.props))
      throw Error("Unexpected fixture");
    scene.props.nodes[1] = {
      id: "api",
      label: "Azure App Service",
      kind: "server",
    };
    expect(() =>
      bindArchitectureArtwork(source.manifest, source.sceneId, 2),
    ).toThrow("HOLD");
  });
});

describe("automatic compact local choreography", () => {
  it("uses the live-qualified non-thinking budget and leaves legacy requests unchanged", async () => {
    const { provider, fetchImpl } = setup(candidate);
    const result = await proposeNarrationChoreography(provider, input(), {
      compactLocal: true,
    });
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.think).toBe(false);
    expect(body.options.num_ctx).toBe(8192);
    expect(body.options.num_predict).toBe(1024);
    expect(body.keep_alive).toBe(0);
    expect(result.promptVersion).toBe(
      "narration-choreography-1.1.0/compact-local-v1",
    );
    expect(result.objectAnimation).toEqual(
      compileNarrationChoreography(input(), candidate).objectAnimation,
    );
  });
  it("allows one compact repair, without expanding to the legacy reasoning budget", async () => {
    const { provider, fetchImpl } = setup(
      { cues: [response, request] },
      candidate,
    );
    const result = await proposeNarrationChoreography(provider, input(), {
      compactLocal: true,
    });
    expect(result.attempts).toBe(2);
    expect(
      fetchImpl.mock.calls.map((call) => {
        const body = JSON.parse(String(call[1]?.body));
        return [body.think, body.options.num_ctx, body.options.num_predict];
      }),
    ).toEqual([
      [false, 8192, 1024],
      [false, 8192, 1536],
    ]);
  });
});
