import { describe, expect, it, vi } from "vitest";
import { OllamaProvider } from "@framepilot/ai";
import {
  VideoManifestSchema,
  CacheWorkedExampleSchema,
  cacheExampleDiagram,
  cacheExampleNarration,
  AUTHORED_CACHE_DIRECTOR_VERSION,
  AUTHORED_QUEUE_DIRECTOR_VERSION,
  QueueWorkedExampleSchema,
  queueExampleDiagram,
  queueExampleNarration,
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
    reads: plan.requests.map((request) => {
      const anchor = (action: string) =>
        plan.events.find(
          (e) => e.request === request.id && e.action === action,
        )!.captionId;
      const miss = plan.events.some(
        (e) => e.request === request.id && e.action === "cache-miss",
      );
      const base = {
        requestCaptionId: anchor("send"),
        lookupCaptionId: anchor("cache-lookup"),
        outcomeCaptionId: anchor(miss ? "cache-miss" : "cache-hit"),
        responseCaptionId: anchor("reply"),
      };
      return miss
        ? {
            ...base,
            outcome: "miss-filled" as const,
            databaseReadCaptionId: anchor("call"),
            databaseResultCaptionId: anchor("database-result"),
            fillCaptionId: anchor("cache-fill"),
          }
        : { ...base, outcome: "hit" as const };
    }),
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
        "execution-director-cache-5.0.0",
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
    const first = execution.reads[0]!;
    execution.reads[0] = {
      outcome: "hit",
      requestCaptionId: first.requestCaptionId,
      lookupCaptionId: first.lookupCaptionId,
      outcomeCaptionId: first.outcomeCaptionId,
      responseCaptionId: first.responseCaptionId,
    };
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

describe("declarative single-record read contract", () => {
  async function reject(manifest: VideoManifest, data: unknown) {
    const { provider, fetchImpl } = mockProvider(data);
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
  }
  it("uses authoritative narration and preserves noisy measured caption text", async () => {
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
    expect(result.scenes[0]!.executionBinding?.source.captions).toEqual(
      altered.scenes[0]!.captions,
    );
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(request.messages[0].content).toContain(
      "exact approved narration is authoritative",
    );
    expect(request.options.num_predict).toBe(1024);
    const events = result.scenes[0]!.executionBinding!.plan.events;
    expect(events.map((e) => e.action)).toEqual(
      cacheExecutionFixture().plan.events.map((e) => e.action),
    );
    expect(events.map((e) => e.captionId)).toEqual(
      cacheExecutionFixture().plan.events.map((e) => e.captionId),
    );
  });
  it("rejects a fabricated record label", async () => {
    const { manifest, execution } = fixture();
    await reject(manifest, { ...execution, recordLabel: "customer-927" });
  });
  it("requires a complete miss declaration, including cache population", async () => {
    const { manifest, execution } = fixture();
    const first = execution.reads[0]!;
    if (first.outcome !== "miss-filled")
      throw Error("Expected cache miss fixture.");
    const { fillCaptionId, ...incomplete } = first;
    expect(fillCaptionId).toBeDefined();
    await reject(manifest, {
      ...execution,
      reads: [incomplete, execution.reads[1]],
    });
  });
  it("requires an explicit response anchor", async () => {
    const { manifest, execution } = fixture();
    const { responseCaptionId, ...incomplete } = execution.reads[1]!;
    expect(responseCaptionId).toBeDefined();
    await reject(manifest, {
      ...execution,
      reads: [execution.reads[0], incomplete],
    });
  });
  it("rejects database work on a hit rather than discarding it", async () => {
    const { manifest, execution } = fixture();
    await reject(manifest, {
      ...execution,
      reads: [
        execution.reads[0],
        { ...execution.reads[1], databaseResultCaptionId: "cue-8" },
      ],
    });
  });
  it("rejects the obsolete arbitrary action-list wire", async () => {
    const { manifest, execution } = fixture();
    await reject(manifest, {
      decision: execution.decision,
      recordLabel: execution.recordLabel,
      initiallyCached: false,
      steps: [
        { action: "send", captionId: "cue-1" },
        { action: "reply", captionId: "cue-1" },
      ],
    });
  });
  it("rejects a premature response anchor before fill", async () => {
    const { manifest, execution } = fixture();
    execution.reads[0]!.responseCaptionId =
      execution.reads[0]!.requestCaptionId;
    await reject(manifest, execution);
  });
  it("rejects overlapping or non-distinct request anchors", async () => {
    const { manifest, execution } = fixture();
    execution.reads[1]!.requestCaptionId =
      execution.reads[0]!.responseCaptionId;
    await reject(manifest, execution);
  });
  it("rejects a second miss without eviction after a completed fill", async () => {
    const { manifest, execution } = fixture();
    const second = execution.reads[1]!;
    execution.reads[1] = {
      ...second,
      outcome: "miss-filled",
      databaseResultCaptionId: second.outcomeCaptionId,
      fillCaptionId: second.outcomeCaptionId,
      databaseReadCaptionId: second.outcomeCaptionId,
    };
    await reject(manifest, execution);
  });
  it("rejects a database initiation anchor after the selected return", async () => {
    const { manifest, execution } = fixture();
    const first = execution.reads[0]!;
    if (first.outcome !== "miss-filled")
      throw Error("Expected cache miss fixture.");
    first.databaseReadCaptionId = manifest.scenes[0]!.captions[4]!.id;
    await reject(manifest, execution);
  });
  it("compiles a declared already-cached successful read without database activity", async () => {
    const { manifest, execution } = fixture();
    const hit = execution.reads[1]!;
    const { provider } = mockProvider({
      ...execution,
      initiallyCached: true,
      reads: [hit],
    });
    const result = await planMeasuredChoreography(
      provider,
      manifest,
      signal(),
      undefined,
      options,
    );
    expect(
      result.scenes[0]!.executionBinding!.plan.events.map((e) => e.action),
    ).toEqual(["send", "accept", "cache-lookup", "cache-hit", "reply"]);
  });
  it("compiles the real measured six-cue worked-example shape, with separate semantic choices", async () => {
    const { manifest } = fixture();
    const actual = structuredClone(manifest);
    const entry = actual.scenes[0]!;
    entry.scene.narration =
      "Imagine a user requests a profile. The service checks Redis and finds a miss. It then queries the database, retrieves the record, populates the cache, and returns the data. Subsequent requests for that same profile will result in a cache hit, bypassing the database entirely.";
    // Retained measured timings, corrected text from the qualified alignment.
    // These are synthetic model choices in a source test, not fresh inference.
    const cues = [
      [0, 2600, "Imagine a user requests a profile."],
      [2600, 5260, "The service checks Redis and finds a miss."],
      [5260, 8260, "It then queries the database, retrieves the record,"],
      [8260, 11240, "populates the cache, and returns the data."],
      [11240, 13520, "Subsequent requests for that same profile"],
      [
        13520,
        16780,
        "will result in a cache hit, bypassing the database entirely.",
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
      reads: [
        {
          outcome: "miss-filled",
          requestCaptionId: "cue-1",
          outcomeCaptionId: "cue-2",
          databaseResultCaptionId: "cue-3",
          fillCaptionId: "cue-4",
          responseCaptionId: "cue-4",
        },
        {
          outcome: "hit",
          requestCaptionId: "cue-5",
          outcomeCaptionId: "cue-6",
          responseCaptionId: "cue-6",
        },
      ],
    };
    const { provider, fetchImpl } = mockProvider(data);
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
      binding.plan.events.map(({ action, captionId }) => [action, captionId]),
    ).toEqual([
      ["send", "cue-1"],
      ["accept", "cue-1"],
      ["cache-lookup", "cue-2"],
      ["cache-miss", "cue-2"],
      ["call", "cue-3"],
      ["database-result", "cue-3"],
      ["cache-fill", "cue-4"],
      ["reply", "cue-4"],
      ["send", "cue-5"],
      ["accept", "cue-5"],
      ["cache-lookup", "cue-6"],
      ["cache-hit", "cue-6"],
      ["reply", "cue-6"],
    ]);
    const final = compileBoundExecution(result, bound, binding).compiled.at(
      518,
    );
    expect(final.dataStore?.cachedKeys).toEqual(["profile"]);
    expect(final.counts.completed).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("pre-authored measured mechanism", () => {
  function authoredFixture() {
    const { manifest } = fixture();
    const example = CacheWorkedExampleSchema.parse({
      version: 1,
      title: "Cache-aside reads",
      recordLabel: "product",
      serviceRole: "Product Service",
      request: "A browser requests a product.",
      lookupMiss: "The service checks the cache and finds a miss.",
      databaseResult: "The database returns the product record.",
      fill: "The service stores it in the cache.",
      response: "The browser receives the response.",
      repeatRequest: "A second request asks for the same product.",
      hitResponse:
        "A cache hit returns the record without another database read.",
    });
    const entry = manifest.scenes[0]!;
    entry.scene = {
      id: entry.scene.id,
      type: "diagram",
      estimatedDurationSec: 21,
      narration: cacheExampleNarration(example),
      cacheExample: example,
      props: cacheExampleDiagram(entry.scene.id, example),
    };
    const { version, title, recordLabel, serviceRole, ...phrases } = example;
    void version;
    void title;
    void recordLabel;
    void serviceRole;
    entry.captions = Object.values(phrases).map((text, index) => ({
      id: "cue-" + (index + 1),
      startMs: index * 3000,
      endMs: (index + 1) * 3000,
      text,
    }));
    entry.audioDurationMs = 21000;
    entry.durationInFrames = 630;
    manifest.durationInFrames = 630;
    const asset = manifest.assets[0]!;
    if (asset.kind !== "audio") throw Error("Expected audio");
    asset.durationMs = 21000;
    return VideoManifestSchema.parse(manifest);
  }
  it("uses the actual worker path without asking the model to rediscover the mechanism", async () => {
    const manifest = authoredFixture();
    const { provider, fetchImpl } = mockProvider();
    const result = await planMeasuredChoreography(
      provider,
      manifest,
      signal(),
      undefined,
      { ...options, executionRequired: true },
    );
    const entry = result.scenes[0]!;
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(entry.executionBinding?.promptVersion).toBe(
      AUTHORED_CACHE_DIRECTOR_VERSION,
    );
    expect(entry.scene).toEqual(manifest.scenes[0]!.scene);
    expect(
      compileBoundExecution(result, entry, entry.executionBinding).compiled.at(
        629,
      ).counts.completed,
    ).toBe(2);
    const changed = structuredClone(result);
    changed.scenes[0]!.executionBinding!.plan.events[0]!.captionId = "cue-2";
    expect(VideoManifestSchema.safeParse(changed).success).toBe(false);
  });
  it("rejects a raw caption mismatch without inference or a fallback", async () => {
    const manifest = authoredFixture();
    manifest.scenes[0]!.captions[1]!.text = "The service checks the cash.";
    const { provider, fetchImpl } = mockProvider();
    await expect(
      planMeasuredChoreography(provider, manifest, signal(), undefined, {
        ...options,
        executionRequired: true,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("pre-authored measured queue mechanism", () => {
  function queueFixture(portrait = false) {
    const { manifest } = fixture(portrait);
    const example = QueueWorkedExampleSchema.parse({
      version: 1,
      request: "A client submits a request to the API.",
      enqueue: "The API enqueues the job in the message queue.",
      acknowledge: "The API returns 202 Accepted.",
      receive: "The worker receives the job from the queue.",
      process: "The worker processes the job.",
    });
    const entry = manifest.scenes[0]!;
    entry.scene = {
      id: entry.scene.id,
      type: "diagram",
      estimatedDurationSec: 15,
      narration: queueExampleNarration(example),
      queueExample: example,
      props: queueExampleDiagram("Async request", portrait),
    };
    entry.captions = [
      example.request,
      example.enqueue,
      example.acknowledge,
      example.receive,
      example.process,
    ].map((text, index) => ({
      id: "cue-" + (index + 1),
      startMs: index * 3000,
      endMs: (index + 1) * 3000,
      text,
    }));
    entry.audioDurationMs = 15000;
    entry.durationInFrames = 450;
    manifest.durationInFrames = 450;
    const asset = manifest.assets[0]!;
    if (asset.kind !== "audio") throw Error("Expected audio");
    asset.durationMs = 15000;
    return VideoManifestSchema.parse(manifest);
  }
  it.each([false, true])(
    "compiles the narrated queue without inference or invented completion (portrait=%s)",
    async (portrait) => {
      const manifest = queueFixture(portrait);
      const { provider, fetchImpl } = mockProvider();
      const result = await planMeasuredChoreography(
        provider,
        manifest,
        signal(),
        undefined,
        { ...options, executionRequired: true },
      );
      const entry = result.scenes[0]!;
      const binding = entry.executionBinding!;
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(binding.promptVersion).toBe(AUTHORED_QUEUE_DIRECTOR_VERSION);
      expect(binding.plan.events.map((e) => e.action)).toEqual([
        "send",
        "accept",
        "enqueue",
        "acknowledge",
        "start-work",
        "process",
      ]);
      const state = compileBoundExecution(result, entry, binding).compiled.at(
        449,
      );
      expect(state.counts.acknowledged).toBe(1);
      expect(state.counts.running).toBe(1);
      expect(state.counts.completed).toBe(0);
      const changed = structuredClone(result);
      changed.scenes[0]!.executionBinding!.plan.events[0]!.captionId = "cue-2";
      expect(VideoManifestSchema.safeParse(changed).success).toBe(false);
    },
  );
  it("fails closed on unmatched captions, without requesting an AI replacement", async () => {
    const manifest = queueFixture();
    manifest.scenes[0]!.captions[2]!.text = "The API returns an error.";
    const { provider, fetchImpl } = mockProvider();
    await expect(
      planMeasuredChoreography(provider, manifest, signal(), undefined, {
        ...options,
        executionRequired: true,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
