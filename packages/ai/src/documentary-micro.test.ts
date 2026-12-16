import { describe, expect, it } from "vitest";
import { FormatSchema } from "@framepilot/schemas";
import {
  adaptiveMicroWordBudget,
  adaptiveHybridRepairWordBudget,
  assembleMicroSection,
  checkedMicroNarration,
  compileMicroVisual,
  microNarrationRequest,
  microSceneWordBudgets,
} from "./documentary-micro.ts";
import {
  DOCUMENTARY_PACING_PROFILE,
  productionNarrationBudget,
} from "./pacing.ts";

const planning = {
  profileId: DOCUMENTARY_PACING_PROFILE.id,
  trailingPause: true,
};
const landscape = FormatSchema.parse({ width: 1920, height: 1080, fps: 30 });
const portrait = FormatSchema.parse({ width: 1080, height: 1920, fps: 30 });
const segment = {
  id: "scene-1",
  heading: "Request",
  narration: "The browser sends a request to the server.",
};
const diagram = {
  type: "diagram",
  title: "Request",
  nodes: [
    { label: "Browser", kind: "browser" },
    { label: "Server", kind: "server" },
  ],
  edges: [{ from: 1, to: 2 }],
};

describe("documentary micro-generation", () => {
  it("aims for the interior of a narrow final scene range without changing acceptance", () => {
    const budget = { minWords: 24, targetWords: 24, maxWords: 30 };
    const input = {
      model: "test-model",
      language: "en",
      thesis: "How the web works",
      sectionObjective: "Explain HTTP requests",
      sceneObjective: "Transition to load balancing",
      budget,
    };
    const first = microNarrationRequest(input);
    expect(JSON.parse(first.messages[1]!.content).budget).toEqual({
      minWords: 24,
      targetWords: 27,
      maxWords: 30,
    });
    for (const length of [35, 22]) {
      const draft = Array.from({ length }, (_, index) => "word" + index).join(
        " ",
      );
      const repair = microNarrationRequest(input, "Old target 24", draft);
      const context = JSON.parse(repair.messages[1]!.content);
      expect(context.budget).toEqual({
        minWords: 24,
        targetWords: 27,
        maxWords: 30,
      });
      expect(context.rejectedDraftWords).toBe(length);
      expect(context.desiredWordChange).toBe(27 - length);
      expect(context.repair).toContain("Aim for 27");
      expect(context.repair).not.toContain("Old target");
      expect(repair.messages[0]?.content).toContain("Aim for 27");
    }
    expect(budget.targetWords).toBe(24);
    for (const length of [24, 27, 30]) {
      const narration = Array(length).fill("word").join(" ");
      expect(checkedMicroNarration({ narration }, "en", budget)).toBe(
        narration,
      );
    }
    for (const length of [23, 31]) {
      const narration = Array(length).fill("word").join(" ");
      expect(() =>
        checkedMicroNarration({ narration }, "en", budget),
      ).toThrow();
    }
  });

  it("preserves section feasibility at both extremes of every adaptive prefix", () => {
    const budgets = microSceneWordBudgets(112, "en", 8, planning);
    const min = budgets.reduce((sum, budget) => sum + budget.minWords, 0);
    const max = budgets.reduce((sum, budget) => sum + budget.maxWords, 0);
    const first = adaptiveMicroWordBudget(budgets, []);
    expect(first.maxWords).toBeGreaterThanOrEqual(50);
    for (let mask = 0; mask < 256; mask++) {
      const prefix: number[] = [];
      while (prefix.length < budgets.length) {
        const budget = adaptiveMicroWordBudget(budgets, prefix);
        expect(budget.minWords).toBeLessThanOrEqual(budget.targetWords);
        expect(budget.targetWords).toBeLessThanOrEqual(budget.maxWords);
        prefix.push(
          mask & (1 << prefix.length) ? budget.minWords : budget.maxWords,
        );
      }
      const total = prefix.reduce((sum, words) => sum + words, 0);
      expect(total).toBeGreaterThanOrEqual(min);
      expect(total).toBeLessThanOrEqual(max);
    }
  });

  it("allows a denser hybrid worked example while keeping chapter duration unchanged", () => {
    const finalPlanning = { ...planning, trailingPause: false };
    const allocations = microSceneWordBudgets(113, "en", 8, finalPlanning);
    const currentWords = [39, 36, 39, 39, 36, 37, 123, 37];
    const budget = adaptiveHybridRepairWordBudget(allocations, currentWords, 6);
    expect(allocations[6]).toEqual({
      minWords: 34,
      targetWords: 37,
      maxWords: 41,
    });
    expect(budget).toEqual({ minWords: 24, targetWords: 38, maxWords: 54 });
    expect(
      checkedMicroNarration(
        { narration: Array(43).fill("word").join(" ") },
        "en",
        budget,
      ),
    ).toBe(Array(43).fill("word").join(" "));
    expect(() =>
      checkedMicroNarration(
        { narration: Array(68).fill("word").join(" ") },
        "en",
        budget,
      ),
    ).toThrow();
    const chapter = productionNarrationBudget(113, "en", 8, finalPlanning);
    expect(263 + budget.minWords).toBeGreaterThanOrEqual(chapter.minWords);
    expect(263 + budget.maxWords).toBeLessThanOrEqual(chapter.maxWords);
    expect(
      adaptiveHybridRepairWordBudget(allocations, currentWords, 3),
    ).toEqual(allocations[3]);
  });

  it.each([112, 113, 120])(
    "preserves section budgets at %s seconds",
    (seconds) => {
      const total = productionNarrationBudget(seconds, "en", 8, planning);
      const budgets = microSceneWordBudgets(seconds, "en", 8, planning);
      expect(budgets).toHaveLength(8);
      for (const key of ["minWords", "targetWords", "maxWords"] as const) {
        expect(budgets.reduce((sum, budget) => sum + budget[key], 0)).toBe(
          total[key],
        );
      }
      for (const budget of budgets) {
        expect(budget.minWords).toBeLessThanOrEqual(budget.targetWords);
        expect(budget.targetWords).toBeLessThanOrEqual(budget.maxWords);
      }
    },
  );

  it("requests only one scene, with bounded output and no transport retry", () => {
    const budget = microSceneWordBudgets(112, "en", 8, planning)[0]!;
    const request = microNarrationRequest({
      model: "test-model",
      language: "en",
      thesis: "How the web works",
      sectionObjective: "Explain HTTP requests",
      sceneObjective: "Explain request headers",
      previousNarration: "A request starts with a method.",
      budget,
    });
    expect(request.maxTokens).toBe(512);
    expect(request.maxAttempts).toBe(1);
    expect(request.messages[0]?.content).toContain("exactly ONE scene");
    expect(
      request.validator.safeParse({ narration: "A request." }).success,
    ).toBe(true);
    expect(request.validator.safeParse({ scenes: [] }).success).toBe(false);
  });

  it("rejects a scene outside its budget without truncation", () => {
    const budget = { minWords: 3, targetWords: 4, maxWords: 5 };
    expect(
      checkedMicroNarration({ narration: "One two three four" }, "en", budget),
    ).toBe("One two three four");
    expect(() =>
      checkedMicroNarration({ narration: "One two" }, "en", budget),
    ).toThrow("Expand only this scene");
    expect(() =>
      checkedMicroNarration(
        { narration: "One two three four five six" },
        "en",
        budget,
      ),
    ).toThrow("Shorten only this scene");
  });

  it("assembles accepted narration with deterministic ordered IDs", () => {
    const budget = { minWords: 2, targetWords: 3, maxWords: 4 };
    const slots = [
      { heading: "Start", budget },
      { heading: "Finish", budget },
    ];
    const narrations = [
      { narration: "Start a request" },
      { narration: "Receive a response" },
    ];
    const script = assembleMicroSection("HTTP", "en", slots, narrations);
    expect(script.segments).toEqual([
      { id: "scene-1", heading: "Start", narration: "Start a request" },
      { id: "scene-2", heading: "Finish", narration: "Receive a response" },
    ]);
    expect(() =>
      assembleMicroSection("HTTP", "en", slots, narrations.slice(1)),
    ).toThrow("Incomplete micro-section");
    expect(() =>
      assembleMicroSection("HTTP", "en", slots, [narrations[0], narrations[0]]),
    ).toThrow("Duplicate narration");
  });

  it("compiles stable diagram IDs, edges, layout and animation", () => {
    const scene = compileMicroVisual(diagram, segment, 14, landscape);
    expect(scene).toMatchObject({
      id: segment.id,
      narration: segment.narration,
      estimatedDurationSec: 14,
      props: {
        layout: "horizontal",
        animation: "flow",
        nodes: [{ id: "node-1" }, { id: "node-2" }],
        edges: [{ from: "node-1", to: "node-2" }],
        groups: [],
      },
    });
    const staticScene = compileMicroVisual(
      diagram,
      { ...segment, narration: "A browser and server are distinct." },
      14,
      portrait,
    );
    expect(staticScene.props).toMatchObject({
      layout: "vertical",
      animation: "reveal",
    });
  });

  it("removes exact duplicate edges but never guesses missing endpoints", () => {
    const repeated = {
      ...diagram,
      edges: [...diagram.edges, ...diagram.edges],
    };
    expect(
      compileMicroVisual(repeated, segment, 14, landscape).props,
    ).toMatchObject({
      edges: [{ from: "node-1", to: "node-2" }],
    });
    for (const edge of [
      { from: 1, to: 3 },
      { from: 1, to: 1 },
    ]) {
      expect(() =>
        compileMicroVisual(
          { ...diagram, edges: [edge] },
          segment,
          14,
          landscape,
        ),
      ).toThrow("Repair this scene only");
    }
  });

  it("rejects model-authored renderer controls and duplicate node labels", () => {
    expect(() =>
      compileMicroVisual(
        { ...diagram, animation: "flow" },
        segment,
        14,
        landscape,
      ),
    ).toThrow("Invalid micro-visual concept");
    expect(() =>
      compileMicroVisual(
        { ...diagram, nodes: [diagram.nodes[0], diagram.nodes[0]] },
        segment,
        14,
        landscape,
      ),
    ).toThrow("distinct audience-facing");
  });

  it("compiles comparison, whiteboard and typography without animation enums", () => {
    const comparison = {
      type: "comparison",
      title: "Methods",
      left: { label: "GET", detail: "Read a resource" },
      right: { label: "POST", detail: "Submit data" },
    };
    expect(
      compileMicroVisual(comparison, segment, 14, landscape).props,
    ).toMatchObject({ animation: "reveal" });
    const whiteboard = {
      type: "whiteboard",
      title: "Steps",
      steps: ["Send request", "Read response"],
    };
    expect(
      compileMicroVisual(whiteboard, segment, 14, landscape).props,
    ).toMatchObject({
      animation: "draw",
      steps: [{ label: "Send request" }, { label: "Read response" }],
    });
    expect(
      compileMicroVisual(
        { type: "typography", headline: "HTTP" },
        segment,
        14,
        landscape,
      ).props,
    ).toMatchObject({ animation: "fade-up" });
  });
});
