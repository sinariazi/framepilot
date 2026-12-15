import { describe, expect, it } from "vitest";
import {
  ILLUSTRATED_ASSET_KINDS_V1,
  IllustratedCompositionV1Schema,
  type IllustratedCompositionV1,
} from "./illustrated-composition.ts";
import { SceneSchema } from "./scenes.ts";

const comparison: IllustratedCompositionV1 = {
  version: 1,
  packVersion: 1,
  title: "Client and server",
  layout: "comparison",
  objects: [
    { id: "client", kind: "browser", label: "Client" },
    { id: "server", kind: "server", label: "Server" },
  ],
  relationships: [],
};

const cause: IllustratedCompositionV1 = {
  ...comparison,
  layout: "cause-effect",
  objects: [
    ...comparison.objects,
    { id: "time", kind: "clock", label: "Response time" },
  ],
  relationships: [
    { from: "client", to: "server" },
    { from: "server", to: "time" },
  ],
};

const story: IllustratedCompositionV1 = {
  ...comparison,
  title: "Attention and time",
  layout: "character-story",
  objects: [
    { id: "person", kind: "person", label: "Person" },
    { id: "mind", kind: "brain", label: "Attention" },
    { id: "time", kind: "clock", label: "Time" },
  ],
  relationships: [
    { from: "person", to: "mind" },
    { from: "person", to: "time" },
  ],
};

describe("detached illustrated composition v1", () => {
  it.each([comparison, cause, story])(
    "preserves ordered identities for $layout",
    (value) => {
      const before = structuredClone(value);
      expect(IllustratedCompositionV1Schema.parse(value)).toEqual(before);
      expect(value).toEqual(before);
    },
  );

  it.each(ILLUSTRATED_ASSET_KINDS_V1)("accepts registered asset %s", (kind) => {
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...comparison,
        objects: [{ ...comparison.objects[0], kind }, comparison.objects[1]],
      }).success,
    ).toBe(true);
  });

  const invalid: [string, unknown][] = [
    ["unknown version", { ...comparison, version: 2 }],
    ["unknown pack", { ...comparison, packVersion: 2 }],
    ["unknown layout", { ...comparison, layout: "custom" }],
    ["unknown field", { ...comparison, svg: "<svg/>" }],
    ["blank title", { ...comparison, title: " " }],
    ["wrong comparison count", { ...comparison, objects: cause.objects }],
    ["comparison link", { ...comparison, relationships: cause.relationships }],
    ["missing chain link", { ...cause, relationships: [] }],
    [
      "reversed chain",
      { ...cause, relationships: [...cause.relationships].reverse() },
    ],
    ["wrong story lead", { ...story, objects: cause.objects }],
    [
      "duplicate object IDs",
      {
        ...comparison,
        objects: [comparison.objects[0], comparison.objects[0]],
      },
    ],
    [
      "unknown asset",
      {
        ...comparison,
        objects: [
          { ...comparison.objects[0], kind: "custom-svg" },
          comparison.objects[1],
        ],
      },
    ],
    [
      "arbitrary position",
      {
        ...comparison,
        objects: [{ ...comparison.objects[0], x: 10 }, comparison.objects[1]],
      },
    ],
    [
      "dangling edge",
      {
        ...cause,
        relationships: [
          { from: "client", to: "missing" },
          cause.relationships[1],
        ],
      },
    ],
    [
      "duplicate link",
      {
        ...cause,
        relationships: [cause.relationships[0], cause.relationships[0]],
      },
    ],
    [
      "second person",
      {
        ...story,
        objects: [
          story.objects[0],
          { ...story.objects[1], kind: "person" },
          story.objects[2],
        ],
      },
    ],
    [
      "excessive inventory",
      {
        ...cause,
        objects: Array.from({ length: 5 }, (_, i) => ({
          id: "object-" + i,
          label: "Object",
          kind: "clock",
        })),
      },
    ],
  ];

  it.each(invalid)("rejects %s", (_, value) => {
    expect(IllustratedCompositionV1Schema.safeParse(value).success).toBe(false);
  });

  it("accepts a persisted scene using the exact reusable composition contract", () => {
    const scene = {
      id: "scene",
      type: "illustrated-composition",
      estimatedDurationSec: 10,
      narration: "A comparison.",
      props: comparison,
    };
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(
      SceneSchema.safeParse({
        ...scene,
        props: {
          ...comparison,
          objects: [
            comparison.objects[0],
            {
              ...comparison.objects[1],
              kind: "person",
              appearance: { kind: "server", state: "error" },
            },
          ],
        },
      }).success,
    ).toBe(false);
  });
});

describe("explicit cartoon staging", () => {
  const cartoon = {
    ...story,
    cartoonStage: "desk-phone",
    objects: [
      {
        ...story.objects[0],
        id: "protagonist",
        appearance: {
          kind: "person",
          expression: "confused",
          pose: "thinking",
        },
      },
      ...story.objects.slice(1),
    ],
    relationships: story.objects
      .slice(1)
      .map((object) => ({ from: "protagonist", to: object.id })),
  };
  it("accepts explicit rooms while preserving old snapshots", () => {
    const world = { ...cartoon, cartoonWorld: "rainy-cafe-v1" };
    expect(IllustratedCompositionV1Schema.parse(world)).toEqual(world);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...world,
        cartoonStage: "portrait",
      }).success,
    ).toBe(false);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...world,
        cartoonWorld: "character-studio",
      }).success,
    ).toBe(false);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...world,
        cartoonStage: undefined,
      }).success,
    ).toBe(false);
    expect(IllustratedCompositionV1Schema.parse(cartoon)).not.toHaveProperty(
      "cartoonWorld",
    );
  });
  it("accepts the same original character and supported stage", () => {
    expect(IllustratedCompositionV1Schema.parse(cartoon)).toEqual(cartoon);
  });
  it.each([
    { ...cartoon, cartoonStage: "invented" },
    { ...cartoon, layout: "cause-effect" },
    { ...cartoon, objects: story.objects, relationships: story.relationships },
    {
      ...cartoon,
      objects: [
        { ...cartoon.objects[0], appearance: undefined },
        ...cartoon.objects.slice(1),
      ],
    },
    {
      ...cartoon,
      objects: [
        cartoon.objects[0],
        { ...cartoon.objects[1], kind: "server" },
        cartoon.objects[2],
      ],
    },
  ])("rejects unsupported stage or actor roster", (input) => {
    expect(IllustratedCompositionV1Schema.safeParse(input).success).toBe(false);
  });
});
