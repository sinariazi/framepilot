import { describe, expect, it, vi } from "vitest";
import {
  bindArchitectureArtwork,
  bindChoreography,
  resolveTechnicalContinuity,
  TECHNICAL_CONTINUITY_VERSION,
  TECHNICAL_TOPOLOGY_VERSION,
  TECHNICAL_ENTRANCE_VERSION,
  TECHNICAL_LIFECYCLE_VERSION,
  TECHNICAL_DISCONNECT_VERSION,
  TECHNICAL_CAUSAL_VERSION,
  technicalLifecycleTargets,
  technicalEntranceTargets,
  technicalInitialStates,
  technicalTrafficIssue,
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

describe("persistent measured technical architecture", () => {
  const failed = {
    type: "state",
    nodeId: "api",
    status: "failed",
    startCaptionId: "cue-1",
    endCaptionId: "cue-1",
  };
  const recover = { ...failed, status: "ready" };
  const hold = {
    type: "highlight",
    nodeId: "api",
    startCaptionId: "cue-2",
    endCaptionId: "cue-2",
  };
  const aiProvenance = {
    origin: "ai" as const,
    model: "gemma4:12b",
    promptVersion: "narration-choreography-1.3.0-artwork",
  };
  const provenance = {
    ...aiProvenance,
    promptVersion: `${aiProvenance.promptVersion}/technical-world-v1`,
    continuity: TECHNICAL_CONTINUITY_VERSION,
  };

  const topologyProvenance = {
    ...aiProvenance,
    promptVersion: `${aiProvenance.promptVersion}/technical-topology-v2`,
    continuity: TECHNICAL_TOPOLOGY_VERSION,
  };

  function pair(
    changed = false,
    topology?: "add" | "remove" | "edge" | "rename" | "reorder",
  ) {
    const { manifest } = input();
    const first = manifest.scenes[0]!;
    if (
      first.scene.type !== "diagram" ||
      !("objectVersion" in first.scene.props)
    )
      throw Error("Unexpected fixture");
    first.scene.props.nodes = [
      { id: "browser", label: "API Gateway", kind: "api" },
      { id: "api", label: "Inventory Service", kind: "server" },
    ];
    const second = structuredClone(first);
    second.scene.id = "followup";
    second.startFrame = first.durationInFrames;
    if (
      second.scene.type !== "diagram" ||
      !("objectVersion" in second.scene.props)
    )
      throw Error("Unexpected fixture");
    second.scene.props.title = "Next step";
    if (changed) second.scene.props.layout = "vertical";
    if (topology === "add" || topology === "remove") {
      second.scene.props.nodes.push({
        id: "server2",
        label: "Server 2",
        kind: "server",
      });
      second.scene.props.edges.push({ from: "browser", to: "server2" });
    }
    if (topology === "remove") {
      second.scene.props.nodes = second.scene.props.nodes.filter(
        (node) => node.id !== "api",
      );
      second.scene.props.edges = second.scene.props.edges.filter(
        (edge) => edge.from !== "api" && edge.to !== "api",
      );
    }
    if (topology === "edge") second.scene.props.edges.pop();
    if (topology === "rename")
      second.scene.props.nodes[1]!.label = "Payment Service";
    if (topology === "reorder") second.scene.props.nodes.reverse();
    manifest.scenes.push(second);
    manifest.durationInFrames *= 2;
    return bindArchitectureArtwork(
      bindArchitectureArtwork(
        VideoManifestSchema.parse(manifest),
        "request",
        2,
      ),
      "followup",
      2,
    );
  }

  it("carries terminal state across matching graphs despite a new scene title", () => {
    const source = pair();
    const first = bindChoreography(
      source,
      "request",
      { cues: [failed] },
      provenance,
    );
    const bound = bindChoreography(
      first,
      "followup",
      { cues: [hold] },
      provenance,
    );
    const before = structuredClone(bound);
    const resolved = resolveTechnicalContinuity(bound.scenes);
    expect(resolved.issues).toEqual([]);
    expect(resolved.starts.get("request")).toEqual([]);
    expect(resolved.starts.get("followup")).toEqual([
      { nodeId: "api", status: "failed" },
    ]);
    expect(technicalInitialStates(bound.scenes, "followup")).toEqual(
      resolved.starts.get("followup"),
    );
    expect(resolveTechnicalContinuity(bound.scenes).starts).toEqual(
      resolved.starts,
    );
    expect(bound).toEqual(before);
  });

  it("rejects traffic into an inherited failed receiver until a recovery cue", () => {
    const first = bindChoreography(
      pair(),
      "request",
      { cues: [failed] },
      provenance,
    );
    expect(() =>
      bindChoreography(first, "followup", { cues: [request] }, provenance),
    ).toThrow("Ordinary delivered traffic");
    const bound = bindChoreography(
      first,
      "followup",
      {
        cues: [
          recover,
          { ...request, startCaptionId: "cue-2", endCaptionId: "cue-2" },
        ],
      },
      provenance,
    );
    expect(resolveTechnicalContinuity(bound.scenes).issues).toEqual([]);
  });

  it("resets at a changed layout or an unmarked legacy scene", () => {
    const changed = bindChoreography(
      pair(true),
      "request",
      { cues: [failed] },
      provenance,
    );
    expect(technicalInitialStates(changed.scenes, "followup")).toEqual([]);
    const legacy = bindChoreography(
      pair(),
      "request",
      { cues: [failed] },
      aiProvenance,
    );
    expect(technicalInitialStates(legacy.scenes, "followup")).toEqual([]);
    const bound = bindChoreography(
      legacy,
      "followup",
      { cues: [request] },
      provenance,
    );
    expect(
      resolveTechnicalContinuity(bound.scenes).starts.get("followup"),
    ).toEqual([]);
  });

  it("gives Gemma inherited states and repairs invalid delivered traffic", async () => {
    const manifest = bindChoreography(
      pair(),
      "request",
      { cues: [failed] },
      provenance,
    );
    const { provider, fetchImpl } = setup(
      { cues: [request] },
      { cues: [hold] },
    );
    const result = await proposeNarrationChoreography(
      provider,
      { manifest, sceneId: "followup" },
      {
        compactLocal: true,
        technicalContinuity: true,
      },
    );
    expect(result.attempts).toBe(2);
    expect(result.continuity).toBe(TECHNICAL_CONTINUITY_VERSION);
    expect(result.cues).toEqual([hold]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).inheritedStates).toEqual([
      { nodeId: "api", status: "failed" },
    ]);
    expect(body.think).toBe(false);
  });

  it("retains the policy during timing-only caption edits", () => {
    const first = bindChoreography(
      pair(),
      "request",
      { cues: [failed] },
      provenance,
    );
    const bound = bindChoreography(
      first,
      "followup",
      { cues: [hold] },
      provenance,
    );
    const captions = structuredClone(bound.scenes[1]!.captions);
    captions[1]!.startMs += 30;
    const updated = replaceSceneCaptions(
      bound,
      {
        expectedManifestId: bound.id,
        sceneId: "followup",
        captions,
      },
      "new-manifest",
    );
    expect(updated.scenes[1]!.choreography?.continuity).toBe(
      TECHNICAL_CONTINUITY_VERSION,
    );
    expect(
      resolveTechnicalContinuity(updated.scenes).starts.get("followup"),
    ).toEqual([{ nodeId: "api", status: "failed" }]);
  });

  it("retains a failed backend through scale-out and permits only the new healthy route", () => {
    const source = pair(false, "add");
    const first = bindChoreography(
      source,
      "request",
      { cues: [failed] },
      topologyProvenance,
    );
    expect(
      technicalInitialStates(
        first.scenes,
        "followup",
        TECHNICAL_TOPOLOGY_VERSION,
      ),
    ).toEqual([{ nodeId: "api", status: "failed" }]);
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [request] },
        topologyProvenance,
      ),
    ).toThrow("Ordinary delivered traffic");
    const next = bindChoreography(
      first,
      "followup",
      {
        cues: [{ ...request, edge: "browser:server2" }],
      },
      topologyProvenance,
    );
    expect(
      resolveTechnicalContinuity(next.scenes).starts.get("followup"),
    ).toEqual([{ nodeId: "api", status: "failed" }]);
    expect(next.scenes.map((entry) => entry.scene)).toEqual(
      source.scenes.map((entry) => entry.scene),
    );
    expect(VideoManifestSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(
      next,
    );
  });

  it("does not resurrect removed node state when its ID reappears later", () => {
    const source = pair(false, "remove");
    const third = structuredClone(source.scenes[0]!);
    third.scene.id = "return";
    third.startFrame = source.durationInFrames;
    source.scenes.push(third);
    source.durationInFrames += third.durationInFrames;
    const first = bindChoreography(
      source,
      "request",
      {
        cues: [
          failed,
          {
            ...recover,
            nodeId: "browser",
            startCaptionId: "cue-2",
            endCaptionId: "cue-2",
          },
        ],
      },
      topologyProvenance,
    );
    const second = bindChoreography(
      first,
      "followup",
      {
        cues: [{ ...request, edge: "browser:server2" }],
      },
      topologyProvenance,
    );
    const next = bindChoreography(
      second,
      "return",
      { cues: [request] },
      topologyProvenance,
    );
    const resolved = resolveTechnicalContinuity(next.scenes);
    expect(resolved.starts.get("followup")).toEqual([
      { nodeId: "browser", status: "ready" },
    ]);
    expect(resolved.starts.get("return")).toEqual([
      { nodeId: "browser", status: "ready" },
    ]);
  });

  it("retains status across a route-only change, but never invents a removed route", () => {
    const first = bindChoreography(
      pair(false, "edge"),
      "request",
      { cues: [failed] },
      topologyProvenance,
    );
    expect(
      technicalInitialStates(
        first.scenes,
        "followup",
        TECHNICAL_TOPOLOGY_VERSION,
      ),
    ).toEqual([{ nodeId: "api", status: "failed" }]);
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [response] },
        topologyProvenance,
      ),
    ).toThrow();
  });

  it.each(["rename", "reorder"] as const)(
    "resets on incompatible shared identity or order: %s",
    (change) => {
      const first = bindChoreography(
        pair(false, change),
        "request",
        { cues: [failed] },
        topologyProvenance,
      );
      expect(
        technicalInitialStates(
          first.scenes,
          "followup",
          TECHNICAL_TOPOLOGY_VERSION,
        ),
      ).toEqual([]);
    },
  );

  it("preserves V1 semantics and resets across policy versions", () => {
    const v1 = bindChoreography(
      pair(false, "add"),
      "request",
      { cues: [failed] },
      provenance,
    );
    expect(technicalInitialStates(v1.scenes, "followup")).toEqual([]);
    expect(
      technicalInitialStates(v1.scenes, "followup", TECHNICAL_TOPOLOGY_VERSION),
    ).toEqual([]);
    const v2 = bindChoreography(
      pair(),
      "request",
      { cues: [failed] },
      topologyProvenance,
    );
    expect(technicalInitialStates(v2.scenes, "followup")).toEqual([]);
  });

  it("passes topology-aware inherited state to the actual planner contract", async () => {
    const manifest = bindChoreography(
      pair(false, "add"),
      "request",
      { cues: [failed] },
      topologyProvenance,
    );
    const { provider, fetchImpl } = setup({
      cues: [{ ...request, edge: "browser:server2" }],
    });
    const result = await proposeNarrationChoreography(
      provider,
      { manifest, sceneId: "followup" },
      {
        compactLocal: true,
        technicalContinuity: TECHNICAL_TOPOLOGY_VERSION,
      },
    );
    expect(result.continuity).toBe(TECHNICAL_TOPOLOGY_VERSION);
    expect(result.promptVersion).toContain("/technical-topology-v2");
    expect(result.attempts).toBe(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).inheritedStates).toEqual([
      { nodeId: "api", status: "failed" },
    ]);
  });

  const entranceProvenance = {
    ...aiProvenance,
    promptVersion: `${aiProvenance.promptVersion}/technical-entrance-v3`,
    continuity: TECHNICAL_ENTRANCE_VERSION,
  };
  const entrance = {
    type: "enter",
    nodeId: "server2",
    startCaptionId: "cue-1",
    endCaptionId: "cue-1",
  };
  const newRoute = {
    ...request,
    edge: "browser:server2",
    startCaptionId: "cue-2",
    endCaptionId: "cue-2",
  };

  function entrancePair() {
    const source = pair(false, "add");
    const entry = source.scenes[1]!;
    entry.scene.narration =
      "Server 2 is added. The gateway forwards a request to Server 2.";
    entry.captions[0]!.text = "Server 2 is added.";
    entry.captions[1]!.text = "The gateway forwards a request to Server 2.";
    return bindChoreography(
      source,
      "request",
      { cues: [failed] },
      entranceProvenance,
    );
  }

  it("binds the entrance and subsequent transfer with inherited state intact", () => {
    const first = entrancePair();
    expect(technicalEntranceTargets(first.scenes, "followup")).toEqual([
      "server2",
    ]);
    const next = bindChoreography(
      first,
      "followup",
      { cues: [entrance, newRoute] },
      entranceProvenance,
    );
    const plan = next.scenes[1]!.choreography!.objectAnimation.plan;
    expect(plan.events.map((event) => event.type)).toEqual(["enter", "packet"]);
    expect(plan.events[0]!.endFrame).toBeLessThanOrEqual(
      plan.events[1]!.startFrame,
    );
    expect(
      resolveTechnicalContinuity(next.scenes).starts.get("followup"),
    ).toEqual([{ nodeId: "api", status: "failed" }]);
    expect(next.scenes.map((entry) => entry.scene)).toEqual(
      first.scenes.map((entry) => entry.scene),
    );
    expect(VideoManifestSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(
      next,
    );
  });

  it("rejects a missing entrance or an entrance for a surviving node", () => {
    const first = entrancePair();
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [newRoute] },
        entranceProvenance,
      ),
    ).toThrow("requires a caption-anchored entrance");
    expect(() =>
      bindChoreography(
        first,
        "followup",
        {
          cues: [
            entrance,
            {
              ...entrance,
              nodeId: "browser",
              startCaptionId: "cue-2",
              endCaptionId: "cue-2",
            },
          ],
        },
        entranceProvenance,
      ),
    ).toThrow("Only newly introduced technical nodes");
  });

  it("rejects emphasis, state or traffic targeting a node before its entrance", () => {
    const first = entrancePair();
    const laterEntrance = {
      ...entrance,
      startCaptionId: "cue-2",
      endCaptionId: "cue-2",
    };
    for (const action of [
      {
        ...hold,
        nodeId: "server2",
        startCaptionId: "cue-1",
        endCaptionId: "cue-1",
      },
      { ...failed, nodeId: "server2" },
    ]) {
      expect(() =>
        bindChoreography(
          first,
          "followup",
          { cues: [action, laterEntrance] },
          entranceProvenance,
        ),
      ).toThrow("completed component entrance");
    }
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [{ ...request, edge: "browser:server2" }, laterEntrance] },
        entranceProvenance,
      ),
    ).toThrow();
  });

  it("leaves V2 entrance restrictions intact and does not bridge marked policy versions", () => {
    const first = bindChoreography(
      pair(false, "add"),
      "request",
      { cues: [failed] },
      topologyProvenance,
    );
    expect(technicalEntranceTargets(first.scenes, "followup")).toEqual([]);
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [entrance] },
        topologyProvenance,
      ),
    ).toThrow("fixed visible nodes");
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [entrance] },
        entranceProvenance,
      ),
    ).toThrow("Only newly introduced technical nodes");
    expect(
      bindChoreography(
        first,
        "followup",
        { cues: [newRoute] },
        entranceProvenance,
      ).scenes[1]!.choreography?.continuity,
    ).toBe(TECHNICAL_ENTRANCE_VERSION);
  });

  it("supplies required entrance IDs to Gemma and repairs a missing introduction", async () => {
    const manifest = entrancePair();
    const { provider, fetchImpl } = setup(
      { cues: [newRoute] },
      { cues: [entrance, newRoute] },
    );
    const result = await proposeNarrationChoreography(
      provider,
      { manifest, sceneId: "followup" },
      {
        compactLocal: true,
        technicalContinuity: TECHNICAL_ENTRANCE_VERSION,
      },
    );
    expect(result.continuity).toBe(TECHNICAL_ENTRANCE_VERSION);
    expect(result.promptVersion).toContain("/technical-entrance-v3");
    expect(result.attempts).toBe(2);
    expect(result.cues).toEqual([entrance, newRoute]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).requiredEntrances).toEqual(["server2"]);
    expect(JSON.parse(prompt.content).inheritedStates).toEqual([
      { nodeId: "api", status: "failed" },
    ]);
    expect(body.think).toBe(false);
  });

  it("preserves V3 across timing edits in either the preceding or introducing scene", () => {
    const initial = bindChoreography(
      entrancePair(),
      "followup",
      { cues: [entrance, newRoute] },
      entranceProvenance,
    );
    let next = initial;
    for (const [index, sceneId] of ["request", "followup"].entries()) {
      const captions = structuredClone(next.scenes[index]!.captions);
      captions[0]!.endMs -= 60;
      next = replaceSceneCaptions(
        next,
        { expectedManifestId: next.id, sceneId, captions },
        "edited-" + index,
      );
      expect(next.scenes[index]!.choreography?.continuity).toBe(
        TECHNICAL_ENTRANCE_VERSION,
      );
      expect(resolveTechnicalContinuity(next.scenes).issues).toEqual([]);
    }
    expect(technicalEntranceTargets(next.scenes, "followup")).toEqual([
      "server2",
    ]);
    expect(
      resolveTechnicalContinuity(next.scenes).starts.get("followup"),
    ).toEqual([{ nodeId: "api", status: "failed" }]);
    expect(
      next.scenes[1]!.choreography!.objectAnimation.plan.events[0]!.endFrame,
    ).toBeLessThan(
      initial.scenes[1]!.choreography!.objectAnimation.plan.events[0]!.endFrame,
    );
  });

  const lifecycleProvenance = {
    ...aiProvenance,
    promptVersion: `${aiProvenance.promptVersion}/technical-lifecycle-v4`,
    continuity: TECHNICAL_LIFECYCLE_VERSION,
  };
  const departure = {
    type: "exit",
    nodeId: "api",
    startCaptionId: "cue-2",
    endCaptionId: "cue-2",
  };
  const connect = { ...newRoute, type: "draw" };

  function lifecyclePair() {
    const source = pair(false, "remove");
    const first = source.scenes[0]!;
    const second = source.scenes[1]!;
    first.scene.narration =
      "Inventory Service fails. We remove Inventory Service.";
    first.captions[0]!.text = "Inventory Service fails.";
    first.captions[1]!.text = "We remove Inventory Service.";
    second.scene.narration =
      "Server 2 is added. The gateway connects to Server 2 and forwards a request.";
    second.captions[0]!.text = "Server 2 is added.";
    second.captions[1]!.text =
      "The gateway connects to Server 2 and forwards a request.";
    // The automatic Worker does not bind the next scene's artwork until it
    // reaches that scene. Lookahead must derive eligibility without mutation.
    delete second.architectureArtwork;
    return VideoManifestSchema.parse(source);
  }

  it("allows a narrated departure using the next unbound graph without losing prefix validation", () => {
    const source = lifecyclePair();
    const before = structuredClone(source);
    expect(technicalLifecycleTargets(source.scenes, "request")).toEqual({
      exitTargets: ["api"],
      drawTargets: [],
    });
    const first = bindChoreography(
      source,
      "request",
      { cues: [failed, departure] },
      lifecycleProvenance,
    );
    expect(first.scenes[1]!.architectureArtwork).toBeUndefined();
    const prepared = bindArchitectureArtwork(first, "followup", 2);
    expect(
      technicalInitialStates(
        prepared.scenes,
        "followup",
        TECHNICAL_LIFECYCLE_VERSION,
      ),
    ).toEqual([]);
    expect(
      technicalEntranceTargets(
        prepared.scenes,
        "followup",
        TECHNICAL_LIFECYCLE_VERSION,
      ),
    ).toEqual(["server2"]);
    expect(technicalLifecycleTargets(prepared.scenes, "followup")).toEqual({
      exitTargets: [],
      drawTargets: ["browser:server2"],
    });
    const bound = bindChoreography(
      prepared,
      "followup",
      { cues: [entrance, connect, newRoute] },
      lifecycleProvenance,
    );
    const events = bound.scenes[1]!.choreography!.objectAnimation.plan.events;
    expect(events.map((event) => event.type)).toEqual([
      "enter",
      "draw",
      "packet",
    ]);
    expect(events[1]!.endFrame).toBe(events[2]!.startFrame);
    expect(resolveTechnicalContinuity(bound.scenes).issues).toEqual([]);
    expect(
      VideoManifestSchema.parse(JSON.parse(JSON.stringify(bound))),
    ).toEqual(bound);
    expect(source).toEqual(before);
  });

  it("rejects an exit of a surviving node and actions after a departure begins", () => {
    const source = lifecyclePair();
    expect(() =>
      bindChoreography(
        source,
        "request",
        {
          cues: [failed, { ...departure, nodeId: "browser" }],
        },
        lifecycleProvenance,
      ),
    ).toThrow("Only departing technical nodes");
    expect(() =>
      bindChoreography(
        source,
        "request",
        {
          cues: [
            { ...departure, startCaptionId: "cue-1", endCaptionId: "cue-1" },
            hold,
          ],
        },
        lifecycleProvenance,
      ),
    ).toThrow("finish before component exit begins");
    expect(() =>
      bindChoreography(
        source,
        "request",
        {
          cues: [failed, departure],
        },
        entranceProvenance,
      ),
    ).toThrow("fixed visible nodes");
  });

  it("permits a cut without inventing a departure or an explicit connection animation", () => {
    const source = lifecyclePair();
    const first = bindChoreography(
      source,
      "request",
      { cues: [failed] },
      lifecycleProvenance,
    );
    const prepared = bindArchitectureArtwork(first, "followup", 2);
    const bound = bindChoreography(
      prepared,
      "followup",
      { cues: [entrance, newRoute] },
      lifecycleProvenance,
    );
    expect(resolveTechnicalContinuity(bound.scenes).issues).toEqual([]);
  });

  it("draws a new directed route between surviving nodes and rejects redrawing an existing route", () => {
    const source = pair();
    const firstScene = source.scenes[0]!.scene;
    if (firstScene.type !== "diagram" || !("objectVersion" in firstScene.props))
      throw Error("Unexpected fixture");
    firstScene.props.edges.pop();
    const first = bindChoreography(
      source,
      "request",
      { cues: [hold] },
      lifecycleProvenance,
    );
    expect(
      technicalLifecycleTargets(first.scenes, "followup").drawTargets,
    ).toEqual(["api:browser"]);
    expect(
      technicalEntranceTargets(
        first.scenes,
        "followup",
        TECHNICAL_LIFECYCLE_VERSION,
      ),
    ).toEqual([]);
    expect(() =>
      bindChoreography(
        first,
        "followup",
        {
          cues: [{ ...request, type: "draw" }],
        },
        lifecycleProvenance,
      ),
    ).toThrow("Only newly introduced technical routes");
    expect(() =>
      bindChoreography(
        first,
        "followup",
        {
          cues: [response, { ...response, type: "draw" }],
        },
        lifecycleProvenance,
      ),
    ).toThrow();
    const next = bindChoreography(
      first,
      "followup",
      {
        cues: [{ ...response, type: "draw" }, response],
      },
      lifecycleProvenance,
    );
    expect(resolveTechnicalContinuity(next.scenes).issues).toEqual([]);
  });

  it("stops lifecycle permissions at an explicitly marked incompatible policy", () => {
    const source = bindArchitectureArtwork(lifecyclePair(), "followup", 2);
    const legacy = bindChoreography(
      source,
      "followup",
      { cues: [newRoute] },
      topologyProvenance,
    );
    expect(
      technicalLifecycleTargets(legacy.scenes, "request").exitTargets,
    ).toEqual([]);
    expect(() =>
      bindChoreography(
        legacy,
        "request",
        {
          cues: [failed, departure],
        },
        lifecycleProvenance,
      ),
    ).toThrow("Only departing technical nodes");
  });

  it("supplies graph permissions to Gemma and repairs an impermissible departure", async () => {
    const source = lifecyclePair();
    const { provider, fetchImpl } = setup(
      { cues: [failed, { ...departure, nodeId: "browser" }] },
      { cues: [failed, departure] },
    );
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: source, sceneId: "request" },
      {
        compactLocal: true,
        technicalContinuity: TECHNICAL_LIFECYCLE_VERSION,
      },
    );
    expect(result.attempts).toBe(2);
    expect(result.continuity).toBe(TECHNICAL_LIFECYCLE_VERSION);
    expect(result.promptVersion).toContain("/technical-lifecycle-v4");
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content)).toMatchObject({
      requiredEntrances: [],
      allowedExits: ["api"],
      allowedDraws: [],
    });
    expect(result.cues).toEqual([failed, departure]);
  });

  const disconnectProvenance = {
    ...aiProvenance,
    promptVersion: `${aiProvenance.promptVersion}/technical-disconnect-v5`,
    continuity: TECHNICAL_DISCONNECT_VERSION,
  };
  const disconnect = { ...response, type: "disconnect" };
  const finalResponse = {
    ...response,
    startCaptionId: "cue-1",
    endCaptionId: "cue-1",
  };

  function disconnectPair() {
    const source = pair(false, "edge");
    const first = source.scenes[0]!;
    first.scene.narration =
      "Inventory Service sends its final response. Disconnect the return route.";
    first.captions[0]!.text = "Inventory Service sends its final response.";
    first.captions[1]!.text = "Disconnect the return route.";
    delete source.scenes[1]!.architectureArtwork;
    return VideoManifestSchema.parse(source);
  }

  it("permits only the disappearing directed route and preserves both endpoints", () => {
    const source = disconnectPair();
    const snapshot = structuredClone(source);
    expect(
      technicalLifecycleTargets(
        source.scenes,
        "request",
        TECHNICAL_DISCONNECT_VERSION,
      ),
    ).toEqual({
      exitTargets: [],
      drawTargets: [],
      disconnectTargets: ["api:browser"],
    });
    const first = bindChoreography(
      source,
      "request",
      { cues: [finalResponse, disconnect] },
      disconnectProvenance,
    );
    const prepared = bindArchitectureArtwork(first, "followup", 2);
    const next = bindChoreography(
      prepared,
      "followup",
      { cues: [request] },
      disconnectProvenance,
    );
    expect(
      next.scenes[0]!.choreography!.objectAnimation.plan.events.map(
        (event) => event.type,
      ),
    ).toEqual(["packet", "disconnect"]);
    expect(resolveTechnicalContinuity(next.scenes).issues).toEqual([]);
    expect(
      technicalEntranceTargets(
        next.scenes,
        "followup",
        TECHNICAL_DISCONNECT_VERSION,
      ),
    ).toEqual([]);
    expect(VideoManifestSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(
      next,
    );
    expect(next.scenes.map((entry) => entry.scene)).toEqual(
      source.scenes.map((entry) => entry.scene),
    );
    expect(source).toEqual(snapshot);
  });

  it("rejects retained routes, duplicate disconnections and traffic after the route closes", () => {
    const source = disconnectPair();
    expect(() =>
      bindChoreography(
        source,
        "request",
        { cues: [{ ...disconnect, edge: "browser:api" }] },
        disconnectProvenance,
      ),
    ).toThrow("Only departing routes");
    expect(() =>
      bindChoreography(
        source,
        "request",
        {
          cues: [
            { ...disconnect, startCaptionId: "cue-1", endCaptionId: "cue-1" },
            disconnect,
          ],
        },
        disconnectProvenance,
      ),
    ).toThrow();
    expect(() =>
      bindChoreography(
        source,
        "request",
        { cues: [disconnect, response] },
        disconnectProvenance,
      ),
    ).toThrow();
    expect(() =>
      bindChoreography(
        source,
        "request",
        { cues: [disconnect] },
        lifecycleProvenance,
      ),
    ).toThrow("Invalid narration choreography cues");
  });

  it("keeps disconnection optional and excludes incident routes of departing nodes", () => {
    expect(
      technicalLifecycleTargets(
        lifecyclePair().scenes,
        "request",
        TECHNICAL_DISCONNECT_VERSION,
      ).disconnectTargets,
    ).toEqual([]);
    const source = disconnectPair();
    const first = bindChoreography(
      source,
      "request",
      { cues: [finalResponse] },
      disconnectProvenance,
    );
    expect(resolveTechnicalContinuity(first.scenes).issues).toEqual([]);
    expect(
      technicalLifecycleTargets(first.scenes, "request").disconnectTargets,
    ).toBeUndefined();
  });

  it("provides V5 route permissions to Gemma and repairs a disconnection of the wrong direction", async () => {
    const manifest = disconnectPair();
    const { provider, fetchImpl } = setup(
      { cues: [{ ...disconnect, edge: "browser:api" }] },
      { cues: [finalResponse, disconnect] },
    );
    const result = await proposeNarrationChoreography(
      provider,
      { manifest, sceneId: "request" },
      {
        compactLocal: true,
        technicalContinuity: TECHNICAL_DISCONNECT_VERSION,
      },
    );
    expect(result.attempts).toBe(2);
    expect(result.promptVersion).toContain("/technical-disconnect-v5");
    expect(result.cues).toEqual([finalResponse, disconnect]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).allowedDisconnects).toEqual([
      "api:browser",
    ]);
  });

  it("preserves measured disconnection during a timing-only caption edit", () => {
    const source = disconnectPair();
    const first = bindChoreography(
      source,
      "request",
      { cues: [finalResponse, disconnect] },
      disconnectProvenance,
    );
    const prepared = bindArchitectureArtwork(first, "followup", 2);
    const bound = bindChoreography(
      prepared,
      "followup",
      { cues: [request] },
      disconnectProvenance,
    );
    const captions = structuredClone(bound.scenes[0]!.captions);
    captions[1]!.startMs += 100;
    const updated = replaceSceneCaptions(
      bound,
      { expectedManifestId: bound.id, sceneId: "request", captions },
      "edited-disconnect",
    );
    expect(updated.scenes[0]!.choreography?.continuity).toBe(
      TECHNICAL_DISCONNECT_VERSION,
    );
    expect(
      updated.scenes[0]!.choreography!.objectAnimation.plan.events[1]!
        .startFrame,
    ).toBe(39);
    expect(updated.scenes[1]).toEqual(bound.scenes[1]);
  });

  const causalProvenance = {
    ...aiProvenance,
    promptVersion: `${aiProvenance.promptVersion}/technical-causal-v6`,
    continuity: TECHNICAL_CAUSAL_VERSION,
  };
  const trial = { ...failed, nodeId: "browser", status: "trial" };
  const probe = {
    ...request,
    type: "probe",
    startCaptionId: "cue-2",
    endCaptionId: "cue-2",
  };
  const success = { ...trial, status: "succeeded" };
  const resumed = {
    ...request,
    startCaptionId: "cue-2",
    endCaptionId: "cue-2",
  };

  function causalPair() {
    const source = pair();
    const [first, second] = source.scenes;
    first!.scene.narration =
      "The gateway enters a limited trial. It sends one probe.";
    first!.captions[0]!.text = "The gateway enters a limited trial.";
    first!.captions[1]!.text = "It sends one probe.";
    second!.scene.narration = "The trial succeeds. Ordinary traffic resumes.";
    second!.captions[0]!.text = "The trial succeeds.";
    second!.captions[1]!.text = "Ordinary traffic resumes.";
    return VideoManifestSchema.parse(source);
  }

  it("carries completed probe evidence without inferring recovery and requires a separate result", () => {
    const source = causalPair();
    const first = bindChoreography(
      source,
      "request",
      { cues: [trial, probe] },
      causalProvenance,
    );
    expect(
      technicalInitialStates(
        first.scenes,
        "followup",
        TECHNICAL_CAUSAL_VERSION,
      ),
    ).toEqual([{ nodeId: "browser", status: "trial", probeCompleted: true }]);
    expect(() =>
      bindChoreography(
        first,
        "followup",
        { cues: [request] },
        causalProvenance,
      ),
    ).toThrow("Ordinary traffic cannot use an endpoint in a recovery trial");
    const result = bindChoreography(
      first,
      "followup",
      { cues: [success, resumed] },
      causalProvenance,
    );
    expect(resolveTechnicalContinuity(result.scenes).previous?.states).toEqual([
      { nodeId: "browser", status: "succeeded" },
    ]);
    expect(resolveTechnicalContinuity(result.scenes).issues).toEqual([]);
    expect(
      VideoManifestSchema.parse(JSON.parse(JSON.stringify(result))),
    ).toEqual(result);
  });

  it("rejects premature success, ordinary traffic and multiple probes in one trial", () => {
    const source = causalPair();
    const laterSuccess = {
      ...success,
      startCaptionId: "cue-2",
      endCaptionId: "cue-2",
    };
    expect(() =>
      bindChoreography(
        source,
        "request",
        { cues: [trial, laterSuccess] },
        causalProvenance,
      ),
    ).toThrow("Recovery success requires a completed limited probe");
    expect(() =>
      bindChoreography(
        source,
        "request",
        { cues: [trial, resumed] },
        causalProvenance,
      ),
    ).toThrow("Ordinary traffic cannot use an endpoint in a recovery trial");
    expect(() =>
      bindChoreography(
        source,
        "request",
        { cues: [trial, probe, probe] },
        causalProvenance,
      ),
    ).toThrow("only one limited probe");
    const incomplete = bindChoreography(
      source,
      "request",
      { cues: [trial] },
      causalProvenance,
    );
    expect(() =>
      bindChoreography(
        incomplete,
        "followup",
        { cues: [success] },
        causalProvenance,
      ),
    ).toThrow("Recovery success requires a completed limited probe");
  });

  it("allows explicit restart without a trial and preserves V5 historical semantics", () => {
    const source = causalPair();
    const failure = { ...trial, status: "failed" };
    const laterReady = {
      ...success,
      status: "ready",
      startCaptionId: "cue-2",
      endCaptionId: "cue-2",
    };
    expect(
      resolveTechnicalContinuity(
        bindChoreography(
          source,
          "request",
          { cues: [failure, laterReady] },
          causalProvenance,
        ).scenes,
      ).issues,
    ).toEqual([]);
    expect(
      resolveTechnicalContinuity(
        bindChoreography(
          source,
          "request",
          { cues: [trial, laterReady] },
          disconnectProvenance,
        ).scenes,
      ).issues,
    ).toEqual([]);
  });

  it("supplies causal proof to Gemma and repairs premature ordinary traffic", async () => {
    const first = bindChoreography(
      causalPair(),
      "request",
      { cues: [trial, probe] },
      causalProvenance,
    );
    const { provider, fetchImpl } = setup(
      { cues: [request] },
      { cues: [success, resumed] },
    );
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: first, sceneId: "followup" },
      {
        compactLocal: true,
        technicalContinuity: TECHNICAL_CAUSAL_VERSION,
      },
    );
    expect(result.attempts).toBe(2);
    expect(result.promptVersion).toContain("/technical-causal-v6");
    expect(result.cues).toEqual([success, resumed]);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    const prompt = body.messages.find(
      (message: { role: string }) => message.role === "user",
    );
    expect(JSON.parse(prompt.content).inheritedStates).toEqual([
      { nodeId: "browser", status: "trial", probeCompleted: true },
    ]);
  });

  it("repairs two invalid automatic technical plans with exact causal feedback, without changing narration or the prior scene", async () => {
    const first = bindChoreography(
      causalPair(),
      "request",
      { cues: [trial, probe] },
      causalProvenance,
    );
    const before = structuredClone(first);
    const invalid = { cues: [request] };
    const { provider, fetchImpl } = setup(invalid, invalid, {
      cues: [success, resumed],
    });
    const onAttemptRejected = vi.fn();
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: first, sceneId: "followup" },
      {
        compactLocal: true,
        technicalContinuity: TECHNICAL_CAUSAL_VERSION,
        onAttemptRejected,
      },
    );
    expect(result.attempts).toBe(3);
    expect(result.cues).toEqual([success, resumed]);
    expect(first).toEqual(before);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const second = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    const repair = JSON.parse(second.messages[1].content);
    expect(repair.repair).toContain(
      "Ordinary traffic cannot use an endpoint in a recovery trial",
    );
    expect(repair.previousRejectedCues).toEqual(invalid);
    expect(onAttemptRejected).toHaveBeenCalledTimes(2);
    expect(onAttemptRejected).toHaveBeenLastCalledWith({
      attempt: 2,
      code: "SCHEMA_INVALID",
      detail: expect.stringContaining(
        "Ordinary traffic cannot use an endpoint in a recovery trial",
      ),
    });
    const terminal = setup(invalid, invalid, invalid);
    await expect(
      proposeNarrationChoreography(
        terminal.provider,
        { manifest: first, sceneId: "followup" },
        { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(terminal.fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("schedules overlapping automatic technical cues inside their original measured caption ranges without another request", async () => {
    const source = bindArchitectureArtwork(input().manifest, "request", 2);
    const before = structuredClone(source);
    const broad = { ...request, endCaptionId: "cue-2" };
    const { provider, fetchImpl } = setup({ cues: [broad, response] });
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: source, sceneId: "request" },
      { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
    );
    expect(result.attempts).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.recoveredWindows).toBe(1);
    expect(result.recoveredPackets).toBe(0);
    expect(result.promptVersion).toContain("/safe-window-v1");
    expect(result.promptVersion.length).toBeLessThanOrEqual(100);
    expect(result.cues).toEqual([request, response]);
    expect(source).toEqual(before);
    expect(
      resolveTechnicalContinuity(
        bindChoreography(
          source,
          "request",
          { cues: result.cues },
          {
            origin: "ai",
            model: result.model,
            promptVersion: result.promptVersion,
            continuity: result.continuity,
          },
        ).scenes,
      ).issues,
    ).toEqual([]);
  });

  it("combines measured timing and blocked-delivery repair under the existing causal validator", async () => {
    const source = bindArchitectureArtwork(input().manifest, "request", 2);
    const failure = {
      ...failed,
      startCaptionId: "cue-2",
      endCaptionId: "cue-2",
    };
    const overlapping = {
      cues: [{ ...request, endCaptionId: "cue-2" }, failure, response],
    };
    const { provider, fetchImpl } = setup(overlapping, overlapping);
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: source, sceneId: "request" },
      { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.recoveredWindows).toBe(1);
    expect(result.recoveredPackets).toBe(1);
    expect(result.promptVersion).toContain("/safe-cues-v1");
    expect(result.promptVersion.length).toBeLessThanOrEqual(100);
    expect(result.cues).toEqual([
      request,
      failure,
      {
        type: "highlight",
        nodeId: "api",
        startCaptionId: "cue-2",
        endCaptionId: "cue-2",
      },
    ]);
  });

  it("does not reorder disjoint reversed actions to force an automatic result", async () => {
    const source = bindArchitectureArtwork(input().manifest, "request", 2);
    const reversed = { cues: [response, request] };
    const { provider, fetchImpl } = setup(reversed, reversed, reversed);
    await expect(
      proposeNarrationChoreography(
        provider,
        { manifest: source, sceneId: "request" },
        { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("does not invent frame capacity for multiple actions in a one-frame caption", async () => {
    const source = bindArchitectureArtwork(input().manifest, "request", 2);
    source.scenes[0]!.captions[0]!.endMs = 120;
    const tooMany = {
      cues: [
        request,
        { ...response, startCaptionId: "cue-1", endCaptionId: "cue-1" },
      ],
    };
    const { provider, fetchImpl } = setup(tooMany, tooMany, tooMany);
    await expect(
      proposeNarrationChoreography(
        provider,
        { manifest: source, sceneId: "request" },
        { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("recovers repeated blocked-delivery errors without inventing a rejection or changing valid traffic", async () => {
    const source = bindArchitectureArtwork(input().manifest, "request", 2);
    const before = structuredClone(source);
    const failure = {
      ...failed,
      startCaptionId: "cue-2",
      endCaptionId: "cue-2",
    };
    const impossible = { cues: [request, failure, response] };
    const { provider, fetchImpl } = setup(impossible, impossible);
    const result = await proposeNarrationChoreography(
      provider,
      { manifest: source, sceneId: "request" },
      { compactLocal: true, technicalContinuity: TECHNICAL_CAUSAL_VERSION },
    );
    expect(result.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.recoveredPackets).toBe(1);
    expect(result.promptVersion).toContain("/safe-traffic-v1");
    expect(result.promptVersion.length).toBeLessThanOrEqual(100);
    expect(result.cues).toEqual([
      request,
      failure,
      {
        type: "highlight",
        nodeId: "api",
        startCaptionId: "cue-2",
        endCaptionId: "cue-2",
      },
    ]);
    const bound = bindChoreography(
      source,
      "request",
      { cues: result.cues },
      {
        origin: "ai",
        model: result.model,
        promptVersion: result.promptVersion,
        continuity: result.continuity,
      },
    );
    expect(resolveTechnicalContinuity(bound.scenes).issues).toEqual([]);
    expect(
      bound.scenes[0]!.choreography?.objectAnimation.plan.events.map(
        (event) => event.type,
      ),
    ).toEqual(["packet", "state", "highlight"]);
    expect(source).toEqual(before);
    expect(bound.scenes[0]!.scene).toEqual(source.scenes[0]!.scene);
    expect(bound.scenes[0]!.architectureArtwork).toEqual(
      source.scenes[0]!.architectureArtwork,
    );
  });

  it("rejects concurrent sender state cues even if the probe sorts first", () => {
    const events = [
      {
        id: "p",
        type: "probe" as const,
        from: "browser",
        to: "api",
        startFrame: 0,
        endFrame: 20,
      },
      {
        id: "t",
        type: "state" as const,
        nodeId: "browser",
        status: "trial" as const,
        startFrame: 0,
        endFrame: 5,
      },
    ];
    expect(
      technicalTrafficIssue(events, [], [], {
        exitTargets: [],
        drawTargets: [],
        disconnectTargets: [],
        causalRecovery: true,
      }),
    ).toContain("completed trial-state cue");
  });

  it("recomputes evidence when predecessor captions are edited", () => {
    const first = bindChoreography(
      causalPair(),
      "request",
      { cues: [trial, probe] },
      causalProvenance,
    );
    const result = bindChoreography(
      first,
      "followup",
      { cues: [success, resumed] },
      causalProvenance,
    );
    const captions = structuredClone(result.scenes[0]!.captions);
    captions[1]!.startMs += 100;
    const updated = replaceSceneCaptions(
      result,
      { expectedManifestId: result.id, sceneId: "request", captions },
      "causal-edit",
    );
    expect(
      resolveTechnicalContinuity(updated.scenes).starts.get("followup"),
    ).toEqual([{ nodeId: "browser", status: "trial", probeCompleted: true }]);
    expect(updated.scenes[1]).toEqual(result.scenes[1]);
  });
});

describe("conceptual architecture emphasis", () => {
  function conceptualInput() {
    const data = input();
    const scene = data.manifest.scenes[0]!.scene;
    if (scene.type !== "diagram" || !("objectVersion" in scene.props))
      throw Error("Expected diagram fixture");
    scene.visualIntent = "conceptual-v1";
    scene.props.animation = "reveal";
    data.manifest = bindArchitectureArtwork(
      VideoManifestSchema.parse(data.manifest),
      data.sceneId,
      2,
    );
    return data;
  }
  const highlight = {
    type: "highlight",
    nodeId: "api",
    startCaptionId: "cue-1",
    endCaptionId: "cue-1",
  } as const;
  const state = { ...highlight, type: "state", status: "failed" };
  it("offers a highlight-only provider grammar and persists no inherited states", async () => {
    const data = conceptualInput(),
      { provider, fetchImpl } = setup({ cues: [highlight] });
    const result = await proposeNarrationChoreography(provider, data, {
      compactLocal: true,
    });
    expect(result.cues).toEqual([highlight]);
    expect(result.continuity).toBeUndefined();
    expect(result.promptVersion).toContain("conceptual-v1");
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.messages[0].content).toContain("NOT a live execution");
    expect(JSON.stringify(body.format)).not.toContain('"packet"');
    expect(JSON.stringify(body.format)).not.toContain('"state"');
    const bound = bindChoreography(
      data.manifest,
      data.sceneId,
      { cues: result.cues },
      {
        origin: "ai",
        model: result.model,
        promptVersion: result.promptVersion,
      },
    );
    expect(VideoManifestSchema.safeParse(bound).success).toBe(true);
    expect(() =>
      bindChoreography(
        data.manifest,
        data.sceneId,
        { cues: [highlight] },
        {
          origin: "ai",
          model: result.model,
          promptVersion: result.promptVersion,
          continuity: TECHNICAL_CAUSAL_VERSION,
        },
      ),
    ).toThrow();
    expect(() =>
      bindChoreography(
        data.manifest,
        data.sceneId,
        { cues: [state] },
        { origin: "creator" },
      ),
    ).toThrow();
    expect(() =>
      bindChoreography(
        data.manifest,
        data.sceneId,
        { cues: [request] },
        { origin: "creator" },
      ),
    ).toThrow();
  });
  it("rejects failed-state and packet proposals before compilation, with two bounded attempts", async () => {
    const data = conceptualInput(),
      { provider, fetchImpl } = setup({ cues: [state] }, { cues: [request] });
    await expect(
      proposeNarrationChoreography(provider, data, { compactLocal: true }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("rejects attempts to use operational continuity for conceptual scenes without inference", async () => {
    const data = conceptualInput(),
      { provider, fetchImpl } = setup();
    await expect(
      proposeNarrationChoreography(provider, data, {
        technicalContinuity: TECHNICAL_CAUSAL_VERSION,
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
