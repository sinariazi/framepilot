import { describe, expect, it } from "vitest";
import type {
  RevisionDetailResponse,
  ExportDetailResponse,
} from "@framepilot/schemas";
import {
  canRender,
  canCancelRender,
  renderActive,
  matchesExport,
} from "./render-state.ts";

const stage = (
  status: NonNullable<RevisionDetailResponse["render"]>["status"],
) => ({
  id: "render",
  status,
  attempt: 1,
  maxAttempts: 3,
  progress: 10,
});
const state = {
  revision: {
    id: "revision",
    projectId: "project",
    status: "approved",
    storyboard: {},
  },
  media: stage("completed"),
  manifestId: "manifest",
  render: null,
  exportId: null,
} as Pick<
  RevisionDetailResponse,
  "revision" | "media" | "manifestId" | "render" | "exportId"
>;

describe("render policy", () => {
  it("requires approved prepared media", () => {
    expect(canRender(state)).toBe(true);
    expect(canRender({ ...state, manifestId: null })).toBe(false);
    expect(canRender({ ...state, media: stage("running") })).toBe(false);
    expect(
      canRender({ ...state, revision: { ...state.revision, status: "draft" } }),
    ).toBe(false);
  });
  it("allows retry only after terminal failure or cancellation", () => {
    for (const status of ["failed", "cancelled"] as const)
      expect(canRender({ ...state, render: stage(status) })).toBe(true);
    for (const status of ["queued", "running", "completed"] as const)
      expect(canRender({ ...state, render: stage(status) })).toBe(false);
    expect(canRender({ ...state, exportId: "export" })).toBe(false);
  });
  it("does not allow repeated cancellation", () => {
    const running = { ...state, render: stage("running") };
    expect(renderActive(running)).toBe(true);
    expect(canCancelRender(running)).toBe(true);
    expect(
      canCancelRender({
        ...running,
        render: {
          ...running.render,
          cancelRequestedAt: "2026-11-29T00:00:00Z",
        },
      }),
    ).toBe(false);
    expect(canCancelRender({ ...state, render: stage("completed") })).toBe(
      false,
    );
  });
  it("requires a verified export bound to the current job and snapshot", () => {
    const completed = {
      ...state,
      render: stage("completed"),
      exportId: "export",
    };
    const result = {
      id: "export",
      jobId: "render",
      manifest: {
        id: "manifest",
        projectId: "project",
        revisionId: "revision",
      },
      manifestSha256: "hash",
      artifacts: { manifestSha256: "hash" },
    } as ExportDetailResponse;
    expect(matchesExport(completed, result)).toBe(true);
    expect(matchesExport(completed, { ...result, artifacts: null })).toBe(
      false,
    );
    expect(matchesExport(completed, { ...result, jobId: "other" })).toBe(false);
    expect(matchesExport({ ...completed, manifestId: "other" }, result)).toBe(
      false,
    );
    expect(
      matchesExport(completed, { ...result, manifestSha256: "other" }),
    ).toBe(false);
  });
});
