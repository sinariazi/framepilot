import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  documentarySectionDurations,
  MicroDocumentaryCheckpointSchema,
  type MicroDocumentaryCheckpoint,
} from "./documentary.ts";
import {
  MicroSectionCheckpointSchema,
  MicroSectionInputSchema,
} from "./documentary-micro-section.ts";
import {
  requirePrivateDirectory,
  sequence,
  requireExtension,
  syncDirectory,
} from "./documentary-micro-store.ts";
import { segmentCount } from "./generation.ts";
import { AiError } from "./types.ts";

const BindingSchema = MicroDocumentaryCheckpointSchema.pick({
  brief: true,
  identity: true,
  runId: true,
});
const RecordHeader = {
  index: z.number().int().min(1).max(241),
  previousSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
};
const RecordSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...RecordHeader,
    kind: z.literal("outline"),
    value: MicroDocumentaryCheckpointSchema,
  }),
  z.strictObject({
    ...RecordHeader,
    kind: z.literal("section"),
    value: MicroSectionCheckpointSchema,
  }),
]);
type RecordValue = z.infer<typeof RecordSchema>;
const maxBytes = 2 * 1024 * 1024;
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);

function requireValid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AiError("INVALID_REQUEST", message);
}

function header(checkpoint: MicroDocumentaryCheckpoint) {
  return { ...checkpoint, sections: [] };
}

function validate(
  checkpoint: MicroDocumentaryCheckpoint,
  binding: z.infer<typeof BindingSchema>,
) {
  requireValid(
    same(
      BindingSchema.parse({
        brief: checkpoint.brief,
        identity: checkpoint.identity,
        runId: checkpoint.runId,
      }),
      binding,
    ),
    "Documentary store binding changed.",
  );
  const durations = documentarySectionDurations(
    checkpoint.brief.targetDurationSec,
  );
  requireValid(
    checkpoint.outline.sections.length === durations.length &&
      checkpoint.outlineGeneration.model === checkpoint.identity.model &&
      checkpoint.sections.length <= durations.length,
    "Invalid documentary outline or section count.",
  );
  const priorHeadings: string[] = [];
  const priorNarrations: string[] = [];
  let index = 1;
  for (const [position, section] of checkpoint.sections.entries()) {
    const duration = durations[position]!;
    const expected = MicroSectionInputSchema.parse({
      brief: { ...checkpoint.brief, targetDurationSec: duration },
      sectionIndex: position,
      sectionCount: durations.length,
      section: checkpoint.outline.sections[position]!,
      thesis: checkpoint.outline.thesis,
      previousNarration: priorNarrations.at(-1),
      nextSection: checkpoint.outline.sections[position + 1],
      priorHeadings,
      priorNarrations,
      sceneCount: segmentCount(duration),
      pacingProfileId: checkpoint.pacingProfileId,
      identity: checkpoint.identity,
      runId: checkpoint.runId,
    });
    requireValid(
      same(expected, section.input) &&
        section.plan.every(
          (item) =>
            item.model === checkpoint.identity.model &&
            item.planningSource === "role-guided-v1" &&
            item.headingSource === "objective-derived",
        ) &&
        section.scenes.every(
          (scene) =>
            scene.narration.model === checkpoint.identity.model &&
            scene.narration.pacingPolicy === "adaptive-section-v1" &&
            (!scene.visual || scene.visual.model === checkpoint.identity.model),
        ),
      "Documentary section binding or stage provenance changed.",
    );
    const stages = sequence(section);
    requireValid(
      position === checkpoint.sections.length - 1 ||
        stages === expected.sceneCount * 3,
      "Cannot continue after an incomplete documentary section.",
    );
    index += stages;
    priorHeadings.push(...section.plan.map((item) => item.data.heading));
    priorNarrations.push(
      ...section.scenes.map((item) => item.narration.data.narration),
    );
  }
  return index;
}

function requireDocumentExtension(
  previous: MicroDocumentaryCheckpoint,
  next: MicroDocumentaryCheckpoint,
) {
  const count = previous.sections.length;
  requireValid(
    same(header(previous), header(next)) &&
      (next.sections.length === count || next.sections.length === count + 1) &&
      next.sections.length > 0,
    "Documentary outline or section sequence changed.",
  );
  if (next.sections.length === count + 1) {
    requireValid(
      previous.sections.every((section, index) =>
        same(section, next.sections[index]),
      ) && sequence(next.sections[count]!) === 1,
      "New documentary section must begin with one objective.",
    );
  } else {
    requireValid(
      previous.sections
        .slice(0, -1)
        .every((section, index) => same(section, next.sections[index])),
      "Completed documentary section changed.",
    );
    requireExtension(previous.sections[count - 1]!, next.sections[count - 1]!);
  }
}

