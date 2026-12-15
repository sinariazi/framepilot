import { describe, expect, it } from "vitest";
import {
  buildProjectRequest,
  initialProjectForm,
  defaultTheme,
} from "./project-form.ts";
import { apiRequest, mergeProjects, StudioApiError } from "./studio-client.ts";
import {
  CreateProjectRequestSchema,
  recommendedVisualSources,
  productionVisualBrief,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  standardTechnicalArtworkRequired,
  ProjectListResponseSchema,
  type Project,
} from "@framepilot/schemas";
const input = {
  ...initialProjectForm,
  title: "  First video ",
  topic: " Local AI ",
  audience: " Beginners ",
};
describe("saved native theme form", () => {
  it("uses the supplied exact theme and rejects a different brief identity", () => {
    const theme = {
      ...defaultTheme,
      id: "saved-production",
      name: "Saved production",
    };
    const result = buildProjectRequest({ ...input, themeId: theme.id }, theme);
    expect(result.success && result.data.theme).toEqual(theme);
    expect(
      buildProjectRequest({ ...input, themeId: "other" }, theme).success,
    ).toBe(false);
  });
});

describe("studio project form", () => {
  it("builds the valid immutable brief with explicit defaults", () => {
    const result = buildProjectRequest(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.title).toBe("First video");
      expect(result.data.brief).toMatchObject({
        topic: "Local AI",
        audience: "Beginners",
        language: "en",
        targetDurationSec: 30,
        format: { width: 1920, height: 1080, fps: 30 },
        themeId: result.data.theme.id,
      });
    }
  });
  it("uses portrait format without changing frame rate", () => {
    const result = buildProjectRequest({ ...input, orientation: "portrait" });
    expect(result.success && result.data.brief.format).toEqual({
      width: 1080,
      height: 1920,
      fps: 30,
    });
  });
  it("rejects missing or whitespace-only fields", () => {
    for (const field of ["title", "topic", "audience"] as const)
      expect(buildProjectRequest({ ...input, [field]: "   " }).success).toBe(
        false,
      );
  });
  it("rejects invalid durations", () => {
    for (const duration of ["", "4", "121", "899", "1201", "30.5", "abc"])
      expect(buildProjectRequest({ ...input, duration }).success).toBe(false);
  });
  it.each(["900", "1050", "1200"])(
    "accepts bounded documentary duration %s",
    (duration) => {
      const result = buildProjectRequest({ ...input, duration });
      expect(result.success && result.data.brief.targetDurationSec).toBe(
        Number(duration),
      );
    },
  );
  it("persists only an explicit bounded technical documentary opt-in", () => {
    const ordinary = buildProjectRequest({ ...input, duration: "900" });
    const technical = buildProjectRequest({
      ...input,
      duration: "900",
      technicalDocumentary: true,
    });
    expect(
      ordinary.success && ordinary.data.brief.documentaryVisualPolicy,
    ).toBeUndefined();
    expect(
      technical.success && technical.data.brief.documentaryVisualPolicy,
    ).toBe(TECHNICAL_DOCUMENTARY_VISUAL_POLICY);
    expect(
      technical.success &&
        standardTechnicalArtworkRequired(technical.data.brief),
    ).toBe(true);
    expect(
      buildProjectRequest({
        ...input,
        duration: "90",
        technicalDocumentary: true,
      }).success,
    ).toBe(false);
    expect(
      buildProjectRequest({
        ...input,
        duration: "900",
        technicalDocumentary: true,
        visualSources: ["technical-artwork"],
      }).success,
    ).toBe(false);
  });
  it("omits blank instructions", () => {
    const result = buildProjectRequest({ ...input, instructions: "  " });
    expect(result.success && result.data.brief.instructions).toBeUndefined();
  });
});
describe("studio API client", () => {
  it("validates successful API responses", async () => {
    const fetcher: typeof fetch = async () =>
      Response.json({ projects: [], nextCursor: null });
    await expect(
      apiRequest("projects", ProjectListResponseSchema, {}, fetcher),
    ).resolves.toEqual({ projects: [], nextCursor: null });
  });
  it("preserves sanitized API errors", async () => {
    const fetcher: typeof fetch = async () =>
      Response.json(
        { error: { code: "NOT_FOUND", message: "Resource not found." } },
        { status: 404 },
      );
    await expect(
      apiRequest("projects/unknown", ProjectListResponseSchema, {}, fetcher),
    ).rejects.toBeInstanceOf(StudioApiError);
  });
  it("rejects malformed success responses", async () => {
    const fetcher: typeof fetch = async () => Response.json({ projects: [{}] });
    await expect(
      apiRequest("projects", ProjectListResponseSchema, {}, fetcher),
    ).rejects.toThrow();
  });
  it("deduplicates cursor pages and sorts only loaded projects by updated time", () => {
    const a: Project = {
      schemaVersion: 1,
      id: "a",
      title: "A",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const b: Project = { ...a, id: "b", updatedAt: "2026-02-01T00:00:00.000Z" };
    expect(
      mergeProjects([a], [b, { ...a, title: "Updated" }]).map((p) => p.title),
    ).toEqual(["A", "Updated"]);
  });
});

describe("shared visual source selection", () => {
  it("persists the topic-aware recommended sources for both creation workflows", () => {
    const result = buildProjectRequest(input);
    expect(result.success && result.data.brief.visualSources).toEqual(
      recommendedVisualSources(input.topic),
    );
    if (!result.success) throw Error("Invalid fixture");
    expect(productionVisualBrief(result.data.brief)).toEqual(result.data.brief);
  });
  it("requires catalog artwork for recognized technical topics but not psychology", () => {
    for (const [topic, expected] of [
      [
        "How a circuit breaker prevents cascading failures",
        ["technical-artwork"],
      ],
      [
        "Why procrastination increases anxiety",
        ["illustrated-storytelling", "characters", "diagrams", "typography"],
      ],
    ] as const) {
      const result = buildProjectRequest({ ...input, topic });
      expect(result.success && result.data.brief.visualSources).toEqual(
        expected,
      );
    }
    const conflicting = buildProjectRequest({
      ...input,
      topic: "Kubernetes",
      visualSources: ["whiteboard"],
    });
    expect(conflicting.success && conflicting.data.brief.visualSources).toEqual(
      ["technical-artwork"],
    );
  });
  it("preserves explicit choices in both manual and automatic production requests", () => {
    const result = buildProjectRequest({
      ...input,
      visualSources: ["technical-artwork", "diagrams", "typography"],
    });
    expect(result.success).toBe(true);
    if (!result.success) throw new Error("Invalid explicit selection");
    for (const request of [
      result.data,
      { ...result.data, automaticPrivateExport: true },
    ]) {
      const parsed = CreateProjectRequestSchema.parse(request);
      expect(parsed.brief.visualSources).toEqual([
        "technical-artwork",
        "diagrams",
        "typography",
      ]);
    }
  });
  it("rejects empty or duplicate custom selections and does not silently drop them for documentaries", () => {
    expect(buildProjectRequest({ ...input, visualSources: [] }).success).toBe(
      false,
    );
    expect(
      buildProjectRequest({ ...input, visualSources: ["charts", "charts"] })
        .success,
    ).toBe(false);
    expect(
      buildProjectRequest({
        ...input,
        duration: "900",
        visualSources: ["characters"],
      }).success,
    ).toBe(false);
  });
  it("rejects experimental sources rather than claiming unsupported generation", () => {
    const result = buildProjectRequest(input);
    if (!result.success) throw new Error("Invalid fixture");
    for (const source of [
      "ai-generated",
      "advanced-illustrations",
      "file:///tmp/icon.svg",
    ])
      expect(
        CreateProjectRequestSchema.safeParse({
          ...result.data,
          brief: { ...result.data.brief, visualSources: [source] },
        }).success,
      ).toBe(false);
  });
});

it("saves the existing illustrated storytelling pack as an explicit source in both workflows", () => {
  const result = buildProjectRequest({
    ...input,
    visualSources: ["illustrated-storytelling", "characters"],
  });
  if (!result.success) throw new Error("Invalid illustrated selection");
  for (const request of [
    result.data,
    { ...result.data, automaticPrivateExport: true },
  ]) {
    expect(
      CreateProjectRequestSchema.parse(request).brief.visualSources,
    ).toEqual(["illustrated-storytelling", "characters"]);
  }
});
