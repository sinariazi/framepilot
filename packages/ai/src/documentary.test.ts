import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  CreativeBriefSchema,
  HOSTED_MODEL_CATALOG,
  supportsInitialDraftDuration,
  APPROVED_LOCAL_MODEL,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  standardTechnicalArtworkIssue,
} from "@framepilot/schemas";
import { standardRoutePairs } from "./model-diagram-schema.ts";
import {
  benchmarkNextDocumentarySection,
  documentarySectionDurations,
  generateDocumentaryDraft,
  HostedHybridRecoverySchema,
  type DocumentaryCheckpoint,
} from "./documentary.ts";
import { generateDraft, wordCount } from "./generation.ts";
import { DOCUMENTARY_VISUAL_PLANNING_VERSION } from "./documentary-visual-policy.ts";
import {
  DOCUMENTARY_PACING_PROFILE,
  DOCUMENTARY_PACING_MARKER,
  productionNarrationBudget,
} from "./pacing.ts";
import {
  GatewayProvider,
  GPT5_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
} from "./gateway.ts";
import { AiError, type AiProvider, type GenerationRequest } from "./types.ts";

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "How computer systems work",
  audience: "Beginners",
  language: "en",
  tone: "educational",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
});
const model = "qwen3:4b";
const digest = "a".repeat(64);

function provider(
  failAt?: number,
  duplicate?: "once" | "twice" | "always" | "within" | "length" | "headings",
  calibrated = false,
  technical = false,
) {
  const selectedModel = technical ? APPROVED_LOCAL_MODEL : model;
  const calls: GenerationRequest<unknown>[] = [];
  let section = 0;
  let duplicateAttempts = 0;
  let script: { id: string; heading: string; narration: string }[] = [];
  const ai: AiProvider = {
    listModels: async () => [{ name: selectedModel, digest }],
    unload: async () => {},
    async generate<T>(request: GenerationRequest<T>) {
      calls.push(request);
      const message = request.messages.at(-1)!.content;
      let value: unknown;
      if (message.startsWith("{")) {
        const input = JSON.parse(message);
        value = {
          title: "Computer systems",
          thesis: "Components cooperate through well-defined boundaries.",
          terminology: ["component", "boundary"],
          sections: Array.from({ length: input.sectionCount }, (_, index) => ({
            heading: "Heading " + index,
            objective: "Explain aspect " + index,
          })),
        };
      } else {
        const context = JSON.parse(
          message.split("Documentary context data: ")[1]!,
        );
        section = context.sectionIndex;
        if (section === failAt)
          throw new AiError("UNAVAILABLE", "Test interruption.");
        if (message.includes("Create exactly ")) {
          script = Array.from({ length: 8 }, (_, index) => ({
            id: "scene-" + index,
            heading: "Section " + section + " detail " + index,
            narration:
              "Section " +
              section +
              " detail " +
              index +
              " explores a distinct component. A clear interface keeps implementation separate so other parts can rely on predictable behavior over time." +
              (calibrated
                ? " Its contract describes expected inputs, outputs, errors, and the responsibility of each participant."
                : ""),
          }));
          if (
            section === 3 &&
            duplicate &&
            (duplicate !== "once" || duplicateAttempts === 0) &&
            (duplicate !== "twice" || duplicateAttempts < 2)
          ) {
            duplicateAttempts++;
            if (duplicate === "length") {
              script[7]!.narration += " More content.".repeat(80);
            } else if (duplicate === "headings") {
              for (const item of script)
                item.heading = item.heading.replace("Section 3", "Section 2");
            } else {
              script[7]!.narration =
                duplicate === "within"
                  ? script[0]!.narration
                  : script[7]!.narration.replace("Section 3", "Section 2");
            }
          }
          value = {
            schemaVersion: 1,
            title: "Section " + section,
            language: "en",
            segments: script,
          };
        } else {
          value = {
            scenes: script.map((segment) =>
              technical
                ? {
                    id: segment.id,
                    type: "diagram",
                    props: {
                      objectVersion: 1,
                      title: segment.heading,
                      layout: "horizontal",
                      animation: "reveal",
                      nodes: [
                        { id: "api", kind: "api", label: "API" },
                        { id: "queue", kind: "queue", label: "Message Queue" },
                      ],
                      groups: [],
                      routes: Object.fromEntries(
                        standardRoutePairs.map(([key]) => [key, false]),
                      ),
                    },
                  }
                : {
                    id: segment.id,
                    type: "typography",
                    props: { headline: segment.heading, animation: "fade-up" },
                  },
            ),
          };
        }
      }
      return {
        data: request.validator.parse(value),
        model: selectedModel,
        metrics: {
          elapsedMs: 100,
          attempts: 1,
          promptTokens: 100,
          outputTokens: 200,
          reasoningRemoved: false,
        },
      };
    },
  };
  return { ai, calls };
}