// Also used by lease-fenced database callers. This is a pure check, not a
// persistence or authorization mechanism. The binding is normalized by Zod.
export function validateMicroDocumentaryTransition(
  bindingInput: unknown,
  previousInput: unknown,
  nextInput: unknown,
) {
  const binding = BindingSchema.parse(bindingInput);
  const next = MicroDocumentaryCheckpointSchema.parse(nextInput);
  const stage = validate(next, binding);
  if (previousInput === undefined) {
    requireValid(
      stage === 1 && next.sections.length === 0,
      "First documentary record must contain only the outline.",
    );
  } else {
    const previous = MicroDocumentaryCheckpointSchema.parse(previousInput);
    requireValid(
      stage === validate(previous, binding) + 1,
      "Documentary stage sequence differs.",
    );
    requireDocumentExtension(previous, next);
  }
  return stage;
}

export function inspectMicroDocumentaryCheckpoint(
  bindingInput: unknown,
  checkpoint: unknown,
) {
  return validate(
    MicroDocumentaryCheckpointSchema.parse(checkpoint),
    BindingSchema.parse(bindingInput),
  );
}

function filename(index: number) {
  return "documentary-" + String(index).padStart(3, "0") + ".json";
}

// Private detached storage only. A production caller must additionally fence
// writes with a DB job lease and reconcile hosted reservations separately.
// Each immutable file stores the outline or active section, not all prior sections.
export function openMicroDocumentaryStore(path: string, value: unknown) {
  const binding = BindingSchema.parse(value);
  const dir = requirePrivateDirectory(path);
  const lock = join(dir, "documentary-writer.lock");
  const lockFd = openSync(lock, "wx", 0o600);
  let latest: MicroDocumentaryCheckpoint | undefined;
  let previousSha256: string | null = null;
  let index = 0;
  let closed = false;
  let failed = false;

  function close() {
    if (closed) return;
    closed = true;
    closeSync(lockFd);
    unlinkSync(lock);
    syncDirectory(dir);
  }

  function assertOpen() {
    requireValid(
      !closed && !failed,
      "Documentary store closed or requires recovery.",
    );
  }

  function verifyNext(next: MicroDocumentaryCheckpoint, expected: number) {
    requireValid(
      validate(next, binding) === expected,
      "Documentary stage sequence differs.",
    );
    if (latest) requireDocumentExtension(latest, next);
    else
      requireValid(
        next.sections.length === 0,
        "First documentary record must contain only the outline.",
      );
  }

  try {
    fsyncSync(lockFd);
    syncDirectory(dir);
    const names = readdirSync(dir)
      .filter((name) => name !== "documentary-writer.lock")
      .sort();
    for (const name of names) {
      const expected = index + 1;
      requireValid(
        name === filename(expected),
        "Unexpected or missing documentary record.",
      );
      const recordPath = join(dir, name);
      const info = lstatSync(recordPath);
      requireValid(
        info.isFile() && !(info.mode & 0o077) && info.size <= maxBytes,
        "Unsafe documentary checkpoint file.",
      );
      const bytes = readFileSync(recordPath);
      const record = RecordSchema.parse(JSON.parse(bytes.toString("utf8")));
      requireValid(
        record.index === expected && record.previousSha256 === previousSha256,
        "Documentary checkpoint hash chain differs.",
      );
      let next: MicroDocumentaryCheckpoint;
      if (record.kind === "outline") {
        requireValid(!latest, "Duplicate documentary outline.");
        next = record.value;
      } else {
        requireValid(latest, "Documentary outline missing.");
        const sections = latest.sections.slice();
        const position = record.value.input.sectionIndex;
        requireValid(
          position === sections.length || position === sections.length - 1,
          "Documentary section record is out of order.",
        );
        sections[position] = record.value;
        next = MicroDocumentaryCheckpointSchema.parse({ ...latest, sections });
      }
      verifyNext(next, expected);
      latest = next;
      previousSha256 = hash(bytes);
      index = expected;
    }
  } catch (error) {
    close();
    throw error;
  }

  return {
    load() {
      assertOpen();
      return latest ? structuredClone(latest) : undefined;
    },
    async save(input: MicroDocumentaryCheckpoint) {
      assertOpen();
      const next = MicroDocumentaryCheckpointSchema.parse(input);
      const expected = index + 1;
      verifyNext(next, expected);
      const record: RecordValue = RecordSchema.parse(
        latest
          ? {
              index: expected,
              previousSha256,
              kind: "section",
              value: next.sections.at(-1)!,
            }
          : { index: expected, previousSha256, kind: "outline", value: next },
      );
      const bytes = Buffer.from(JSON.stringify(record) + "\n");
      requireValid(
        bytes.length <= maxBytes,
        "Documentary checkpoint is too large.",
      );
      const temp = join(dir, ".documentary-" + randomUUID() + ".tmp");
      try {
        const fd = openSync(temp, "wx", 0o600);
        try {
          writeFileSync(fd, bytes);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        linkSync(temp, join(dir, filename(expected)));
        syncDirectory(dir);
        unlinkSync(temp);
        syncDirectory(dir);
        latest = structuredClone(next);
        previousSha256 = hash(bytes);
        index = expected;
      } catch (error) {
        // Publication might have succeeded before an I/O failure. Refuse all
        // further work on this handle; retain evidence for explicit recovery.
        failed = true;
        throw error;
      }
    },
    close,
  };
}
