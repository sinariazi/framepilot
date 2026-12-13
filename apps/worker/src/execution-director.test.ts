import { describe, expect, it, vi } from "vitest";
import { OllamaProvider } from "@framepilot/ai";
import {
  VideoManifestSchema,
  compileBoundExecution,
  executionEligible,
  replaceSceneCaptions,
  type VideoManifest,
} from "@framepilot/schemas";
import { validateNarratedManifest } from "@framepilot/video/contracts";
import {
  splitIllustratedNarration,
  selectNarratedRender,
} from "@framepilot/video/narrated-illustration-contracts";
import { cacheExecutionFixture } from "../../../packages/schemas/src/channel-cache-execution.fixture.ts";
import { semanticProfile } from "../../../packages/schemas/src/channel-semantic-plan.fixture.ts";
import { standardArchitectureConcepts } from "../../cli/src/stage-standard-architecture.ts";
import {
  automaticallyChoreograph,
  planMeasuredChoreography,
} from "./measured-choreography.ts";
import { replaceRegeneratedScene } from "./regenerated-scene.ts";

function fixture(portrait = false) {
  const { source, plan } = cacheExecutionFixture();
  const scene = {
    id: source.sceneId,
    type: "diagram",
    estimatedDurationSec: 26,
    narration: source.captions.map((c) => c.text).join(" "),
    props: {
      objectVersion: 1,
      title: plan.title,
      layout: "horizontal",
      animation: "flow",
      nodes: plan.actors.map(({ id, label }) => ({
        id,
        label,
        kind:
          id === "client" ? "computer" : id === "db" ? "database" : "server",
      })),
      edges: plan.routes,
      groups: [],
    },
  };
  const manifest = VideoManifestSchema.parse({
    schemaVersion: 1,
    id: "execution-manifest",
    projectId: "execution-project",
    revisionId: source.revisionId,
    title: plan.title,
    componentVersion: "0.1.0",
    seed: 42,
    theme: semanticProfile.theme,
    format: {
      width: portrait ? 1080 : 1920,
      height: portrait ? 1920 : 1080,
      fps: source.fps,
    },
    durationInFrames: source.durationInFrames,
    assets: [
      {
        schemaVersion: 1,
        id: source.audioAssetId,
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: source.audioDurationMs,
        sha256: source.audioSha256,
        sizeBytes: 1000,
        createdAt: "2026-12-13T10:00:00Z",
        provenance: { source: "generated" },
      },
    ],
    scenes: [
      {
        scene,
        startFrame: 0,
        durationInFrames: source.durationInFrames,
        audioAssetId: source.audioAssetId,
        audioDurationMs: source.audioDurationMs,
        captions: source.captions,
        assetIds: [],
        transition: { type: "cut" },
      },
    ],
  });
  const execution = {
    decision: "cache-read" as const,
    recordLabel: "product",
    initiallyCached: false,
    steps: plan.events
      .filter((event) => event.action !== "accept" && event.action !== "call")
      .map(({ action, captionId, request }) => ({
        action,
        captionId,
        ...(action === "database-result"
          ? {
              readCaptionId: plan.events.find(
                (event) => event.request === request && event.action === "call",
              )!.captionId,
            }
          : {}),
      })),
  };
  return { manifest, execution };
}