describe("bounded documentary generation", () => {
  it("uses the existing technical artwork section generator and resumes the exact policy without new inference", async () => {
    const input = {
      ...brief,
      documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
    };
    const options = {
      model: APPROVED_LOCAL_MODEL,
      pacingProfileId: DOCUMENTARY_PACING_PROFILE.id,
    };
    const { ai, calls } = provider(undefined, undefined, true, true);
    let saved: DocumentaryCheckpoint | undefined;
    const result = await generateDocumentaryDraft(ai, input, {
      ...options,
      onCheckpoint: async (value) => {
        saved = value;
      },
    });
    expect(result.storyboard.scenes).toHaveLength(64);
    expect(result.promptVersion).toContain(TECHNICAL_DOCUMENTARY_VISUAL_POLICY);
    expect(
      standardTechnicalArtworkIssue(
        result.storyboard.scenes.map((scene) => ({ scene })),
      ),
    ).toBeUndefined();
    expect(saved?.visualPlanningVersion).toBe(
      TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
    );
    expect(
      calls
        .slice(1)
        .every(
          (call) =>
            !call.messages[0]?.content.includes("Prefer honest typography"),
        ),
    ).toBe(true);
    const next = provider(undefined, undefined, true, true);
    expect(
      await generateDocumentaryDraft(next.ai, input, {
        ...options,
        resume: saved,
      }),
    ).toEqual(result);
    expect(next.calls).toHaveLength(0);
    const invalid = structuredClone(saved!);
    const scene = invalid.sections[0]!.storyboard.scenes[0]!;
    if (scene.type !== "diagram" || !("objectVersion" in scene.props))
      throw new Error("Expected semantic diagram fixture.");
    scene.props.nodes[1]!.label = "Unsupported Queue Role";
    await expect(
      generateDocumentaryDraft(next.ai, input, { ...options, resume: invalid }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(next.calls).toHaveLength(0);
    await expect(
      generateDocumentaryDraft(next.ai, input, { model: APPROVED_LOCAL_MODEL }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      generateDocumentaryDraft(next.ai, brief, { ...options, resume: saved }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });
  it.each([false, true])(
    "uses the authorized GPT-5 Gateway with the same technical slot planner and original pacing contract (settled length repair=%s)",
    async (truncate) => {
      const input = {
        ...brief,
        documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
      };
      const fixture = provider(undefined, undefined, true, true);
      const usage = vi.fn();
      const requests: {
        max_tokens: number;
        reasoning: { effort: string };
        messages: { role: string; content: string }[];
      }[] = [];
      const gateway = new GatewayProvider({
        authorized: true,
        apiKey: "test-key-not-real",
        model: GPT5_DIRECTOR_MODEL,
        rates: {
          inputNanoUsd: 1250,
          outputNanoUsd: 10000,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
        budgetNanoUsd: 4_000_000_000,
        recordUsage: usage,
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body));
          requests.push(body);
          if (truncate && [2, 4].includes(requests.length)) {
            return new Response(
              JSON.stringify({
                model: GPT5_DIRECTOR_MODEL,
                choices: [
                  {
                    finish_reason: "length",
                    message: { role: "assistant", content: "" },
                  },
                ],
                usage: {
                  prompt_tokens: 100,
                  completion_tokens: body.max_tokens,
                  completion_tokens_details: {
                    reasoning_tokens: body.max_tokens,
                  },
                },
              }),
            );
          }
          const result = await fixture.ai.generate({
            messages: body.messages.slice(-2),
            validator: z.unknown(),
            jsonSchema: {},
          });
          return new Response(
            JSON.stringify({
              model: GPT5_DIRECTOR_MODEL,
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content: JSON.stringify(result.data),
                  },
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            }),
          );
        },
      });
      let saved: DocumentaryCheckpoint | undefined;
      const options = {
        model: GPT5_DIRECTOR_MODEL,
        hosted: true as const,
        pacingProfileId: DOCUMENTARY_PACING_PROFILE.id,
      };
      const result = await generateDocumentaryDraft(gateway, input, {
        ...options,
        onCheckpoint: async (value) => {
          saved = value;
        },
      });
      expect(result.storyboard.scenes).toHaveLength(64);
      expect(result.promptVersion).toContain(
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
      );
      expect(result.promptVersion.length).toBeLessThanOrEqual(80);
      expect(result.generation.storyboard.model).toBe(GPT5_DIRECTOR_MODEL);
      expect(result.documentary.hostedIdentity?.provider).toBe(
        "vercel-ai-gateway",
      );
      expect(saved?.modelDigest).toBeUndefined();
      expect(saved?.sections).toHaveLength(8);
      expect(
        standardTechnicalArtworkIssue(
          result.storyboard.scenes.map((scene) => ({ scene })),
        ),
      ).toBeUndefined();
      const count = truncate ? 19 : 17;
      expect(requests).toHaveLength(count);
      expect(requests.map((request) => request.max_tokens)).toEqual(
        truncate
          ? [
              8192,
              8192,
              16384,
              16384,
              16384,
              ...Array.from({ length: 7 }, () => [8192, 16384]).flat(),
            ]
          : [8192, ...Array.from({ length: 8 }, () => [8192, 16384]).flat()],
      );
      expect(requests.map((request) => request.reasoning.effort)).toEqual(
        truncate
          ? [
              "medium",
              "low",
              "minimal",
              "low",
              "minimal",
              ...Array(14).fill("low"),
            ]
          : ["medium", ...Array(16).fill("low")],
      );
      expect(usage).toHaveBeenCalledTimes(count * 2);
      if (truncate) {
        expect(saved?.sections[0]?.generation.script.attempts).toBe(2);
        expect(saved?.sections[0]?.generation.storyboard.attempts).toBe(2);
      }
      await expect(
        generateDocumentaryDraft(gateway, input, { ...options, resume: saved }),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
      expect(requests).toHaveLength(count);
    },
  );
  it("reuses the settled hybrid outline and first script before any new inference", async () => {
    const input = {
      ...brief,
      documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
    };
    const fixture = provider(undefined, undefined, true, true);
    const local = provider(undefined, undefined, true, true);
    const rates = {
      inputNanoUsd: 1250,
      outputNanoUsd: 10000,
      verifiedDate: new Date().toISOString().slice(0, 10),
    };
    const fetchImpl = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        const result = await fixture.ai.generate({
          messages: body.messages.slice(-2),
          validator: z.unknown(),
          jsonSchema: {},
        });
        return new Response(
          JSON.stringify({
            model: GPT5_DIRECTOR_MODEL,
            choices: [
              {
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify(result.data),
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 20 },
          }),
        );
      },
    );
    const gateway = new GatewayProvider({
      recordUsage: vi.fn(),
      authorized: true,
      apiKey: "test-key-not-real",
      model: GPT5_DIRECTOR_MODEL,
      rates,
      budgetNanoUsd: 4_000_000_000,
      fetchImpl,
    });
    const options = {
      model: GPT5_DIRECTOR_MODEL,
      hosted: true as const,
      hybridLocal: local.ai,
      pacingProfileId: DOCUMENTARY_PACING_PROFILE.id,
    };
    const interrupted = new Error("stop after accepted raw script");
    let checkpoint: DocumentaryCheckpoint | undefined;
    let scriptDraft: unknown;
    await expect(
      generateDocumentaryDraft(gateway, input, {
        ...options,
        onCheckpoint: async (value) => {
          checkpoint = value;
        },
        onHybridStage: (event) => {
          if (event.stage === "script-draft") {
            scriptDraft = event.result;
            throw interrupted;
          }
        },
      }),
    ).rejects.toBe(interrupted);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(local.calls).toHaveLength(0);
    expect(checkpoint?.sections).toHaveLength(0);
    expect(scriptDraft).toBeDefined();

    const noFetch = vi.fn(async () => {
      throw new Error("Unexpected paid request");
    });
    const resumedGateway = new GatewayProvider({
      recordUsage: vi.fn(),
      authorized: true,
      apiKey: "test-key-not-real",
      model: GPT5_DIRECTOR_MODEL,
      rates,
      budgetNanoUsd: 2_070_000_000,
      fetchImpl: noFetch,
    });
    const recovery = {
      checkpoint,
      partial: {
        sectionIndex: 0,
        scriptDraft,
        narrationRepairs: [],
        visuals: [],
      },
    };
    const reemit = vi.fn(async () => {});
    await expect(
      generateDocumentaryDraft(resumedGateway, input, {
        ...options,
        hostedRecovery: recovery,
        onCheckpoint: reemit,
        onHybridStage: (event) => {
          expect(event.stage).toBe("script-draft");
          expect(event.result).toEqual(scriptDraft);
          throw interrupted;
        },
      }),
    ).rejects.toBe(interrupted);
    expect(reemit).toHaveBeenCalledWith(checkpoint);
    expect(noFetch).not.toHaveBeenCalled();
    expect(local.calls).toHaveLength(0);

    await expect(
      generateDocumentaryDraft(resumedGateway, input, {
        ...options,
        hostedRecovery: {
          ...recovery,
          checkpoint: {
            ...checkpoint,
            hybridAuthoring: {
              ...checkpoint!.hybridAuthoring,
              localDigest: "b".repeat(64),
            },
          },
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(noFetch).not.toHaveBeenCalled();

    // Reproduce the final-chapter failure with a genuinely overlong retained
    // raw script. No provider is contacted outside these in-memory fixtures.
    const overlong = HostedHybridRecoverySchema.parse(recovery);
    overlong.partial!.scriptDraft.data.segments.forEach((segment, index) => {
      segment.narration = Array.from(
        { length: index === 0 ? 123 : 37 },
        (_, word) => "detail" + index + "word" + word,
      ).join(" ");
    });
    const failedLocal: AiProvider = {
      ...local.ai,
      async generate() {
        throw new AiError("SCHEMA_INVALID", "Local edit failed word count.");
      },
    };
    const correctiveRequests: {
      rejectedDraftWords: number;
      desiredWordChange: number;
      budget: { targetWords: number; minWords: number; maxWords: number };
    }[] = [];
    const correctionFetch = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        const request = JSON.parse(body.messages.at(-1).content);
        correctiveRequests.push(request);
        const words = correctiveRequests.length === 1 ? 63 : 43;
        return new Response(
          JSON.stringify({
            model: GPT5_DIRECTOR_MODEL,
            choices: [
              {
                finish_reason: "stop",
                message: {
                  role: "assistant",
                  content: JSON.stringify({
                    narration: Array(words).fill("component").join(" "),
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 100 },
          }),
        );
      },
    );
    const correctionGateway = new GatewayProvider({
      authorized: true,
      apiKey: "test-key-not-real",
      model: GPT5_DIRECTOR_MODEL,
      rates,
      budgetNanoUsd: 980_000_000,
      recordUsage: vi.fn(),
      fetchImpl: correctionFetch,
    });
    let acceptedRepair: unknown;
    await expect(
      generateDocumentaryDraft(correctionGateway, input, {
        ...options,
        hybridLocal: failedLocal,
        hostedRecovery: overlong,
        onHybridStage: (event) => {
          if (event.stage === "narration-repair") {
            acceptedRepair = { ...event.result, sceneId: event.sceneId };
            throw interrupted;
          }
        },
      }),
    ).rejects.toBe(interrupted);
    expect(correctionFetch).toHaveBeenCalledTimes(2);
    expect(correctiveRequests[1]!.rejectedDraftWords).toBe(63);
    expect(correctiveRequests[1]!.desiredWordChange).toBe(
      correctiveRequests[1]!.budget.targetWords - 63,
    );
    expect(acceptedRepair).toMatchObject({
      model: GPT5_DIRECTOR_MODEL,
      attempts: 2,
      data: { narration: Array(43).fill("component").join(" ") },
    });
    expect(correctiveRequests[1]!.budget.maxWords).toBeGreaterThanOrEqual(43);

    const repaired = HostedHybridRecoverySchema.parse({
      ...overlong,
      partial: { ...overlong.partial, narrationRepairs: [acceptedRepair] },
    });
    await expect(
      generateDocumentaryDraft(resumedGateway, input, {
        ...options,
        hybridLocal: failedLocal,
        hostedRecovery: repaired,
        onHybridStage: (event) => {
          if (event.stage === "narration-repair") {
            expect({ ...event.result, sceneId: event.sceneId }).toEqual(
              acceptedRepair,
            );
            throw interrupted;
          }
        },
      }),
    ).rejects.toBe(interrupted);
    expect(noFetch).not.toHaveBeenCalled();
  });

  it.each([900, 901, 1050, 1200])(
    "partitions %i seconds exactly",
    (seconds) => {
      const durations = documentarySectionDurations(seconds);
      expect(durations.length).toBe(Math.ceil(seconds / 120));
      expect(durations.every((value) => value <= 120)).toBe(true);
      expect(durations.reduce((sum, value) => sum + value, 0)).toBe(seconds);
    },
  );

  it("preserves the short-form limit and rejects unsupported duration gaps", async () => {
    expect(supportsInitialDraftDuration(120)).toBe(true);
    expect(supportsInitialDraftDuration(121)).toBe(false);
    expect(supportsInitialDraftDuration(899)).toBe(false);
    expect(supportsInitialDraftDuration(1201)).toBe(false);
    const { ai, calls } = provider();
    await expect(generateDraft(ai, brief)).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
    expect(calls).toHaveLength(0);
  });

  it("assembles stable IDs, bounded context, narrative order and exact duration", async () => {
    const { ai, calls } = provider();
    const save = vi
      .fn<(value: DocumentaryCheckpoint) => Promise<void>>()
      .mockResolvedValue(undefined);
    const result = await generateDocumentaryDraft(ai, brief, {
      model,
      onCheckpoint: save,
    });
    expect(result.status).toBe("review");
    expect(result.storyboard.scenes).toHaveLength(64);
    expect(result.documentary.sections).toHaveLength(8);
    expect(result.storyboard.scenes[0]!.id).toBe("section-01-scene-01");
    expect(result.storyboard.scenes.at(-1)!.id).toBe("section-08-scene-08");
    expect(result.script.segments.map((segment) => segment.id)).toEqual(
      result.storyboard.scenes.map((scene) => scene.id),
    );
    expect(
      Math.round(
        result.storyboard.scenes.reduce(
          (sum, scene) => sum + scene.estimatedDurationSec,
          0,
        ),
      ),
    ).toBe(900);
    expect(save).toHaveBeenCalledTimes(9);
    expect(calls).toHaveLength(17);
    expect(calls.every((call) => (call.maxTokens ?? 0) <= 4096)).toBe(true);
    expect(calls[3]!.messages.at(-1)!.content).toContain("Section 1 detail 7");
    const scoped = calls[3]!.messages.at(-1)!.content;
    expect(scoped).toContain('"topic":"Heading 1: Explain aspect 1"');
    expect(scoped).not.toContain('"topic":"How computer systems work"');
    expect(scoped).not.toContain('"outline":');
    expect(result.generation.script.metrics.outputTokens).toBe(1600);
  });

  it("assembles 80 scenes at the 20-minute ceiling and reuses a complete checkpoint", async () => {
    const { ai, calls } = provider();
    let saved: DocumentaryCheckpoint | undefined;
    const input = { ...brief, targetDurationSec: 1200 };
    const result = await generateDocumentaryDraft(ai, input, {
      model,
      onCheckpoint: async (value) => {
        saved = value;
      },
    });
    expect(result.storyboard.scenes).toHaveLength(80);
    expect(result.documentary.sections).toHaveLength(10);
    expect(calls).toHaveLength(21);
    const next = provider();
    const resumed = await generateDocumentaryDraft(next.ai, input, {
      model,
      resume: JSON.parse(JSON.stringify(saved)),
    });
    expect(resumed).toEqual(result);
    expect(next.calls).toHaveLength(0);
  });

  it("resumes a failed job without regenerating accepted sections", async () => {
    const first = provider(2);
    let saved: DocumentaryCheckpoint | undefined;
    await expect(
      generateDocumentaryDraft(first.ai, brief, {
        model,
        onCheckpoint: async (value) => {
          saved = value;
        },
      }),
    ).rejects.toThrow();
    expect(saved?.sections).toHaveLength(1);
    const second = provider();
    const result = await generateDocumentaryDraft(second.ai, brief, {
      model,
      resume: saved,
    });
    expect(second.calls).toHaveLength(14);
    expect(second.calls[0]!.messages.at(-1)!.content).toContain(
      '"sectionIndex":2',
    );
    expect(result.storyboard.scenes[0]!.narration).toBe(
      saved!.sections[0]!.storyboard.scenes[0]!.narration,
    );
  });

  it("rejects stale checkpoint sources and changed model digests before inference", async () => {
    const first = provider(2);
    let saved: DocumentaryCheckpoint | undefined;
    await expect(
      generateDocumentaryDraft(first.ai, brief, {
        model,
        onCheckpoint: async (value) => {
          saved = value;
        },
      }),
    ).rejects.toThrow();
    const next = provider();
    await expect(
      generateDocumentaryDraft(
        next.ai,
        { ...brief, topic: "Different topic" },
        { model, resume: saved },
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      generateDocumentaryDraft(next.ai, brief, {
        model,
        resume: { ...saved, modelDigest: "b".repeat(64) },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(next.calls).toHaveLength(0);
  });

  it("rejects a tampered saved section instead of silently publishing it", async () => {
    const first = provider(2);
    let saved: DocumentaryCheckpoint | undefined;
    await expect(
      generateDocumentaryDraft(first.ai, brief, {
        model,
        onCheckpoint: async (value) => {
          saved = value;
        },
      }),
    ).rejects.toThrow();
    saved!.sections[0]!.storyboard.scenes[0]!.narration = "Tampered.";
    const next = provider();
    await expect(
      generateDocumentaryDraft(next.ai, brief, { model, resume: saved }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(next.calls).toHaveLength(0);
  });

  it("repairs duplicate narration before requesting any visuals for the section", async () => {
    const { ai, calls } = provider(undefined, "once");
    const result = await generateDocumentaryDraft(ai, brief, { model });
    const sectionCalls = calls.filter((call) =>
      call.messages.at(-1)!.content.includes('"sectionIndex":3'),
    );
    expect(sectionCalls).toHaveLength(3);
    expect(sectionCalls[1]!.messages.at(-1)!.content).toContain(
      "section 3, segment 8 duplicates section 2, segment 8",
    );
    expect(sectionCalls[2]!.messages.at(-1)!.content).toContain("Script data:");
    expect(result.documentary.sections[2]!.generation.script.attempts).toBe(2);
    expect(result.storyboard.scenes[23]!.narration).toContain("Section 3");
  });

  it("uses reasoning only for the final bounded script repair", async () => {
    const { ai, calls } = provider(undefined, "twice");
    const rejected = vi.fn();
    const result = await generateDocumentaryDraft(ai, brief, {
      model,
      onSectionAttemptRejected: rejected,
    });
    const sectionCalls = calls.filter((call) =>
      call.messages.at(-1)!.content.includes('"sectionIndex":3'),
    );
    expect(sectionCalls).toHaveLength(4);
    expect(sectionCalls.map((call) => call.think)).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(sectionCalls[2]!.maxTokens).toBe(8192);
    expect(sectionCalls[2]!.contextTokens).toBe(12288);
    expect(result.documentary.sections[2]!.generation.script.attempts).toBe(3);
    expect(rejected).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        stage: "script",
        attempt: 2,
        code: "SCHEMA_INVALID",
        detail: expect.stringContaining("duplicates"),
      }),
    );
  });

  it.each(["always", "within"] as const)(
    "fails closed after bounded duplicate repair (%s)",
    async (duplicate) => {
      const { ai, calls } = provider(undefined, duplicate);
      let saved: DocumentaryCheckpoint | undefined;
      await expect(
        generateDocumentaryDraft(ai, brief, {
          model,
          onCheckpoint: async (value) => {
            saved = value;
          },
        }),
      ).rejects.toMatchObject({
        stage: "script",
        code: "SCHEMA_INVALID",
        attempts: 3,
      });
      expect(saved?.sections).toHaveLength(2);
      const sectionCalls = calls.filter((call) =>
        call.messages.at(-1)!.content.includes('"sectionIndex":3'),
      );
      expect(sectionCalls).toHaveLength(3);
      expect(
        sectionCalls.every((call) =>
          call.messages.at(-1)!.content.includes("Create exactly "),
        ),
      ).toBe(true);
    },
  );

  it("rejects older editorial policy checkpoints before inference", async () => {
    const first = provider(3);
    let saved: DocumentaryCheckpoint | undefined;
    await expect(
      generateDocumentaryDraft(first.ai, brief, {
        model,
        onCheckpoint: async (value) => {
          saved = value;
        },
      }),
    ).rejects.toThrow();
    const next = provider();
    await expect(
      generateDocumentaryDraft(next.ai, brief, {
        model,
        resume: { ...saved, promptVersion: "documentary-1.0.0/1.13.1" },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(next.calls).toHaveLength(0);
  });

  it.each(["length", "headings"] as const)(
    "rejects editorial defects before visual inference (%s)",
    async (defect) => {
      const { ai, calls } = provider(undefined, defect);
      let saved: DocumentaryCheckpoint | undefined;
      await expect(
        generateDocumentaryDraft(ai, brief, {
          model,
          onCheckpoint: async (value) => {
            saved = value;
          },
        }),
      ).rejects.toMatchObject({
        stage: "script",
        code: "SCHEMA_INVALID",
        attempts: 3,
      });
      expect(saved?.sections).toHaveLength(2);
      const sectionCalls = calls.filter((call) =>
        call.messages.at(-1)!.content.includes('"sectionIndex":3'),
      );
      expect(sectionCalls).toHaveLength(3);
      expect(sectionCalls[1]!.messages.at(-1)!.content).toContain(
        defect === "length" ? "Required range" : "repeats at least half",
      );
    },
  );

  it("benchmarks one remaining section without mutating the source checkpoint", async () => {
    const first = provider(3);
    let saved: DocumentaryCheckpoint | undefined;
    await expect(
      generateDocumentaryDraft(first.ai, brief, {
        model,
        onCheckpoint: async (value) => {
          saved = value;
        },
      }),
    ).rejects.toThrow();
    const before = structuredClone(saved!);
    const next = provider();
    const result = await benchmarkNextDocumentarySection(next.ai, saved, {
      model,
    });
    expect(result.section).toBe(3);
    expect(result.persisted).toBe(false);
    expect(result.editorialApproval).toBe(false);
    expect(next.calls).toHaveLength(2);
    expect(saved).toEqual(before);
    expect(result.draft.storyboard.scenes).toHaveLength(8);
  });

  it.each([false, true])(
    "repairs overlong hosted outlines once (repair succeeds=%s)",
    async (repairSucceeds) => {
      const fixture = provider();
      const requests: string[] = [];
      const recordUsage = vi.fn();
      const rejected = vi.fn();
      const saved = vi.fn();
      const controller = new AbortController();
      const gateway = new GatewayProvider({
        authorized: true,
        apiKey: "test-key-not-real",
        model: GPT5_MINI_DIRECTOR_MODEL,
        rates: {
          inputNanoUsd: 250,
          outputNanoUsd: 2000,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
        budgetNanoUsd: 2_500_000_000,
        recordUsage,
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body));
          requests.push(body.messages.at(-1).content);
          const result = await fixture.ai.generate({
            messages: body.messages.slice(-2),
            validator: z.unknown(),
            jsonSchema: {},
          });
          const value = z
            .object({
              title: z.string(),
              thesis: z.string(),
              terminology: z.array(z.string()),
              sections: z.array(
                z.object({ heading: z.string(), objective: z.string() }),
              ),
            })
            .parse(result.data);
          if (requests.length === 1 || !repairSucceeds) {
            const oversized = "private rejected content ".repeat(20);
            value.thesis = oversized;
            value.sections[0]!.objective = oversized;
          }
          return new Response(
            JSON.stringify({
              model: GPT5_MINI_DIRECTOR_MODEL,
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content: JSON.stringify(value),
                  },
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            }),
          );
        },
      });
      const run = generateDocumentaryDraft(gateway, brief, {
        model: GPT5_MINI_DIRECTOR_MODEL,
        hosted: true,
        pacingProfileId: DOCUMENTARY_PACING_PROFILE.id,
        signal: controller.signal,
        onAttemptRejected: rejected,
        onCheckpoint: async (value) => {
          saved(value);
          controller.abort();
        },
      });
      if (repairSucceeds) {
        await expect(run).rejects.toThrow();
        expect(saved).toHaveBeenCalledTimes(1);
        expect(saved.mock.calls[0]![0].outlineGeneration.attempts).toBe(2);
      } else {
        await expect(run).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
        expect(saved).not.toHaveBeenCalled();
      }
      expect(requests).toHaveLength(2);
      expect(recordUsage).toHaveBeenCalledTimes(4);
      const limits = JSON.parse(requests[0]!).outlineLimits;
      const repair = JSON.parse(requests[1]!).repair;
      expect(limits.objective).toContain("180 characters");
      expect(repair).toContain("thesis (too_big)");
      expect(repair).toContain("sections.0.objective (too_big)");
      expect(rejected).toHaveBeenCalledTimes(repairSucceeds ? 1 : 2);
      expect(rejected.mock.calls[0]![0]).toMatchObject({
        stage: "outline",
        attempt: 1,
        code: "SCHEMA_INVALID",
      });
      expect(JSON.stringify(rejected.mock.calls)).not.toContain(
        "private rejected content",
      );
      expect(requests[1]).not.toContain("private rejected content");
    },
  );

  it("does not retry non-repairable outline failures", async () => {
    const fixture = provider();
    const rejected = vi.fn();
    const generate = vi
      .spyOn(fixture.ai, "generate")
      .mockRejectedValue(new AiError("TIMEOUT", "private transport detail"));
    await expect(
      generateDocumentaryDraft(fixture.ai, brief, {
        model,
        onAttemptRejected: rejected,
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(rejected).toHaveBeenCalledExactlyOnceWith({
      stage: "outline",
      attempt: 1,
      code: "TIMEOUT",
      detail: "TIMEOUT",
    });
  });

  it.each([
    { calibrated: false, hostedModel: GPT5_MINI_DIRECTOR_MODEL },
    { calibrated: true, hostedModel: GPT5_MINI_DIRECTOR_MODEL },
    { calibrated: true, hostedModel: GPT_OSS_DIRECTOR_MODEL },
  ] as const)(
    "assembles a fresh $hostedModel documentary from property-only responses (calibrated=$calibrated)",
    async ({ calibrated, hostedModel }) => {
      const needsRepair = hostedModel === GPT_OSS_DIRECTOR_MODEL;
      const localFixture = provider(
        undefined,
        needsRepair ? "twice" : undefined,
        calibrated,
      );
      const requests: string[] = [];
      const reasoningOutputCaps: number[] = [];
      const recordUsage = vi.fn();
      const gateway = new GatewayProvider({
        authorized: true,
        apiKey: "test-key-not-real",
        model: hostedModel,
        rates: {
          inputNanoUsd: HOSTED_MODEL_CATALOG[hostedModel].inputNanoUsd,
          outputNanoUsd: HOSTED_MODEL_CATALOG[hostedModel].outputNanoUsd,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
        budgetNanoUsd: 2_500_000_000,
        recordUsage,
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body));
          const system = body.messages.at(-2).content as string;
          const user = body.messages.at(-1).content as string;
          if (body.reasoning?.effort === "medium")
            reasoningOutputCaps.push(body.max_tokens);
          requests.push(system);
          let value: unknown;
          if (system.startsWith("Create the properties of one ")) {
            const selected = JSON.parse(
              user.split("\nDocumentary context data: ")[0]!,
            ).selected;
            value = system.startsWith("Create the properties of one typography")
              ? { headline: selected.heading, animation: "fade-up" }
              : {
                  title: selected.heading,
                  steps: [
                    { label: "Identify the component", symbol: "observe" },
                    { label: "Use its interface", symbol: "action" },
                  ],
                  animation: "draw",
                };
          } else {
            // Reuse the existing valid outline/script fixture, without I/O.
            const result = await localFixture.ai.generate({
              messages: body.messages.slice(-2),
              validator: z.unknown(),
              jsonSchema: {},
            });
            value = result.data;
          }
          return new Response(
            JSON.stringify({
              model: hostedModel,
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    role: "assistant",
                    content: JSON.stringify(value),
                  },
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20 },
            }),
          );
        },
      });
      let checkpoint: DocumentaryCheckpoint | undefined;
      const draft = await generateDocumentaryDraft(gateway, brief, {
        model: hostedModel,
        hosted: true,
        ...(calibrated
          ? { pacingProfileId: DOCUMENTARY_PACING_PROFILE.id }
          : {}),
        onCheckpoint: async (value) => {
          checkpoint = value;
        },
      });
      expect(draft.storyboard.scenes).toHaveLength(64);
      expect(draft.documentary.sections).toHaveLength(8);
      expect(draft.documentary.hostedIdentity).toMatchObject({
        provider: "vercel-ai-gateway",
        upstream: "gateway-default",
        modelRevision: "unpinned-upstream",
      });
      expect(checkpoint?.modelDigest).toBeUndefined();
      expect(checkpoint?.visualPlanningVersion).toBe(
        DOCUMENTARY_VISUAL_PLANNING_VERSION,
      );
      expect(draft.documentary.visualPlanning).toMatchObject({
        version: DOCUMENTARY_VISUAL_PLANNING_VERSION,
        types: { typography: 64 },
        longestSameTypeRun: 64,
        flowDiagrams: 0,
        editorialApproval: false,
      });
      expect(checkpoint?.pacingProfileId).toBe(
        calibrated ? DOCUMENTARY_PACING_PROFILE.id : undefined,
      );
      expect(draft.promptVersion.length).toBeLessThanOrEqual(80);
      expect(
        draft.promptVersion.endsWith("/" + DOCUMENTARY_PACING_MARKER),
      ).toBe(calibrated);
      expect(checkpoint?.sections).toHaveLength(8);
      const expectedRequests = needsRepair ? 75 : 73;
      expect(requests).toHaveLength(expectedRequests);
      expect(reasoningOutputCaps).toEqual(needsRepair ? [8000] : []);
      const visuals = requests.filter((request) =>
        request.startsWith("Create the properties of one "),
      );
      expect(visuals).toHaveLength(64);
      for (const visual of visuals) {
        expect(visual).toContain("Its narration is frozen");
        expect(visual).not.toContain("Cover eight distinct aspects");
        expect(visual).not.toContain("required total spoken-word range");
      }
      expect(recordUsage).toHaveBeenCalledTimes(expectedRequests * 2);
      expect(
        draft.documentary.sections.every(
          (section) => section.generation.storyboard.attempts === 8,
        ),
      ).toBe(true);
      await expect(
        generateDocumentaryDraft(gateway, brief, {
          model: hostedModel,
          hosted: true,
          resume: checkpoint,
        }),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
      expect(requests).toHaveLength(expectedRequests);
    },
  );

  it("stops at a checkpoint on cancellation and never returns a partial draft", async () => {
    const { ai, calls } = provider();
    const controller = new AbortController();
    await expect(
      generateDocumentaryDraft(ai, brief, {
        model,
        signal: controller.signal,
        onCheckpoint: async (value) => {
          if (value.sections.length === 1) controller.abort();
        },
      }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(3);
  });
});

describe("opt-in documentary pacing", () => {
  const pacingProfileId = DOCUMENTARY_PACING_PROFILE.id;

  it("refuses an unknown profile before inference", async () => {
    const fixture = provider();
    await expect(
      generateDocumentaryDraft(fixture.ai, brief, {
        model,
        pacingProfileId: "unknown" as unknown as typeof pacingProfileId,
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fixture.calls).toHaveLength(0);
  });

  it("applies the same calibrated budget to prompts, validation and final provenance", async () => {
    const fixture = provider(undefined, undefined, true);
    let checkpoint: DocumentaryCheckpoint | undefined;
    const result = await generateDocumentaryDraft(fixture.ai, brief, {
      model,
      pacingProfileId,
      onCheckpoint: async (value) => {
        checkpoint = value;
      },
    });
    expect(checkpoint?.pacingProfileId).toBe(pacingProfileId);
    expect(result.documentary).toMatchObject({
      pacingProfile: DOCUMENTARY_PACING_PROFILE,
    });
    expect(result.promptVersion).toContain(DOCUMENTARY_PACING_MARKER);
    expect(result.storyboard.scenes).toHaveLength(64);
    expect(result.estimatedNarrationSec).toBeCloseTo(
      (result.script.segments.reduce(
        (sum, segment) => sum + wordCount(segment.narration, "en"),
        0,
      ) *
        60) /
        DOCUMENTARY_PACING_PROFILE.wordsPerMinute,
    );
    for (const section of checkpoint!.sections) {
      const budget = productionNarrationBudget(
        section.targetDurationSec,
        "en",
        8,
        {
          profileId: pacingProfileId,
          trailingPause: section.index < 7,
        },
      );
      const words = section.script.segments.reduce(
        (sum, segment) => sum + wordCount(segment.narration, "en"),
        0,
      );
      expect(words).toBeGreaterThanOrEqual(budget.minWords);
      expect(words).toBeLessThanOrEqual(budget.maxWords);
      const scriptCalls = fixture.calls.filter((call) =>
        call.messages.at(-1)!.content.includes("Create exactly "),
      );
      const prompt = scriptCalls[section.index]!.messages.at(-1)!.content;
      expect(prompt).toContain(
        "approximately " + budget.targetWords + " spoken words",
      );
    }
  });

  it("rejects a legacy word budget before generating visuals", async () => {
    const fixture = provider();
    await expect(
      generateDocumentaryDraft(fixture.ai, brief, { model, pacingProfileId }),
    ).rejects.toThrow();
    expect(
      fixture.calls.every(
        (call) => !call.messages.at(-1)!.content.includes("Script data:"),
      ),
    ).toBe(true);
  });

  it("resumes only when the exact pacing identity matches", async () => {
    const first = provider(2, undefined, true);
    let saved: DocumentaryCheckpoint | undefined;
    await expect(
      generateDocumentaryDraft(first.ai, brief, {
        model,
        pacingProfileId,
        onCheckpoint: async (value) => {
          saved = value;
        },
      }),
    ).rejects.toThrow();
    expect(saved?.sections).toHaveLength(1);
    const next = provider(undefined, undefined, true);
    await expect(
      generateDocumentaryDraft(next.ai, brief, { model, resume: saved }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(next.calls).toHaveLength(0);
    const result = await generateDocumentaryDraft(next.ai, brief, {
      model,
      pacingProfileId,
      resume: saved,
    });
    expect(result.storyboard.scenes[0]!.narration).toBe(
      saved!.sections[0]!.storyboard.scenes[0]!.narration,
    );
    expect(next.calls).toHaveLength(14);
  });
});

describe("versioned documentary visual policy", () => {
  it("binds the fresh local checkpoint and keeps the accepted legacy path readable", async () => {
    const fresh = provider();
    let checkpoint: DocumentaryCheckpoint | undefined;
    const draft = await generateDocumentaryDraft(fresh.ai, brief, {
      model,
      onCheckpoint: async (value) => {
        checkpoint = value;
      },
    });
    expect(checkpoint?.visualPlanningVersion).toBe(
      DOCUMENTARY_VISUAL_PLANNING_VERSION,
    );
    expect(draft.promptVersion).toContain(DOCUMENTARY_VISUAL_PLANNING_VERSION);
    expect(draft.documentary.visualPlanning).toMatchObject({
      types: { typography: 64 },
      longestSameTypeRun: 64,
      editorialApproval: false,
    });
    const legacy = { ...checkpoint!, visualPlanningVersion: undefined };
    const reused = provider();
    const oldDraft = await generateDocumentaryDraft(reused.ai, brief, {
      model,
      resume: legacy,
    });
    expect(reused.calls).toHaveLength(0);
    expect(oldDraft.documentary.visualPlanning).toBeUndefined();
    expect(oldDraft.promptVersion).not.toContain(
      DOCUMENTARY_VISUAL_PLANNING_VERSION,
    );
    expect(oldDraft.storyboard).toEqual(draft.storyboard);
  });
});
