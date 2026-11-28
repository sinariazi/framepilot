import { describe, it, expect } from "vitest";
import type { RevisionDetailResponse } from "@framepilot/schemas";
import { buildProjectRequest, initialProjectForm } from "./project-form.ts";
import {
  canGenerate,
  canCancel,
  generationActive,
  generationStatus,
  generationFailure,
} from "./generation-state.ts";
const input = buildProjectRequest({
  ...initialProjectForm,
  title: "Test",
  topic: "Topic",
  audience: "People",
});
if (!input.success) throw Error("Invalid fixture");
const at = "2026-11-28T10:00:00.000Z";
const draft: RevisionDetailResponse = {
  revision: {
    schemaVersion: 1,
    id: "r1",
    projectId: "p1",
    revisionNumber: 1,
    status: "draft",
    brief: input.data.brief,
    createdAt: at,
  },
  editVersion: 1,
  provenance: {},
  theme: input.data.theme,
  sourceRevisionId: null,
  generation: null,
  media: null,
  render: null,
  manifestId: null,
  exportId: null,
  preparedScenes: 0,
};
const running: RevisionDetailResponse = {
  ...draft,
  generation: {
    id: "j1",
    status: "running",
    attempt: 1,
    maxAttempts: 3,
    progress: 5,
  },
};
describe("generation state", () => {
  it("allows only an empty draft to generate", () => {
    expect(canGenerate(draft)).toBe(true);
    expect(canGenerate(running)).toBe(false);
    expect(
      canGenerate({
        ...draft,
        revision: { ...draft.revision, status: "approved" },
      }),
    ).toBe(false);
  });
  it("allows retry after failure or cancellation", () => {
    for (const status of ["failed", "cancelled"] as const)
      expect(
        canGenerate({
          ...running,
          generation: { ...running.generation!, status },
        }),
      ).toBe(true);
  });
  it("allows cancellation only before acknowledgement is requested", () => {
    expect(canCancel(running)).toBe(true);
    const requested = {
      ...running,
      generation: { ...running.generation!, cancelRequestedAt: at },
    };
    expect(canCancel(requested)).toBe(false);
    expect(generationActive(requested)).toBe(true);
    expect(generationStatus(requested)).toBe("Cancellation requested");
  });
  it("does not offer retry for completed jobs", () => {
    const completed = {
      ...running,
      generation: {
        ...running.generation!,
        status: "completed" as const,
        progress: 100,
      },
    };
    expect(canGenerate(completed)).toBe(false);
    expect(canCancel(completed)).toBe(false);
    expect(generationActive(completed)).toBe(false);
  });
  it("gives actionable failure guidance", () => {
    expect(
      generationFailure({
        ...running,
        generation: {
          ...running.generation!,
          status: "failed",
          errorCode: "LEASE_EXPIRED",
        },
      }),
    ).toContain("lease");
  });
  it("validates the selected theme and English variant", () => {
    const result = buildProjectRequest({
      ...initialProjectForm,
      title: "Test",
      topic: "Topic",
      audience: "People",
      themeId: "midnight",
      language: "en-US",
    });
    expect(result.success && result.data.brief.themeId).toBe("midnight");
    expect(result.success && result.data.theme.id).toBe("midnight");
    expect(result.success && result.data.brief.language).toBe("en-US");
    expect(
      buildProjectRequest({
        ...initialProjectForm,
        title: "Test",
        topic: "Topic",
        audience: "People",
        themeId: "unknown",
      }).success,
    ).toBe(false);
  });
});
