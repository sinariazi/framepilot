import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openMicroDocumentaryStore } from "./documentary-micro-document-store.ts";
import {
  documentarySectionDurations,
  generateMicroDocumentaryDraft,
  type MicroDocumentaryCheckpoint,
} from "./documentary.ts";
import { segmentCount } from "./generation.ts";
import { type AiProvider, type GenerationRequest } from "./types.ts";

const brief = {
  schemaVersion: 1,
  topic: "HTTP",
  audience: "Beginners",
  tone: "educational",
  language: "en",
  targetDurationSec: 900,
  format: { width: 1920, height: 1080, fps: 30 },
  themeId: "minimal-ink",
};
const durations = documentarySectionDurations(brief.targetDurationSec);
const count = durations.reduce(
  (sum, duration) => sum + segmentCount(duration),
  0,
);
const identity = {
  provider: "ollama",
  model: "fixture",
  digest: "a".repeat(64),
} as const;
const runId = "micro-documentary-fixture";
const outline = {
  title: "HTTP explained",
  thesis: "A coherent introduction",
  terminology: ["HTTP"],
  sections: durations.map((_, index) => ({
    heading: "Chapter " + (index + 1),
    objective: "Explore topic " + (index + 1),
  })),
};

function fixture(
  startScene = 0,
  allowGeneration = true,
  startPlan = startScene,
) {
  let scene = startScene;
  let plans = startPlan;
  let calls = 0;
  let outlines = 0;
  const provider: AiProvider = {
    async listModels() {
      return [{ name: identity.model, digest: identity.digest }];
    },
    async unload() {},
    async generate<T>(request: GenerationRequest<T>) {
      if (!allowGeneration) throw new Error("Unexpected inference");
      calls++;
      const context = JSON.parse(request.messages[1]!.content);
      let response: unknown;
      if (context.outlineLimits) {
        outlines++;
        response = outline;
      } else if (context.narrativeRole) {
        plans++;
        response = { objective: "Explain distinct concept " + plans };
      } else if (context.budget) {
        scene++;
        response = {
          narration:
            [
              "Concept",
              String(scene),
              ...Array.from(
                { length: context.budget.targetWords - 2 },
                () => "example",
              ),
            ].join(" ") + ".",
        };
      } else if (context.type === "typography") {
        response = { type: "typography", headline: "Concept " + scene };
      } else {
        throw new Error("Unexpected request");
      }
      return {
        model: identity.model,
        data: request.validator.parse(response),
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  return { provider, calls: () => calls, outlines: () => outlines };
}

describe("full micro documentary orchestration", () => {
  it("durably recovers a partial section from disk and preserves every accepted record", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "fp-micro-document-")));
    const binding = { brief, identity, runId };
    let store = openMicroDocumentaryStore(dir, binding);
    try {
      expect(store.load()).toBeUndefined();
      expect(() => openMicroDocumentaryStore(dir, binding)).toThrow();
      const initial = fixture();
      const firstSectionScenes = segmentCount(durations[0]!);
      const stopAfter = 1 + firstSectionScenes + 2;
      let writes = 0;
      await expect(
        generateMicroDocumentaryDraft(initial.provider, brief, {
          identity,
          runId,
          onCheckpoint: async (value) => {
            await store.save(value);
            writes++;
            if (writes === stopAfter)
              throw new Error("Interrupted after durable write");
          },
        }),
      ).rejects.toThrow("Interrupted after durable write");
      expect(initial.calls()).toBe(stopAfter);
      const saved = store.load()!;
      expect(saved.sections[0]?.plan).toHaveLength(firstSectionScenes);
      expect(saved.sections[0]?.scenes).toHaveLength(1);
      expect(saved.sections[0]?.scenes[0]?.visual).toBeDefined();
      const original = new Map(
        readdirSync(dir)
          .filter((name) => name.endsWith(".json"))
          .map((name) => [name, readFileSync(join(dir, name), "utf8")]),
      );
      expect(original.size).toBe(stopAfter);
      store.close();
      expect(() => store.load()).toThrow();
      expect(() =>
        openMicroDocumentaryStore(dir, { ...binding, runId: "wrong-run" }),
      ).toThrow("binding changed");
      store = openMicroDocumentaryStore(dir, binding);
      expect(store.load()).toEqual(saved);
      const copy = store.load()!;
      copy.outline.title = "Mutated caller copy";
      expect(store.load()).toEqual(saved);
      await expect(store.save(saved)).rejects.toThrow("stage sequence differs");

      // Keep fixture counters consistent with the accepted plan and narration prefix.
      // Complete the first section with the exact next expected synthetic scene.
      const next = fixture(1, true, firstSectionScenes);
      let checkedMutation = false;
      const result = await generateMicroDocumentaryDraft(next.provider, brief, {
        identity,
        runId,
        resume: saved,
        onCheckpoint: async (value) => {
          if (!checkedMutation) {
            checkedMutation = true;
            const changed = structuredClone(value);
            changed.sections[0]!.plan[0]!.data.heading =
              "Changed accepted heading";
            await expect(store.save(changed)).rejects.toThrow(
              "extend the accepted prefix",
            );
            const skipped = structuredClone(value);
            skipped.sections[0]!.scenes[1]!.visual = structuredClone(
              saved.sections[0]!.scenes[0]!.visual!,
            );
            await expect(store.save(skipped)).rejects.toThrow(
              "stage sequence differs",
            );
          }
          await store.save(value);
        },
      });
      expect(checkedMutation).toBe(true);
      expect(next.outlines()).toBe(0);
      expect(next.calls()).toBe(1 + count * 3 - stopAfter);
      expect(result.checkpoint.sections[0]?.plan).toEqual(
        saved.sections[0]?.plan,
      );
      expect(result.checkpoint.sections[0]?.scenes[0]).toEqual(
        saved.sections[0]?.scenes[0],
      );
      for (const [name, bytes] of original)
        expect(readFileSync(join(dir, name), "utf8")).toBe(bytes);
      store.close();
      expect(readdirSync(dir)).toHaveLength(1 + count * 3);
      store = openMicroDocumentaryStore(dir, binding);
      expect(store.load()).toEqual(result.checkpoint);
      const replay = fixture(0, false);
      expect(
        await generateMicroDocumentaryDraft(replay.provider, brief, {
          identity,
          runId,
          resume: store.load(),
          onCheckpoint: (value) => store.save(value),
        }),
      ).toEqual(result);
      expect(replay.calls()).toBe(0);
      store.close();

      const first = join(dir, "documentary-001.json");
      const bytes = readFileSync(first, "utf8");
      writeFileSync(first, bytes + " ");
      expect(() => openMicroDocumentaryStore(dir, binding)).toThrow(
        "hash chain differs",
      );
      writeFileSync(first, bytes);
      rmSync(join(dir, "documentary-002.json"));
      expect(() => openMicroDocumentaryStore(dir, binding)).toThrow(
        "missing documentary record",
      );
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("persists each stage, resumes after a section boundary and replays without inference", async () => {
    let saved: MicroDocumentaryCheckpoint | undefined;
    let writes = 0;
    const initial = fixture();
    const firstSectionScenes = segmentCount(durations[0]!);
    const stopAfter = 1 + firstSectionScenes * 3;
    await expect(
      generateMicroDocumentaryDraft(initial.provider, brief, {
        identity,
        runId,
        onCheckpoint: async (value) => {
          saved = structuredClone(value);
          writes++;
          if (writes === stopAfter)
            throw new Error("Stop after durable checkpoint");
        },
      }),
    ).rejects.toThrow("Stop after durable checkpoint");
    expect(initial.calls()).toBe(stopAfter);
    expect(initial.outlines()).toBe(1);
    expect(saved?.sections).toHaveLength(1);
    expect(saved?.sections[0]?.scenes).toHaveLength(firstSectionScenes);
    const frozen = structuredClone(saved!);
    const next = fixture(firstSectionScenes);
    const result = await generateMicroDocumentaryDraft(next.provider, brief, {
      identity,
      runId,
      resume: frozen,
      onCheckpoint: async (value) => {
        saved = structuredClone(value);
        writes++;
      },
    });
    expect(next.outlines()).toBe(0);
    expect(next.calls()).toBe((count - firstSectionScenes) * 3);
    expect(writes).toBe(1 + count * 3);
    expect(result.checkpoint.sections[0]).toEqual(frozen.sections[0]);
    expect(result.checkpoint.sections).toHaveLength(durations.length);
    expect(result.script.segments).toHaveLength(count);
    expect(result.storyboard.scenes).toHaveLength(count);
    expect(new Set(result.script.segments.map((item) => item.id)).size).toBe(
      count,
    );
    expect(result.storyboard.scenes.map((item) => item.id)).toEqual(
      result.script.segments.map((item) => item.id),
    );
    expect(
      result.storyboard.scenes.reduce(
        (sum, item) => sum + item.estimatedDurationSec,
        0,
      ),
    ).toBeCloseTo(900, 5);
    expect(result.editorialApproval).toBe(false);
    expect(result.persistedToProduction).toBe(false);
    const replay = fixture(0, false);
    const again = await generateMicroDocumentaryDraft(replay.provider, brief, {
      identity,
      runId,
      resume: result.checkpoint,
      onCheckpoint: async () => {
        throw new Error("Unexpected persistence");
      },
    });
    expect(again).toEqual(result);
    expect(replay.calls()).toBe(0);

    const reordered = structuredClone(result.checkpoint);
    [reordered.sections[0], reordered.sections[1]] = [
      reordered.sections[1]!,
      reordered.sections[0]!,
    ];
    await expect(
      generateMicroDocumentaryDraft(replay.provider, brief, {
        identity,
        runId,
        resume: reordered,
        onCheckpoint: async () => {
          throw new Error("Unexpected persistence");
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      generateMicroDocumentaryDraft(replay.provider, brief, {
        identity,
        runId: "different-run",
        resume: result.checkpoint,
        onCheckpoint: async () => {
          throw new Error("Unexpected persistence");
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(replay.calls()).toBe(0);
  });
});
