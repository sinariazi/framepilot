import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  MicroDocumentaryCheckpointSchema,
  validateMicroDocumentaryTransition,
  type MicroDocumentaryCheckpoint,
  type GatewayRates,
  reconcileMicroUsage,
} from "@framepilot/ai";
import { PermanentJobError } from "./worker.ts";

export const RECOVERABLE_CODES = [
  "SCHEMA_INVALID",
  "INVALID_JSON",
  "GENERATION_FAILED",
] as const;
export type RecoverableCode = (typeof RECOVERABLE_CODES)[number];
export const canRecoverCode = (value: unknown): value is RecoverableCode =>
  RECOVERABLE_CODES.some((code) => code === value);

export interface RecoveryBinding {
  jobId: string;
  revisionId: string;
  editVersion: number;
  brief: MicroDocumentaryCheckpoint["brief"];
  identity: MicroDocumentaryCheckpoint["identity"];
  selection: {
    budgetNanoUsd: number;
    rates: GatewayRates;
  };
}

export function attemptHeader(
  binding: RecoveryBinding,
  attempt: number,
  previousSha256: string | null,
) {
  return {
    event: "attempt-opened",
    version: 1,
    binding,
    attempt,
    previousSha256,
  };
}

function requireHistory(value: unknown): asserts value {
  if (!value)
    throw new PermanentJobError(
      "Hosted recovery history is incomplete or inconsistent.",
    );
}

const MAX_ATTEMPT_BYTES = 32 * 1024 * 1024;

export function reconcileHostedMicroAttempts(
  binding: RecoveryBinding,
  journals: readonly string[],
  databaseCheckpoint: unknown,
) {
  requireHistory(
    journals.length <= 2 && binding.identity.provider === "vercel-ai-gateway",
  );
  let previousSha256: string | null = null;
  let checkpoint: MicroDocumentaryCheckpoint | undefined;
  let stage = 0;
  let pending = false;
  let requests = 0;
  let previousStageRequest = 0;
  const usage: string[] = [];
  for (const [index, raw] of journals.entries()) {
    requireHistory(
      Buffer.byteLength(raw, "utf8") <= MAX_ATTEMPT_BYTES && raw.endsWith("\n"),
    );
    const lines = raw
      .slice(0, -1)
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    requireHistory(
      lines.length >= 2 &&
        isDeepStrictEqual(
          lines[0],
          attemptHeader(binding, index + 1, previousSha256),
        ),
    );
    const seal = lines.at(-1)!;
    requireHistory(
      canRecoverCode(seal.code) &&
        isDeepStrictEqual(seal, {
          event: "retryable-failure",
          code: seal.code,
        }),
    );
    const attemptStart = requests;
    for (const event of lines.slice(1, -1)) {
      requireHistory(
        event && typeof event === "object" && !Array.isArray(event),
      );
      if (event.event === "reserved") {
        requireHistory(!pending && event.request === requests + 1);
        pending = true;
        usage.push(JSON.stringify(event));
      } else if (event.event === "settled") {
        requireHistory(pending && event.request === requests + 1);
        pending = false;
        requests++;
        usage.push(JSON.stringify(event));
      } else if (event.event === "micro-documentary-checkpoint") {
        requireHistory(
          !pending &&
            requests > previousStageRequest &&
            requests > attemptStart &&
            event.stage === stage + 1,
        );
        let next: MicroDocumentaryCheckpoint;
        if (!checkpoint) {
          requireHistory(Object.keys(event).length === 3 && stage === 0);
          next = MicroDocumentaryCheckpointSchema.parse(event.outline);
        } else {
          requireHistory(
            Object.keys(event).length === 3 &&
              event.section &&
              typeof event.section === "object" &&
              "input" in event.section,
          );
          const section =
            event.section as MicroDocumentaryCheckpoint["sections"][number];
          const position = section.input.sectionIndex;
          const sections = checkpoint.sections.slice();
          requireHistory(
            position === sections.length || position === sections.length - 1,
          );
          sections[position] = section;
          next = MicroDocumentaryCheckpointSchema.parse({
            ...checkpoint,
            sections,
          });
        }
        const nextStage = validateMicroDocumentaryTransition(
          {
            brief: binding.brief,
            identity: binding.identity,
            runId: binding.jobId,
          },
          checkpoint,
          next,
        );
        requireHistory(nextStage === stage + 1);
        checkpoint = next;
        stage = nextStage;
        previousStageRequest = requests;
      } else if (
        event.event === "attempt-rejected" ||
        event.event === "micro-attempt-rejected"
      ) {
        // Diagnostic records do not affect accounting and cannot advance a stage.
        requireHistory(
          !pending && event.rejection && typeof event.rejection === "object",
        );
      } else {
        // Includes unknown charges, unexpected authorization or terminal markers.
        throw new PermanentJobError(
          "Hosted recovery contains an unresolved or unsupported event.",
        );
      }
    }
    requireHistory(!pending && requests > attemptStart);
    previousSha256 = createHash("sha256").update(raw).digest("hex");
  }
  const normalized =
    databaseCheckpoint === undefined
      ? undefined
      : MicroDocumentaryCheckpointSchema.parse(databaseCheckpoint);
  // JSONL and PostgreSQL JSONB cannot represent explicit undefined-valued
  // optional properties. Compare the validated persisted representation on
  // both sides, not the incidental shape of an in-memory Zod result.
  const persisted = (value: MicroDocumentaryCheckpoint | undefined) =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  requireHistory(
    isDeepStrictEqual(persisted(checkpoint), persisted(normalized)),
  );
  const retainedUsageJournal = usage.length
    ? usage.join("\n") + "\n"
    : undefined;
  const totals = retainedUsageJournal
    ? reconcileMicroUsage(
        retainedUsageJournal,
        binding.selection.rates,
        binding.selection.budgetNanoUsd,
      )
    : { requests: 0, reservedNanoUsd: 0, estimatedNanoUsd: 0 };
  return { checkpoint, stage, previousSha256, retainedUsageJournal, ...totals };
}
