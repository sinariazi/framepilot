import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compileIllustratedChoreographyV1,
  ThemeSchema,
  type IllustratedChoreographyV1,
} from "@framepilot/schemas";
import { compileIllustratedMotionV1 } from "./illustrated-motion-v1.ts";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import themeInput from "../../../examples/theme.json";

function fixture(): IllustratedChoreographyV1 {
  return {
    version: 1,
    revisionId: "revision",
    sceneId: "scene",
    audioAssetId: "audio",
    audioSha256: "a".repeat(64),
    audioDurationMs: 3000,
    fps: 30,
    durationInFrames: 100,
    captions: [
      { id: "a", startMs: 1, endMs: 1001, text: "Wait." },
      { id: "b", startMs: 1001, endMs: 2000, text: "Process." },
      { id: "c", startMs: 2000, endMs: 3000, text: "Done." },
    ],
    composition: {
      version: 1,
      packVersion: 1,
      title: "Time and processing",
      layout: "cause-effect",
      objects: [
        { id: "clock", kind: "clock", label: "Time" },
        { id: "server", kind: "server", label: "Server" },
      ],
      relationships: [{ from: "clock", to: "server" }],
    },
    cues: [
      {
        id: "run",
        objectId: "clock",
        startCaptionId: "a",
        endCaptionId: "a",
        type: "appearance",
        appearance: { kind: "clock", state: "running" },
      },
      {
        id: "process",
        objectId: "server",
        startCaptionId: "b",
        endCaptionId: "b",
        type: "appearance",
        appearance: { kind: "server", state: "processing" },
      },
      {
        id: "pulse",
        objectId: "server",
        startCaptionId: "b",
        endCaptionId: "b",
        type: "pulse",
      },
      {
        id: "stop",
        objectId: "clock",
        startCaptionId: "c",
        endCaptionId: "c",
        type: "appearance",
        appearance: { kind: "clock", state: "idle" },
      },
    ],
  };
}

describe("illustrated caption-bound motion", () => {
  it("uses half-open measured frame windows", () => {
    const { events } = compileIllustratedChoreographyV1(fixture());
    expect(events.map((e) => [e.startFrame, e.endFrame])).toEqual([
      [1, 31],
      [31, 60],
      [31, 60],
      [60, 90],
    ]);
  });

  it("keeps persistent appearance and supports concurrent motion", () => {
    const { at } = compileIllustratedMotionV1(fixture());
    expect(at(0)[0]!.appearance).toBeUndefined();
    expect(at(1)[0]!.appearance).toEqual({ kind: "clock", state: "running" });
    expect(at(45)[1]!.appearance).toEqual({
      kind: "server",
      state: "processing",
    });
    expect(at(45)[1]!.scale).toBeGreaterThan(at(30)[1]!.scale);
    expect(at(60)[1]!.scale).toBe(at(30)[1]!.scale);
    expect(at(99)[1]!.appearance).toEqual(at(45)[1]!.appearance);
    expect(at(59)[0]!.clockAngle!).toBeLessThan(at(60)[0]!.clockAngle!);
    expect(at(60)[0]!.clockAngle).toBe(at(99)[0]!.clockAngle);
    expect(at(31)).toEqual(at(31));
    expect(() => at(100)).toThrow();
  });

  it("keeps concurrent rotation, shake and scaling within the motion envelope", () => {
    const input = fixture();
    const anchor = {
      objectId: "server",
      startCaptionId: "b",
      endCaptionId: "b",
    };
    input.cues.push(
      { ...anchor, id: "rotate", type: "rotate" },
      { ...anchor, id: "shake", type: "shake" },
      { ...anchor, id: "focus", type: "highlight" },
    );
    const { at, source } = compileIllustratedMotionV1(input);
    expect(at(45)[1]!.rotation).toBeGreaterThan(0);
    expect(at(45)[1]!.emphasis).toBe(1);
    expect(at(60)[1]!.emphasis).toBe(0);
    for (let frame = 0; frame < 100; frame++) {
      const state = at(frame)[1]!;
      const angle = (state.rotation * Math.PI) / 180;
      const x = state.scale * (112 * Math.cos(angle) + 100 * Math.sin(angle));
      const y = state.scale * (100 * Math.cos(angle) + 112 * Math.sin(angle));
      expect(x + Math.abs(state.shake)).toBeLessThanOrEqual(112);
      expect(y).toBeLessThanOrEqual(100);
    }
    const before = at(45);
    source.composition.objects[1]!.label = "Changed";
    source.cues.length = 0;
    expect(at(45)).toEqual(before);
  });

  it("rejects incompatible appearance", () => {
    const input = fixture();
    input.cues[0] = {
      ...input.cues[0]!,
      type: "appearance",
      appearance: { kind: "browser", state: "error" },
    };
    expect(() => compileIllustratedChoreographyV1(input)).toThrow();
  });

  it("rejects overlapping property channels", () => {
    const input = fixture();
    input.cues.push({ ...input.cues[2]!, id: "scale", type: "scale" });
    expect(() => compileIllustratedChoreographyV1(input)).toThrow();
  });

  it("rejects missing captions, objects and duplicate identities", () => {
    for (const patch of [
      { startCaptionId: "missing" },
      { objectId: "missing" },
      { id: "process" },
      { endCaptionId: "missing" },
    ]) {
      const input = fixture();
      input.cues[0] = { ...input.cues[0]!, ...patch };
      expect(() => compileIllustratedChoreographyV1(input)).toThrow();
    }
  });

  it("rejects overlapping captions and truncated audio", () => {
    const input = fixture();
    input.captions[1]!.startMs = 900;
    expect(() => compileIllustratedChoreographyV1(input)).toThrow();
    expect(() =>
      compileIllustratedChoreographyV1({ ...fixture(), durationInFrames: 80 }),
    ).toThrow();
  });

  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it("renders deterministic animated SVG at " + format.width, () => {
      const choreography = fixture();
      const props = {
        input: choreography.composition,
        format,
        theme: ThemeSchema.parse(themeInput),
        choreography,
      };
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, { ...props, frame }),
        );
      expect(render(45)).toContain('data-state="processing"');
      expect(render(0)).not.toContain('data-state="processing"');
      expect(render(45)).not.toBe(render(46));
      expect(render(45)).toBe(render(45));
      expect(() =>
        renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, {
            ...props,
            input: { ...props.input, title: "Different" },
            frame: 45,
          }),
        ),
      ).toThrow("Illustrated choreography source does not match scene.");
    });
  }
});

