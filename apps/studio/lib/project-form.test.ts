import { describe, expect, it } from "vitest";
import { buildProjectRequest, initialProjectForm } from "./project-form.ts";
import { apiRequest, mergeProjects, StudioApiError } from "./studio-client.ts";
import { ProjectListResponseSchema, type Project } from "@framepilot/schemas";
const input = {
  ...initialProjectForm,
  title: "  First video ",
  topic: " Local AI ",
  audience: " Beginners ",
};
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