function mockProvider(...responses: unknown[]) {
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
const signal = () => new AbortController().signal;
const options = { executionDirector: true, requireStandardArtwork: true };
async function selected(portrait = false) {
  const { manifest, execution } = fixture(portrait);
  const { provider, fetchImpl } = mockProvider(execution);
  const result = await planMeasuredChoreography(
    provider,
    manifest,
    signal(),
    undefined,
    options,
  );
  return { manifest, execution, result, fetchImpl };
}

describe("measured automatic execution director", () => {
  it.each([false, true])(
    "binds a model-selected plan without changing approved source (portrait=%s)",
    async (portrait) => {
      const { manifest, result, fetchImpl } = await selected(portrait);
      const entry = result.scenes[0]!;
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(entry.executionBinding?.model).toBe("gemma4:12b");
      expect(entry.executionBinding?.promptVersion).toBe(
        "execution-director-cache-4.0.0",
      );
      expect(entry.executionBinding?.plan.cacheAside?.records).toEqual([
        { key: "product", value: "Illustrative record" },
      ]);
      expect(entry.choreography).toBeUndefined();
      expect(entry.scene).toEqual(manifest.scenes[0]!.scene);
      expect(manifest.scenes[0]!.executionBinding).toBeUndefined();
      expect(automaticallyChoreograph(entry)).toBe(false);
      const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
      expect(body.think).toBe(false);
      expect(body.model).toBe("gemma4:12b");
      const creative = JSON.parse(body.messages[1].content);
      expect(creative.routes).toEqual(entry.executionBinding!.plan.routes);
      expect(
        creative.captions.every(
          (c: Record<string, unknown>) =>
            Object.keys(c).sort().join(",") === "id,text",
        ),
      ).toBe(true);
      expect(body.messages[1].content).not.toContain("audioSha256");
      expect(validateNarratedManifest(result, "burned-in")).toEqual(result);
      expect(selectNarratedRender(result, "sidecar").manifest).toEqual(result);
      const split = splitIllustratedNarration(result, "burned-in");
      expect(split.visuals.scenes[0]!.executionBinding).toBeUndefined();
      expect(split.narration.scenes[0]!.executionBinding).toEqual(
        entry.executionBinding,
      );
      expect(standardArchitectureConcepts(result)).toEqual([
        "generic:database",
        "generic:desktop",
        "generic:server",
      ]);
      const compiled = compileBoundExecution(
        result,
        entry,
        entry.executionBinding,
      ).compiled;
      expect(
        compiled.at(result.durationInFrames - 1).dataStore?.cachedKeys,
      ).toEqual(["product"]);
    },
  );

  it("fails closed on a model-invented cache hit without further inference", async () => {
    const { manifest, execution } = fixture();
    const miss = execution.steps.find(
      (event) => event.action === "cache-miss",
    )!;
    miss.action = "cache-hit";
    const { provider, fetchImpl } = mockProvider(execution);
    const before = structuredClone(manifest);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(manifest).toEqual(before);
  });

  it("allows explicit decline to the existing choreography without inventing a plan", async () => {
    const { manifest } = fixture();
    const { provider, fetchImpl } = mockProvider(
      { decision: "decline", reason: "unsupported-mechanism" },
      {
        cues: [
          {
            type: "packet",
            edge: "client:service",
            startCaptionId: "cue-1",
            endCaptionId: "cue-1",
          },
        ],
      },
    );
    const onScene = vi.fn();
    const result = await planMeasuredChoreography(
      provider,
      manifest,
      signal(),
      undefined,
      {
        ...options,
        technicalContinuity: false,
        onScene,
      },
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.scenes[0]!.executionBinding).toBeUndefined();
    expect(result.scenes[0]!.choreography).toBeDefined();
    expect(onScene).toHaveBeenCalledWith(
      expect.objectContaining({ executionDecision: "declined" }),
    );
  });

  it("rejects stale scene, source, theme, format and route identities", async () => {
    const { result } = await selected();
    const mutations: ((value: VideoManifest) => void)[] = [
      (value) => {
        value.scenes[0]!.scene.narration += " Changed.";
      },
      (value) => {
        value.assets[0]!.sha256 = "b".repeat(64);
      },
      (value) => {
        value.scenes[0]!.captions[0]!.text += " Changed.";
      },
      (value) => {
        value.theme.accent = "#112233";
      },
      (value) => {
        value.format.width = 1080;
        value.format.height = 1920;
      },
      (value) => {
        value.scenes[0]!.executionBinding!.plan.routes.reverse();
      },
    ];
    for (const mutate of mutations) {
      const altered = structuredClone(result);
      mutate(altered);
      expect(VideoManifestSchema.safeParse(altered).success).toBe(false);
    }
  });

  it("retimes unchanged caption anchors and refuses changed text", async () => {
    const { result } = await selected();
    const entry = result.scenes[0]!;
    const captions = structuredClone(entry.captions);
    captions[0]!.endMs -= 100;
    const edited = replaceSceneCaptions(
      result,
      {
        expectedManifestId: result.id,
        sceneId: entry.scene.id,
        captions,
      },
      "new-caption-manifest",
    );
    expect(edited.scenes[0]!.executionBinding?.source.captions).toEqual(
      captions,
    );
    expect(result.scenes[0]!.executionBinding?.source.captions).toEqual(
      entry.captions,
    );
    captions[0]!.text += " Changed.";
    expect(() =>
      replaceSceneCaptions(
        result,
        { expectedManifestId: result.id, sceneId: entry.scene.id, captions },
        "bad-caption-manifest",
      ),
    ).toThrow(/Execution motion/);
  });

  it("replans measured regeneration and refuses a decline for a required execution scene", async () => {
    const { result, execution } = await selected();
    const entry = result.scenes[0]!;
    const old = result.assets[0]!;
    if (old.kind !== "audio") throw Error("Expected audio");
    const audio = { ...old, id: "replacement-audio", sha256: "b".repeat(64) };
    const regenerated = replaceRegeneratedScene(
      result,
      entry.scene.id,
      audio,
      entry.captions,
      "regenerated",
      "narration",
    );
    expect(regenerated.scenes[0]!.executionBinding).toBeUndefined();
    const { provider } = mockProvider(execution);
    const next = await planMeasuredChoreography(
      provider,
      regenerated,
      signal(),
      entry.scene.id,
      {
        executionDirector: true,
        executionRequired: true,
      },
    );
    expect(next.scenes[0]!.executionBinding?.source.audioSha256).toBe(
      audio.sha256,
    );
    expect(entry.executionBinding?.source.audioSha256).toBe(old.sha256);
    const declined = mockProvider({
      decision: "decline",
      reason: "unsupported-mechanism",
    });
    await expect(
      planMeasuredChoreography(
        declined.provider,
        regenerated,
        signal(),
        entry.scene.id,
        {
          executionDirector: true,
          executionRequired: true,
        },
      ),
    ).rejects.toThrow();
    expect(declined.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("leaves adjacent compatible worlds and existing bindings on their prior path", async () => {
    const { manifest, result } = await selected();
    const entry = manifest.scenes[0]!;
    const adjacent = VideoManifestSchema.parse({
      ...manifest,
      durationInFrames: manifest.durationInFrames * 2,
      scenes: [
        entry,
        {
          ...entry,
          scene: { ...entry.scene, id: "adjacent" },
          startFrame: entry.durationInFrames,
        },
      ],
    });
    expect(executionEligible(adjacent, adjacent.scenes[0]!)).toBe(false);
    expect(executionEligible(adjacent, adjacent.scenes[1]!)).toBe(false);
    const { provider, fetchImpl } = mockProvider();
    expect(
      await planMeasuredChoreography(
        provider,
        result,
        signal(),
        undefined,
        options,
      ),
    ).toEqual(result);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("compact cache director contract", () => {
  it("preserves noisy measured caption text and uses approved narration for meaning", async () => {
    const { manifest, execution } = fixture();
    const altered = structuredClone(manifest);
    altered.scenes[0]!.captions[1]!.text =
      "The cash misses because the record is not stored there.";
    const { provider, fetchImpl } = mockProvider(execution);
    const result = await planMeasuredChoreography(
      provider,
      altered,
      signal(),
      undefined,
      options,
    );
    const entry = result.scenes[0]!;
    expect(entry.executionBinding?.source.captions).toEqual(
      altered.scenes[0]!.captions,
    );
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(request.messages[0].content).toContain(
      "exact approved narration is authoritative",
    );
    expect(request.options.num_predict).toBe(1536);
    expect(
      entry.executionBinding?.plan.events
        .filter((event) => event.action !== "accept" && event.action !== "call")
        .map(({ action, captionId }) => ({ action, captionId })),
    ).toEqual(
      execution.steps.map(({ action, captionId }) => ({ action, captionId })),
    );
  });
  it("rejects a fabricated record label rather than injecting concrete data", async () => {
    const { manifest, execution } = fixture();
    execution.recordLabel = "customer-927";
    const { provider, fetchImpl } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("does not insert missing model-authored events", async () => {
    const { manifest, execution } = fixture();
    execution.steps = execution.steps.filter(
      (step) => step.action !== "cache-fill",
    );
    const { provider, fetchImpl } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("semantic cache lifecycle expansion", () => {
  it("expands exactly the retained model's ten milestone shape into thirteen actions", async () => {
    const { manifest } = fixture();
    const actual = structuredClone(manifest);
    const entry = actual.scenes[0]!;
    entry.scene.narration =
      "Imagine a user requests a profile. The service checks Redis and finds a miss. It then queries the database, retrieves the record, populates the cache, and returns the data. Subsequent requests for that same profile will result in a cache hit, bypassing the database entirely.";
    // Reproduce the six real cue texts and measured times from the failed run.
    const cues = [
      [0, 2600, "Imagine a user request a profile."],
      [2600, 5260, "The service checks Ritties and finds a miss."],
      [5260, 8260, "It then queers the database, retrieves the record,"],
      [8260, 11240, "populates the cache, and returns the data."],
      [11240, 13520, "Subsequent requests for that same profile"],
      [
        13520,
        16780,
        "will result in a cache hit by passing the database entirely.",
      ],
    ] as const;
    entry.captions = cues.map(([startMs, endMs, text], index) => ({
      id: "cue-" + (index + 1),
      startMs,
      endMs,
      text,
    }));
    entry.audioDurationMs = 17278;
    entry.durationInFrames = 519;
    actual.durationInFrames = 519;
    const asset = actual.assets[0]!;
    if (asset.kind !== "audio") throw Error("Expected audio");
    asset.durationMs = 17278;
    const data = {
      decision: "cache-read",
      recordLabel: "profile",
      initiallyCached: false,
      requests: [
        {
          steps: [
            { action: "send", captionId: "cue-1" },
            { action: "cache-lookup", captionId: "cue-2" },
            { action: "cache-miss", captionId: "cue-2" },
            { action: "database-result", captionId: "cue-3" },
            { action: "cache-fill", captionId: "cue-4" },
            { action: "reply", captionId: "cue-4" },
          ],
        },
        {
          steps: [
            { action: "send", captionId: "cue-5" },
            { action: "cache-lookup", captionId: "cue-6" },
            { action: "cache-hit", captionId: "cue-6" },
            { action: "reply", captionId: "cue-6" },
          ],
        },
      ],
    };
    const { requests, ...header } = data;
    const { provider, fetchImpl } = mockProvider({
      ...header,
      steps: requests.flatMap((request) => request.steps),
    });
    const result = await planMeasuredChoreography(
      provider,
      VideoManifestSchema.parse(actual),
      signal(),
      undefined,
      options,
    );
    const bound = result.scenes[0]!,
      binding = bound.executionBinding!;
    expect(binding.plan.events).toHaveLength(13);
    expect(
      binding.plan.events
        .filter((event) => event.action === "accept")
        .map((event) => event.captionId),
    ).toEqual(["cue-1", "cue-5"]);
    expect(
      binding.plan.events
        .filter((event) => event.action === "call")
        .map((event) => event.captionId),
    ).toEqual(["cue-3"]);
    expect(
      binding.plan.events
        .filter((event) => event.action !== "accept" && event.action !== "call")
        .map(({ action, captionId }) => ({ action, captionId })),
    ).toEqual(data.requests.flatMap((request) => request.steps));
    expect(
      compileBoundExecution(result, bound, binding).compiled.at(518).dataStore
        ?.cachedKeys,
    ).toEqual(["profile"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("uses the distinct narrated read anchor when provided", async () => {
    const { manifest, execution } = fixture();
    const { provider } = mockProvider(execution);
    const result = await planMeasuredChoreography(
      provider,
      manifest,
      signal(),
      undefined,
      options,
    );
    const events = result.scenes[0]!.executionBinding!.plan.events;
    expect(events.find((event) => event.action === "call")?.captionId).toBe(
      manifest.scenes[0]!.captions[2]!.id,
    );
    expect(
      events.find((event) => event.action === "database-result")?.captionId,
    ).toBe(manifest.scenes[0]!.captions[3]!.id);
  });
  it("rejects a database initiation anchor after the selected return", async () => {
    const { manifest, execution } = fixture();
    execution.steps.find(
      (step) => step.action === "database-result",
    )!.readCaptionId = manifest.scenes[0]!.captions[4]!.id;
    const { provider } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
});

describe("flat cache milestones and explicit request boundaries", () => {
  it("compiles the latest real proposal's three groups and nine milestones into two complete requests", async () => {
    const { manifest } = fixture();
    const actual = structuredClone(manifest);
    const entry = actual.scenes[0]!;
    entry.scene.narration =
      "Imagine a user requests a profile. The service checks Redis and finds a miss. It then queries the database, retrieves the record, populates the cache, and returns the data. Subsequent requests for that same profile will result in a cache hit, bypassing the database entirely.";
    const cues = [
      [0, 2600, "Imagine a user request a profile."],
      [2600, 5260, "The service checks Ritties and finds a miss."],
      [5260, 8260, "It then queers the database, retrieves the record,"],
      [8260, 11240, "populates the cache, and returns the data."],
      [11240, 13520, "Subsequent requests for that same profile"],
      [
        13520,
        16780,
        "will result in a cache hit by passing the database entirely.",
      ],
    ] as const;
    entry.captions = cues.map(([startMs, endMs, text], index) => ({
      id: "cue-" + (index + 1),
      startMs,
      endMs,
      text,
    }));
    entry.audioDurationMs = 17278;
    entry.durationInFrames = 519;
    actual.durationInFrames = 519;
    const asset = actual.assets[0]!;
    if (asset.kind !== "audio") throw Error("Expected audio");
    asset.durationMs = 17278;
    // Exact semantic steps retained from the failed 0ktjIx response.
    const groups = [
      [
        { action: "send", captionId: "cue-1" },
        { action: "cache-lookup", captionId: "cue-2" },
      ],
      [
        { action: "cache-miss", captionId: "cue-2" },
        {
          action: "database-result",
          captionId: "cue-3",
          readCaptionId: "cue-3",
        },
        { action: "cache-fill", captionId: "cue-4" },
        { action: "reply", captionId: "cue-4" },
      ],
      [
        { action: "send", captionId: "cue-5" },
        { action: "cache-hit", captionId: "cue-6" },
        { action: "reply", captionId: "cue-6" },
      ],
    ];
    const { provider, fetchImpl } = mockProvider({
      decision: "cache-read",
      recordLabel: "profile",
      initiallyCached: false,
      steps: groups.flat(),
    });
    const result = await planMeasuredChoreography(
      provider,
      VideoManifestSchema.parse(actual),
      signal(),
      undefined,
      options,
    );
    const bound = result.scenes[0]!,
      binding = bound.executionBinding!;
    expect(binding.plan.requests).toHaveLength(2);
    expect(binding.plan.events).toHaveLength(13);
    expect(
      binding.plan.events
        .filter((event) => event.action === "cache-lookup")
        .map((event) => event.captionId),
    ).toEqual(["cue-2", "cue-6"]);
    expect(
      binding.plan.events
        .filter((event) => event.request === "request-2")
        .map((event) => event.action),
    ).toEqual(["send", "accept", "cache-lookup", "cache-hit", "reply"]);
    expect(
      compileBoundExecution(result, bound, binding).compiled.at(518).dataStore
        ?.cachedKeys,
    ).toEqual(["profile"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("rejects orphan milestones without inventing a request", async () => {
    const { manifest, execution } = fixture();
    execution.steps.shift();
    const { provider } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("rejects a new request without an explicit previous reply", async () => {
    const { manifest, execution } = fixture();
    execution.steps.splice(
      execution.steps.findIndex((step) => step.action === "reply"),
      1,
    );
    const { provider } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("rejects a second miss against the cache populated by the first request", async () => {
    const { manifest, execution } = fixture();
    execution.steps.find((step) => step.action === "cache-hit")!.action =
      "cache-miss";
    const { provider } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("rejects a missing final reply instead of fabricating completion", async () => {
    const { manifest, execution } = fixture();
    execution.steps.pop();
    const { provider } = mockProvider(execution);
    await expect(
      planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        options,
      ),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
});
