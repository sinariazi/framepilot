import { describe, expect, it } from "vitest";
import {
  DOCUMENTARY_PROMPT_VERSION,
  HOSTED_VISUAL_POLICY_VERSION,
  TECHNICAL_HYBRID_AUTHORING_POLICY,
  HostedHybridRecoverySchema,
} from "@framepilot/ai";
import {
  CreativeBriefSchema,
  JobInputSchema,
  GPT5_DIRECTOR_MODEL,
  HOSTED_MODEL_CATALOG,
  APPROVED_LOCAL_MODEL,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  DOCUMENTARY_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import type { QueueJob } from "@framepilot/storage";
import { reconcileHybridJournal } from "./hosted-hybrid-recovery.ts";

const brief = CreativeBriefSchema.parse({
  schemaVersion: 1,
  topic: "Message queues",
  audience: "Engineers",
  tone: "educational",
  language: "en",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "architecture",
  documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
});
const selection = {
  provider: "vercel-ai-gateway" as const,
  model: GPT5_DIRECTOR_MODEL,
  upstream: HOSTED_MODEL_CATALOG[GPT5_DIRECTOR_MODEL].upstream,
  authorized: true as const,
  budgetNanoUsd: 2_320_000_000,
  rates: {
    inputNanoUsd: 1250,
    outputNanoUsd: 10000,
    verifiedDate: "2026-12-15",
  },
};
const jobId = "f8d321d6-9b83-418f-82d5-7b39bbc432e1";
function job(id = jobId, predecessor?: string) {
  return {
    id,
    status: "failed",
    attempt: 1,
    maxAttempts: 1,
    input: JobInputSchema.parse({
      schemaVersion: 1,
      kind: "generate-storyboard",
      projectId: "project",
      revisionId: "revision",
      brief,
      generationSelection: selection,
      pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
      ...(predecessor ? { technicalRecoverySourceJobId: predecessor } : {}),
    }),
  } as unknown as QueueJob;
}
const metrics = {
  elapsedMs: 100,
  attempts: 1,
  promptTokens: 100,
  outputTokens: 200,
  reasoningRemoved: false,
};
const stage = { model: GPT5_DIRECTOR_MODEL, metrics, attempts: 1 };
const { checkpoint, partial } = HostedHybridRecoverySchema.parse({
  checkpoint: {
    schemaVersion: 1,
    promptVersion: DOCUMENTARY_PROMPT_VERSION,
    visualPlanningVersion: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
    pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
    brief,
    model: GPT5_DIRECTOR_MODEL,
    hostedIdentity: {
      provider: "vercel-ai-gateway",
      upstream: selection.upstream,
      modelRevision: "unpinned-upstream",
      visualPolicyVersion: HOSTED_VISUAL_POLICY_VERSION,
    },
    hybridAuthoring: {
      policy: TECHNICAL_HYBRID_AUTHORING_POLICY,
      localModel: APPROVED_LOCAL_MODEL,
      localDigest: "a".repeat(64),
    },
    outline: {
      title: "Message queues",
      thesis: "Decouple applications with explicit delivery contracts.",
      terminology: ["producer", "consumer"],
      sections: Array.from({ length: 8 }, (_, i) => ({
        heading: "Chapter " + (i + 1),
        objective: "Explain mechanism " + (i + 1),
      })),
    },
    outlineGeneration: stage,
    sections: [],
  },
  partial: {
    sectionIndex: 0,
    scriptDraft: {
      ...stage,
      data: {
        schemaVersion: 1,
        title: "Chapter 1",
        language: "en",
        segments: Array.from({ length: 8 }, (_, i) => ({
          id: "scene-" + i,
          heading: "Mechanism " + i,
          narration:
            "Describe the distinct delivery contract for mechanism " + i + ".",
        })),
      },
    },
    narrationRepairs: [],
    visuals: [],
  },
});
const header = (id: string) => ({
  event: "authorized",
  jobId: id,
  revisionId: "revision",
  selection,
  pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
});
const usage = (request: number) => [
  {
    event: "reserved",
    request,
    inputTokenAllowance: 32768,
    outputTokenAllowance: 8192,
    reservedNanoUsd: 122880000,
  },
  {
    event: "settled",
    request,
    promptTokens: 100,
    outputTokens: 200,
    estimatedNanoUsd: 2125000,
  },
];
const checkpointEvent = { event: "documentary-checkpoint", checkpoint };
const scriptEvent = {
  event: "hybrid-stage-accepted",
  sectionIndex: 0,
  stage: "script-draft",
  result: partial!.scriptDraft,
};
const events = [
  header(jobId),
  ...usage(1),
  checkpointEvent,
  ...usage(2),
  scriptEvent,
];
const journal = (records: readonly unknown[]) =>
  records.map((x) => JSON.stringify(x)).join("\n") + "\n";

describe("hosted hybrid recovery", () => {
  it("reconciles settled outline and raw script without changing source accounting", () => {
    const result = reconcileHybridJournal(job(), journal(events));
    expect(result.recovery).toEqual({ checkpoint, partial });
    expect(result.receipt.priorRequests).toBe(2);
    expect(result.receipt.priorReservedNanoUsd).toBe(245760000);
    expect(result.receipt.priorEstimatedNanoUsd).toBe(4250000);
  });
  it("retains inherited stages if a continuation stops before or during replay", () => {
    const prior = reconcileHybridJournal(job(), journal(events));
    const nextId = "a8d321d6-9b83-418f-82d5-7b39bbc432e1";
    for (const prefix of [
      [],
      [checkpointEvent],
      [checkpointEvent, scriptEvent],
    ]) {
      const result = reconcileHybridJournal(
        job(nextId, jobId),
        journal([header(nextId), prior.receipt, ...prefix]),
        prior,
      );
      expect(result.recovery).toEqual(prior.recovery);
      expect(result.receipt.priorReservedNanoUsd).toBe(
        prior.receipt.priorReservedNanoUsd,
      );
      expect(result.receipt.priorRequests).toBe(2);
    }
  });
  it("rejects unsettled, unknown, misordered and identity-mismatched journals", () => {
    const prior = reconcileHybridJournal(job(), journal(events));
    for (const invalid of [
      [...events, usage(3)[0]],
      [
        ...events,
        usage(3)[0],
        { event: "unknown", request: 3, code: "TIMEOUT" },
      ],
      [...events, scriptEvent],
      [...events.slice(0, -1), { ...scriptEvent, sectionIndex: 1 }],
      [
        ...events.slice(0, -1),
        {
          ...scriptEvent,
          result: { ...partial!.scriptDraft, model: APPROVED_LOCAL_MODEL },
        },
      ],
      [header("wrong-job"), ...events.slice(1)],
    ])
      expect(() => reconcileHybridJournal(job(), journal(invalid))).toThrow();
    const nextId = "a8d321d6-9b83-418f-82d5-7b39bbc432e1";
    expect(() =>
      reconcileHybridJournal(
        job(nextId, jobId),
        journal([
          header(nextId),
          { ...prior.receipt, journalSha256: "b".repeat(64) },
        ]),
        prior,
      ),
    ).toThrow();
  });
});
