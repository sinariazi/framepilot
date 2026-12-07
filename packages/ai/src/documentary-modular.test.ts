import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assembleModularDocumentary,
  generateModularEpisode,
  modularEpisodeInput,
  modularPlanFromOutline,
  planModularDocumentary,
  validateModularEpisodeCheckpoint,
} from "./documentary-modular.ts";
import {
  runLocalModularDocumentary,
  runLocalModularEpisode,
} from "./documentary-modular-store.ts";
import { documentarySectionDurations } from "./documentary.ts";
import { AiError, type AiProvider, type GenerationRequest } from "./types.ts";
import { type MicroSectionCheckpoint } from "./documentary-micro-section.ts";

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
const identity = {
  provider: "ollama",
  model: "fixture",
  digest: "a".repeat(64),
} as const;
const outline = {
  title: "HTTP explained",
  thesis: "A coherent introduction",
  terminology: ["HTTP"],
  sections: documentarySectionDurations(900).map((_, i) => ({
    heading: "Chapter " + (i + 1),
    objective: "Explore topic " + (i + 1),
  })),
};
function fixture(failures = 0) {
  const calls: { kind: string; episode?: number; position?: number }[] = [];
  let rejected = 0;
  const provider: AiProvider = {
    async listModels() {
      return [{ name: identity.model, digest: identity.digest }];
    },
    async unload() {},
    async generate<T>(request: GenerationRequest<T>) {
      const context = JSON.parse(request.messages[1]!.content);
      let value: unknown;
      if (context.outlineLimits) {
        calls.push({ kind: "outline" });
        value = outline;
      } else if (context.narrativeRole) {
        const episode = Number(context.section.heading.split(" ").at(-1));
        const position = context.position as number;
        calls.push({ kind: "plan", episode, position });
        expect(context.episodeContinuity.position).toBe(
          episode === 1
            ? "opening"
            : episode === 8
              ? "closing"
              : "continuation",
        );
        expect(context.episodeContinuity.terminology).toEqual(["HTTP"]);
        expect(context.episodeContinuity.previousObjective).toBe(
          episode === 1 ? undefined : "Explore topic " + (episode - 1),
        );
        if (episode === 1 && position === 2 && rejected < failures) {
          rejected++;
          throw new AiError(
            "SCHEMA_INVALID",
            "Synthetic episode planning failure",
          );
        }
        value = {
          objective:
            "Explain distinct concept " + ((episode - 1) * 8 + position),
        };
      } else if (context.budget) {
        const n = Number(context.sceneObjective.split(" ").at(-1));
        calls.push({
          kind: "narration",
          episode: Math.ceil(n / 8),
          position: ((n - 1) % 8) + 1,
        });
        value = {
          narration:
            [
              "Concept",
              String(n),
              ...Array.from(
                { length: context.budget.targetWords - 2 },
                () => "example",
              ),
            ].join(" ") + ".",
        };
      } else {
        expect(context.type).toBe("typography");
        const n = Number(context.narration.split(" ")[1]);
        calls.push({
          kind: "visual",
          episode: Math.ceil(n / 8),
          position: ((n - 1) % 8) + 1,
        });
        value = { type: "typography", headline: "Concept " + n };
      }
      return {
        data: request.validator.parse(value),
        model: identity.model,
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  return { provider, calls };
}
const directory = () =>
  realpathSync(mkdtempSync(join(tmpdir(), "fp-modular-")));

describe("independent modular documentary episodes", () => {
  it("plans once, generates chapters out of order and assembles by frozen position without inference", async () => {
    const f = fixture();
    const plan = await planModularDocumentary(f.provider, brief, {
      identity,
      runId: "modular-fixture",
    });
    expect(f.calls).toEqual([{ kind: "outline" }]);
    const inputs = outline.sections.map((_, i) => modularEpisodeInput(plan, i));
    expect(inputs.map((x) => x.brief.targetDurationSec)).toEqual([
      112, 113, 112, 113, 112, 113, 112, 113,
    ]);
    expect(
      inputs.every(
        (x) =>
          x.priorNarrations.length === 0 &&
          x.priorHeadings.length === 0 &&
          x.previousNarration === undefined,
      ),
    ).toBe(true);
    expect(new Set(inputs.map((x) => x.runId)).size).toBe(8);
    const episodes: MicroSectionCheckpoint[] = [];
    for (const index of [7, 3, 0, 5, 1, 6, 2, 4]) {
      const result = await generateModularEpisode(f.provider, plan, index, {
        onCheckpoint: async () => {},
      });
      episodes.push(result.checkpoint);
    }
    expect(f.calls).toHaveLength(193);
    const result = assembleModularDocumentary(plan, episodes);
    expect(result.storyboard.scenes).toHaveLength(64);
    expect(result.storyboard.scenes[0]?.id).toBe("episode-01-scene-01");
    expect(result.storyboard.scenes.at(-1)?.id).toBe("episode-08-scene-08");
    expect(result.storyboard.scenes[0]?.narration).toMatch(/^Concept 1 /);
    expect(result.storyboard.scenes.at(-1)?.narration).toMatch(/^Concept 64 /);
    expect(
      Math.round(
        result.storyboard.scenes.reduce(
          (n, item) => n + item.estimatedDurationSec,
          0,
        ) * 10,
      ),
    ).toBe(9000);
    expect(result.editorialApproval).toBe(false);
    expect(result.measuredAudioCertified).toBe(false);
    expect(assembleModularDocumentary(plan, [...episodes].reverse())).toEqual(
      result,
    );
    expect(f.calls).toHaveLength(193);
    expect(() => assembleModularDocumentary(plan, episodes.slice(1))).toThrow(
      "All episodes",
    );
    expect(() =>
      assembleModularDocumentary(plan, [episodes[1], ...episodes.slice(1)]),
    ).toThrow("Duplicate episode");
    expect(() =>
      validateModularEpisodeCheckpoint(plan, 0, episodes[0]),
    ).toThrow("binding");
    expect(() =>
      assembleModularDocumentary({ ...plan, runId: "different" }, episodes),
    ).toThrow("binding");
    const corrupted = structuredClone(episodes);
    corrupted[0]!.scenes.pop();
    expect(() => assembleModularDocumentary(plan, corrupted)).toThrow(
      "Incomplete",
    );
    const first = episodes.find((x) => x.input.sectionIndex === 0)!;
    const second = structuredClone(
      episodes.find((x) => x.input.sectionIndex === 1)!,
    );
    second.scenes[0]!.narration.data.narration =
      first.scenes[0]!.narration.data.narration;
    expect(() =>
      assembleModularDocumentary(
        plan,
        episodes.map((x) => (x.input.sectionIndex === 1 ? second : x)),
      ),
    ).toThrow();
  });

  it("continues later episodes after a domain failure, resumes only the failed episode and preserves all durable work", async () => {
    const dir = directory();
    try {
      const f = fixture(2);
      const plan = await planModularDocumentary(f.provider, brief, {
        identity,
        runId: "retry-fixture",
      });
      const partial = await runLocalModularEpisode(dir, plan, 0, f.provider);
      expect(partial.status).toBe("retryable");
      expect(partial.attempts).toBe(1);
      expect(partial.checkpoint?.plan).toHaveLength(1);
      const firstPath = join(dir, "episode-01", "checkpoint-001.json");
      const original = readFileSync(firstPath, "utf8");
      // Independently complete another chapter before retrying chapter one.
      const independent = await runLocalModularEpisode(
        dir,
        plan,
        1,
        f.provider,
      );
      expect(independent.status).toBe("complete");
      const completedDir = join(dir, "episode-02");
      const frozen = new Map(
        readdirSync(completedDir).map((name) => [
          name,
          readFileSync(join(completedDir, name), "utf8"),
        ]),
      );
      const result = await runLocalModularDocumentary(dir, plan, f.provider);
      expect(result.status).toBe("complete");
      expect(result.result?.storyboard.scenes).toHaveLength(64);
      expect(
        f.calls.filter(
          (x) => x.kind === "plan" && x.episode === 1 && x.position === 1,
        ),
      ).toHaveLength(1);
      expect(
        f.calls.filter(
          (x) => x.kind === "plan" && x.episode === 1 && x.position === 2,
        ),
      ).toHaveLength(3);
      expect(f.calls.filter((x) => x.episode === 2)).toHaveLength(24);
      expect(readFileSync(firstPath, "utf8")).toBe(original);
      for (const [name, bytes] of frozen)
        expect(readFileSync(join(completedDir, name), "utf8")).toBe(bytes);
      const calls = f.calls.length;
      expect(await runLocalModularDocumentary(dir, plan, f.provider)).toEqual(
        result,
      );
      expect(f.calls).toHaveLength(calls);
      await expect(
        runLocalModularEpisode(
          dir,
          { ...plan, runId: "different" },
          0,
          f.provider,
        ),
      ).rejects.toThrow("plan changed");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("exhausts only the failed chapter, preserves seven completed chapters and never silently resets attempts", async () => {
    const dir = directory();
    try {
      const f = fixture(100);
      const plan = await planModularDocumentary(f.provider, brief, {
        identity,
        runId: "exhausted-fixture",
      });
      const result = await runLocalModularDocumentary(dir, plan, f.provider);
      expect(result.status).toBe("incomplete");
      expect(result.completed).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(result.exhausted).toEqual([0]);
      expect(result.result).toBeUndefined();
      expect(
        f.calls.filter((x) => x.episode === 1 && x.position === 2),
      ).toHaveLength(6);
      const calls = f.calls.length;
      expect(await runLocalModularDocumentary(dir, plan, f.provider)).toEqual(
        result,
      );
      expect(f.calls).toHaveLength(calls);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("can explicitly reuse an old outline without silently importing its episode checkpoints", async () => {
    const f = fixture();
    const plan = await planModularDocumentary(f.provider, brief, {
      identity,
      runId: "original",
    });
    const old = {
      policy: "micro-documentary-v1",
      sectionPolicy: "documentary-micro-v2",
      pacingProfileId: plan.pacingProfileId,
      brief: plan.brief,
      identity,
      runId: plan.runId,
      outline: plan.outline,
      outlineGeneration: plan.outlineGeneration,
      sections: [],
    };
    const reused = modularPlanFromOutline(old, "new-production");
    expect(reused.outline).toEqual(plan.outline);
    expect(reused.outlineSourceRunId).toBe("original");
    expect(reused.runId).toBe("new-production");
    expect(f.calls).toHaveLength(1);
    expect(modularEpisodeInput(reused, 0).runId).not.toBe(
      modularEpisodeInput(plan, 0).runId,
    );
  });
});
