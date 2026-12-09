import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChannelProfileV1Schema,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticPlanV1,
  compileChannelSemanticChoreographyV1,
  type EditorialLayoutSelection,
} from "@framepilot/schemas";
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../schemas/src/channel-semantic-plan.fixture.ts";
import { ChannelSemanticVisualFrame } from "./ChannelSemanticVisualFrame.tsx";
import {
  editorialObjectBounds,
  layoutEditorialRelationship,
} from "./editorial-composition-layout.ts";

const person = {
  kind: "person",
  expression: "confused",
  pose: "thinking",
} as const;
function fixture(character: boolean, count: number) {
  const profile = character
    ? ChannelProfileV1Schema.parse(humanInput)
    : semanticProfile;
  const reference = character
    ? { presetId: profile.theme.id, presetVersion: profile.revision }
    : semanticReference;
  const objects = character
    ? [
        { kind: "person", label: "Learner" },
        { kind: "brain", label: "Attention" },
        { kind: "clock", label: "Time" },
        { kind: "browser", label: "Task" },
      ].slice(0, count)
    : semanticPlan.objects.slice(0, count);
  const plan = {
    ...semanticPlan,
    title: character ? "When attention wanders" : "Network components",
    objects,
    cues: semanticPlan.cues.map((cue) => ({
      ...cue,
      updates: [],
      event: { kind: "none" },
      annotation: null,
    })),
  };
  const choreography = {
    version: 1,
    kind: "channel-semantic-choreography",
    cues: semanticSource.captions.map((cue) => ({
      captionId: cue.id,
      shot: "wide",
      focus: null,
    })),
  };
  const layoutTrack = {
    version: 1,
    kind: "channel-editorial-layout",
    cues: semanticSource.captions.map((cue, i) => ({
      captionId: cue.id,
      layout:
        i < 2
          ? character
            ? "character-story"
            : "internal-mechanism"
          : "default",
      order: i < 2 ? objects.map((_, n) => n) : [],
      ...(character && i < 2
        ? {
            appearance:
              i === 0
                ? person
                : {
                    kind: "person",
                    expression: "determined",
                    pose: "pointing",
                  },
          }
        : {}),
    })),
  };
  const compiled = compileChannelSemanticPlanV1(
    profile,
    reference,
    semanticSource,
    plan,
  );
  const motion = compileChannelSemanticChoreographyV1(compiled, choreography);
  return {
    profile,
    reference,
    plan,
    choreography,
    layoutTrack,
    compiled,
    motion,
  };
}

describe("grouped editorial geometry", () => {
  for (const portrait of [false, true]) {
    const region = portrait
      ? { x: 0, y: 140, width: 675, height: 580 }
      : { x: 0, y: 100, width: 1200, height: 350 };
    for (const layout of ["internal-mechanism", "character-story"] as const) {
      for (const count of [2, 3, 4]) {
        it(`separates lead and context: ${layout}, ${count}, ${portrait}`, () => {
          const order = Array.from({ length: count }, (_, i) => count - i - 1);
          const selection: EditorialLayoutSelection = { layout, order };
          const input = { region, portrait, selection };
          const result = layoutEditorialRelationship(input);
          expect(layoutEditorialRelationship(input)).toEqual(result);
          expect(result.connectors).toEqual([]);
          const lead = result.lead!,
            group = result.group!;
          for (const [i, p] of result.placements.entries()) {
            const b = editorialObjectBounds(p);
            const cell = i === order[0] ? lead : group;
            expect(b.x).toBeGreaterThan(cell.x);
            expect(b.y).toBeGreaterThan(cell.y);
            expect(b.x + b.width).toBeLessThan(cell.x + cell.width);
            expect(b.y + b.height).toBeLessThan(cell.y + cell.height);
            for (const other of result.placements
              .slice(i + 1)
              .map(editorialObjectBounds)) {
              expect(
                b.x + b.width <= other.x ||
                  other.x + other.width <= b.x ||
                  b.y + b.height <= other.y ||
                  other.y + other.height <= b.y,
              ).toBe(true);
            }
          }
        });
      }
    }
  }
});

describe("grouped editorial contracts and rendering", () => {
  it("requires a person in the leading slot and explicit compatible appearance", () => {
    const { compiled, motion, layoutTrack } = fixture(true, 3);
    const compile = (first: unknown) =>
      compileChannelEditorialLayoutV1(compiled, motion, {
        ...layoutTrack,
        cues: [first, ...layoutTrack.cues.slice(1)],
      });
    const first = layoutTrack.cues[0]!;
    expect(compile(first).at(0)?.appearance).toEqual(person);
    expect(() => compile({ ...first, order: [1, 0, 2] })).toThrow(/roster/);
    expect(() => compile({ ...first, appearance: undefined })).toThrow(
      /appearance/,
    );
    expect(() =>
      compile({ ...first, appearance: { kind: "brain", state: "active" } }),
    ).toThrow(/appearance/);
    expect(() =>
      compile({
        ...first,
        layout: "internal-mechanism",
        appearance: undefined,
      }),
    ).toThrow(/roster/);
    expect(() => compile({ ...first, layout: "cause-effect" })).toThrow(
      /appearance/,
    );
  });
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ]) {
    for (const character of [false, true]) {
      it(`renders grouped layout ${character} at ${format.width}`, () => {
        const { profile, reference, plan, choreography, layoutTrack } = fixture(
          character,
          3,
        );
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ChannelSemanticVisualFrame, {
              profile,
              reference,
              plan,
              source: semanticSource,
              format,
              frame,
              captionMode: "burned-in",
              choreography,
              presentation: "editorial-v1",
              layoutTrack,
            }),
          );
        const first = render(0);
        const layout = character ? "character-story" : "internal-mechanism";
        expect(first).toContain(`data-editorial-context="${layout}"`);
        expect(first).not.toContain("data-editorial-relationship=");
        expect(first).not.toContain("data-semantic-event=");
        if (character) {
          expect(first).toContain('data-expression="confused"');
          expect(first).toContain('data-pose="thinking"');
          expect(render(100)).toContain('data-expression="determined"');
          expect(render(100)).toContain('data-pose="pointing"');
        }
        expect(render(0)).toEqual(first);
        expect(render(300)).not.toContain("data-editorial-context=");
      });
    }
  }
});
