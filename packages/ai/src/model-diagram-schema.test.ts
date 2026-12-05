import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ObjectDiagramPropsWireSchema,
  ObjectDiagramPropsSchema,
} from "@framepilot/schemas";
import { ModelObjectDiagramPropsSchema } from "./model-diagram-schema.ts";

const fixture = {
  objectVersion: 1,
  title: "Architecture",
  layout: "horizontal",
  animation: "flow",
  nodes: [{ id: "server", label: "Server", kind: "server" }],
  edges: [],
  groups: [],
};

describe("semantic diagram provider grammar", () => {
  it("uses explicit bounded strings without regex intersections", () => {
    const schema = z.toJSONSchema(ModelObjectDiagramPropsSchema);
    const label = { type: "string", minLength: 1, maxLength: 40 };
    expect(schema).toMatchObject({
      properties: {
        title: { type: "string", minLength: 1, maxLength: 80 },
        nodes: { items: { properties: { label } } },
        groups: { items: { properties: { label } } },
      },
    });
    expect(JSON.stringify(schema)).not.toContain('"allOf"');
    expect(ModelObjectDiagramPropsSchema.safeParse(fixture).success).toBe(
      true,
    );
    expect(ObjectDiagramPropsSchema.safeParse(fixture).success).toBe(true);
  });

  it("keeps the original wire and domain validation strict", () => {
    const blank = { ...fixture, title: " " };
    expect(ModelObjectDiagramPropsSchema.safeParse(blank).success).toBe(
      true,
    );
    expect(ObjectDiagramPropsWireSchema.safeParse(blank).success).toBe(
      false,
    );
    expect(ObjectDiagramPropsSchema.safeParse(blank).success).toBe(false);
    const invalid = { ...fixture, title: {} };
    expect(ModelObjectDiagramPropsSchema.safeParse(invalid).success).toBe(
      false,
    );
  });

  it("preserves strict object keys and kind restrictions", () => {
    const invalid = {
      ...fixture,
      nodes: [
        { id: "server", label: "Server", kind: "server", svg: "<svg/>" },
      ],
    };
    expect(ModelObjectDiagramPropsSchema.safeParse(invalid).success).toBe(
      false,
    );
    expect(
      ModelObjectDiagramPropsSchema.safeParse({
        ...fixture,
        nodes: [{ id: "server", label: "Server", kind: "untrusted" }],
      }).success,
    ).toBe(false);
  });
});
