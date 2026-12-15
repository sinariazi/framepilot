import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  HostedHybridRecoverySchema,
  DocumentaryCheckpointSchema,
  reconcileMicroUsage,
  type HostedHybridRecovery,
} from "@framepilot/ai";
import {
  GPT5_DIRECTOR_MODEL,
  IdSchema,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  DOCUMENTARY_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import type { QueueJob, WorkflowService } from "@framepilot/storage";
import { PermanentJobError } from "./worker.ts";

const MAX_JOURNAL_BYTES = 32 * 1024 * 1024;
const MAX_LINEAGE = 20;
const same = (a: unknown, b: unknown) =>
  isDeepStrictEqual(
    JSON.parse(JSON.stringify(a)),
    JSON.parse(JSON.stringify(b)),
  );

function requireHistory(value: unknown): asserts value {
  if (!value)
    throw new PermanentJobError(
      "Hosted hybrid recovery history is incomplete or inconsistent.",
    );
}

function binding(job: QueueJob) {
  requireHistory(
    job.input.kind === "generate-storyboard" &&
      job.input.brief.documentaryVisualPolicy ===
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
      job.input.pacingProfileId === DOCUMENTARY_PACING_PROFILE_ID &&
      job.input.generationSelection?.provider === "vercel-ai-gateway" &&
      job.input.generationSelection.model === GPT5_DIRECTOR_MODEL &&
      job.input.generationSelection.authorized === true &&
      !job.input.generationSelection.documentaryEngine &&
      !job.input.generationSelection.recoverSettledAttempts &&
      !job.input.automaticPrivateExport &&
      job.maxAttempts === 1 &&
      job.attempt === 1,
  );
  return { input: job.input, selection: job.input.generationSelection };
}

interface SourceReceipt {
  event: "technical-recovery-source";
  version: 1;
  jobId: string;
  journalSha256: string;
  priorRequests: number;
  priorReservedNanoUsd: number;
  priorEstimatedNanoUsd: number;
}
interface Reconciled {
  recovery: HostedHybridRecovery;
  receipt: SourceReceipt;
}

// Pure settled-journal reconciliation. The original source is never edited.
// A continuation records its predecessor digest and re-emits accepted stages.
// If interrupted while replaying that prefix, inherited stages remain available.
export function reconcileHybridJournal(
  source: QueueJob,
  raw: string,
  inherited?: Reconciled,
): Reconciled {
  const { input, selection } = binding(source);
  requireHistory(
    source.status === "failed" &&
      raw.endsWith("\n") &&
      Buffer.byteLength(raw, "utf8") <= MAX_JOURNAL_BYTES,
  );
  const events = raw
    .slice(0, -1)
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  requireHistory(
    events.length >= 2 &&
      same(events[0], {
        event: "authorized",
        jobId: source.id,
        revisionId: input.revisionId,
        selection,
        pacingProfileId: input.pacingProfileId,
      }),
  );
  requireHistory(
    Boolean(input.technicalRecoverySourceJobId) === Boolean(inherited),
  );
  let cursor = 1;
  if (inherited) {
    requireHistory(
      input.technicalRecoverySourceJobId === inherited.receipt.jobId &&
        same(events[cursor++], inherited.receipt),
    );
  }
  let checkpoint = inherited
    ? structuredClone(inherited.recovery.checkpoint)
    : undefined;
  let partial = inherited?.recovery.partial
    ? structuredClone(inherited.recovery.partial)
    : undefined;
  let checkpointSeen = false;
  let scriptSeen = false;
  let repairsSeen = 0;
  let acceptedSeen = false;
  let visualsSeen = 0;
  let pending = false;
  let terminal = false;
  let settledCount = 0;
  let lastHostedAcceptance = 0;
  const usage: string[] = [];
  function acceptedHosted() {
    requireHistory(!pending && settledCount > lastHostedAcceptance);
    lastHostedAcceptance = settledCount;
  }
  function checkedPartial(value: unknown) {
    requireHistory(checkpoint);
    return HostedHybridRecoverySchema.parse({ checkpoint, partial: value })
      .partial!;
  }
  function resetReplayCounters() {
    scriptSeen = false;
    repairsSeen = 0;
    acceptedSeen = false;
    visualsSeen = 0;
  }
  for (const event of events.slice(cursor)) {
    requireHistory(
      event && typeof event === "object" && !Array.isArray(event) && !terminal,
    );
    if (event.event === "reserved" || event.event === "settled") {
      requireHistory(checkpointSeen || !inherited);
      requireHistory(event.event === "reserved" ? !pending : pending);
      pending = event.event === "reserved";
      if (!pending) settledCount++;
      usage.push(JSON.stringify(event));
      continue;
    }
    requireHistory(!pending);
    if (event.event === "documentary-checkpoint") {
      const next = DocumentaryCheckpointSchema.parse(event.checkpoint);
      requireHistory(
        same(next.brief, input.brief) &&
          next.model === selection.model &&
          next.pacingProfileId === input.pacingProfileId &&
          next.hostedIdentity?.upstream === selection.upstream &&
          next.hybridAuthoring,
      );
      if (!checkpointSeen) {
        if (inherited) requireHistory(same(checkpoint, next));
        else {
          requireHistory(next.sections.length === 0);
          acceptedHosted();
        }
      } else {
        requireHistory(
          checkpoint &&
            partial &&
            acceptedSeen &&
            repairsSeen === partial.narrationRepairs.length &&
            visualsSeen === partial.visuals.length &&
            next.sections.length === checkpoint.sections.length + 1 &&
            same({ ...next, sections: checkpoint.sections }, checkpoint),
        );
        const section = next.sections.at(-1)!;
        requireHistory(
          partial.scriptAccepted &&
            same(section.script, partial.scriptAccepted.data) &&
            partial.visuals.length === section.script.segments.length,
        );
        partial = undefined;
      }
      checkpoint = next;
      checkpointSeen = true;
      resetReplayCounters();
    } else if (event.event === "hybrid-stage-accepted") {
      requireHistory(
        checkpointSeen &&
          checkpoint &&
          event.sectionIndex === checkpoint.sections.length,
      );
      if (event.stage === "script-draft") {
        requireHistory(!scriptSeen);
        const next = checkedPartial({
          sectionIndex: event.sectionIndex,
          scriptDraft: event.result,
          narrationRepairs: [],
          visuals: [],
        });
        requireHistory(next.scriptDraft.model === selection.model);
        if (partial)
          requireHistory(same(partial.scriptDraft, next.scriptDraft));
        else {
          acceptedHosted();
          partial = next;
        }
        scriptSeen = true;
      } else if (event.stage === "narration-repair") {
        requireHistory(
          partial &&
            scriptSeen &&
            !acceptedSeen &&
            event.result &&
            typeof event.result === "object" &&
            !Array.isArray(event.result),
        );
        const repair = { ...event.result, sceneId: event.sceneId };
        const prior = partial.narrationRepairs[repairsSeen];
        if (prior) requireHistory(same(prior, repair));
        else {
          requireHistory(
            !partial.scriptAccepted && partial.visuals.length === 0,
          );
          const next = checkedPartial({
            ...partial,
            narrationRepairs: [...partial.narrationRepairs, repair],
          });
          if (next.narrationRepairs.at(-1)?.model === selection.model)
            acceptedHosted();
          partial = next;
        }
        repairsSeen++;
      } else requireHistory(false);
    } else if (event.event === "script-accepted") {
      requireHistory(
        partial &&
          scriptSeen &&
          !acceptedSeen &&
          repairsSeen === partial.narrationRepairs.length,
      );
      const next = checkedPartial({ ...partial, scriptAccepted: event.stage });
      if (partial.scriptAccepted)
        requireHistory(same(partial.scriptAccepted, next.scriptAccepted));
      partial = next;
      acceptedSeen = true;
    } else if (event.event === "visual-accepted") {
      requireHistory(
        partial &&
          acceptedSeen &&
          checkpoint &&
          event.sectionIndex === checkpoint.sections.length &&
          event.index === visualsSeen,
      );
      const prior = partial.visuals[visualsSeen];
      if (prior) requireHistory(same(prior, event.stage));
      else {
        const next = checkedPartial({
          ...partial,
          visuals: [...partial.visuals, event.stage],
        });
        if (next.visuals.at(-1)?.model === selection.model) acceptedHosted();
        partial = next;
      }
      visualsSeen++;
    } else if (event.event === "attempt-rejected") {
      requireHistory(event.rejection && typeof event.rejection === "object");
    } else if (event.event === "generation-ready") {
      requireHistory(
        checkpoint &&
          !partial &&
          checkpoint.sections.length === checkpoint.outline.sections.length,
      );
      terminal = true;
    } else requireHistory(false); // includes unknown charges
  }
  requireHistory(!pending && checkpoint && (checkpointSeen || inherited));
  const totals = usage.length
    ? reconcileMicroUsage(
        usage.join("\n") + "\n",
        selection.rates,
        selection.budgetNanoUsd,
      )
    : { requests: 0, reservedNanoUsd: 0, estimatedNanoUsd: 0 };
  requireHistory(
    totals.requests === settledCount && (totals.requests > 0 || inherited),
  );
  const recovery = HostedHybridRecoverySchema.parse({
    checkpoint,
    ...(partial ? { partial } : {}),
  });
  const receipt: SourceReceipt = {
    event: "technical-recovery-source",
    version: 1,
    jobId: source.id,
    journalSha256: createHash("sha256").update(raw).digest("hex"),
    priorRequests: totals.requests + (inherited?.receipt.priorRequests ?? 0),
    priorReservedNanoUsd:
      totals.reservedNanoUsd + (inherited?.receipt.priorReservedNanoUsd ?? 0),
    priorEstimatedNanoUsd:
      totals.estimatedNanoUsd + (inherited?.receipt.priorEstimatedNanoUsd ?? 0),
  };
  return { recovery, receipt };
}

async function readPrivateJournal(directory: string, id: string) {
  const handle = await open(
    join(directory, IdSchema.parse(id) + ".jsonl"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    requireHistory(
      info.isFile() && !(info.mode & 0o077) && info.size <= MAX_JOURNAL_BYTES,
    );
    const raw = await handle.readFile("utf8");
    requireHistory(Buffer.byteLength(raw, "utf8") === info.size);
    return raw;
  } finally {
    await handle.close();
  }
}

export async function recoverHostedHybrid(
  service: WorkflowService,
  job: QueueJob,
  directory: string,
  signal: AbortSignal,
) {
  try {
    const { input, selection } = binding(job);
    requireHistory(input.technicalRecoverySourceJobId);
    const { state, run } = await service.context(job);
    const record = run.generation_result;
    requireHistory(
      state.revision.status === "draft" &&
        !state.revision.storyboard &&
        run.generation_version === state.editVersion &&
        record &&
        typeof record === "object" &&
        "kind" in record &&
        record.kind === "documentary-checkpoint" &&
        "editVersion" in record &&
        record.editVersion === state.editVersion &&
        "data" in record,
    );
    const seen = new Set([job.id]);
    async function read(id: string): Promise<Reconciled> {
      signal.throwIfAborted();
      requireHistory(!seen.has(id) && seen.size <= MAX_LINEAGE);
      seen.add(id);
      const source = await service.getWorkflowJob(id);
      requireHistory(source && source.id === id && source.status === "failed");
      const prior = binding(source);
      requireHistory(
        prior.input.projectId === input.projectId &&
          prior.input.revisionId === input.revisionId &&
          same(prior.input.brief, input.brief) &&
          prior.selection.upstream === selection.upstream &&
          prior.input.pacingProfileId === input.pacingProfileId,
      );
      const inherited = prior.input.technicalRecoverySourceJobId
        ? await read(prior.input.technicalRecoverySourceJobId)
        : undefined;
      return reconcileHybridJournal(
        source,
        await readPrivateJournal(directory, id),
        inherited,
      );
    }
    const result = await read(input.technicalRecoverySourceJobId);
    requireHistory(
      same(
        DocumentaryCheckpointSchema.parse(record.data),
        result.recovery.checkpoint,
      ),
    );
    signal.throwIfAborted();
    return result;
  } catch {
    signal.throwIfAborted();
    throw new PermanentJobError(
      "Hosted hybrid recovery requires matching settled journals and an unchanged database checkpoint; no inference submitted.",
    );
  }
}