describe("cartoon caption-driven appearance", () => {
  it("renders the same protagonist before and at the measured expression boundary", () => {
    const source = fixture();
    source.composition = {
      version: 1,
      packVersion: 1,
      title: "Delay",
      layout: "character-story",
      cartoonStage: "desk-pause",
      objects: [
        {
          id: "protagonist",
          kind: "person",
          label: "Person",
          appearance: {
            kind: "person",
            expression: "neutral",
            pose: "neutral",
          },
        },
        { id: "clock", kind: "clock", label: "Time" },
      ],
      relationships: [{ from: "protagonist", to: "clock" }],
    };
    source.cues = [
      {
        id: "worry",
        objectId: "protagonist",
        startCaptionId: "b",
        endCaptionId: "b",
        type: "appearance",
        appearance: { kind: "person", expression: "sad", pose: "concerned" },
      },
    ];
    const theme = ThemeSchema.parse({
      ...themeInput,
      visualStyle: "psychology-cartoon-v1",
    });
    const at = (frame: number) =>
      renderToStaticMarkup(
        createElement(IllustratedCompositionVisualV1, {
          input: source.composition,
          theme,
          format: { width: 1920, height: 1080, fps: 30 },
          choreography: source,
          frame,
        }),
      );
    expect(at(30)).toContain('data-expression="neutral"');
    expect(at(31)).toContain('data-expression="sad"');
    expect(at(31)).toContain('data-cartoon-object="protagonist"');
    expect(at(99)).toContain('data-expression="sad"');
  });
});

describe("full-frame cartoon world adapter", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    for (const [stage, world] of [
      ["portrait", "character-studio"],
      ["desk-pause", "sunset-study-v1"],
      ["desk-phone", "rainy-cafe-v1"],
      ["desk-work", "reading-room-v1"],
    ] as const) {
      it(
        format.width +
          " " +
          stage +
          " preserves the rig and measured expression",
        () => {
          const source = fixture();
          source.composition = {
            version: 1,
            packVersion: 1,
            title: "A moment",
            layout: "character-story",
            cartoonStage: stage,
            cartoonWorld: world,
            objects: [
              {
                id: "protagonist",
                kind: "person",
                label: "Person",
                appearance: {
                  kind: "person",
                  expression: "neutral",
                  pose: "neutral",
                },
              },
              { id: "time", kind: "clock", label: "Time" },
            ],
            relationships: [{ from: "protagonist", to: "time" }],
          };
          source.cues = [
            {
              id: "emotion",
              objectId: "protagonist",
              startCaptionId: "b",
              endCaptionId: "b",
              type: "appearance",
              appearance: {
                kind: "person",
                expression: "sad",
                pose: "concerned",
              },
            },
          ];
          const theme = ThemeSchema.parse({
            ...themeInput,
            visualStyle: "psychology-cartoon-v1",
          });
          const at = (frame: number) =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input: source.composition,
                theme,
                format,
                choreography: source,
                frame,
              }),
            );
          const first = at(0),
            last = at(99);
          expect(first).toContain('data-psychology-cartoon="2"');
          expect(first).toContain('data-character-rig="person-v1-study"');
          expect(first).toContain('data-cartoon-world="' + world + '"');
          expect(first).toContain('data-expression="neutral"');
          expect(at(31)).toContain('data-expression="sad"');
          expect(last).toContain('data-context-insert="symbolic"');
          expect(last).not.toBe(first);
          expect(last).toBe(at(99));
          if (stage === "portrait") {
            expect(last).toContain('data-story-framing="portrait"');
            expect(last).not.toContain("data-study-task=");
            expect(last).not.toContain("data-phone=");
          } else {
            expect(last).toContain('data-study-task="laptop"');
            expect(last).toContain('data-story-framing="desk"');
          }
          if (stage === "desk-phone") {
            expect(first).toContain('data-phone="on-desk"');
            expect(last).toContain('data-phone="in-hand"');
          }
        },
      );
    }
  }
});
