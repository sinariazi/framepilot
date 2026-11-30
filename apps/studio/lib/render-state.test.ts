import { describe, expect, it } from "vitest";
import type {
  RevisionDetailResponse,
  ExportDetailResponse,
  VideoManifest,
  RenderHistoryResponse,
} from "@framepilot/schemas";
import {
  canRender,
  canCancelRender,
  renderActive,
  matchesExport,
  canSubmitSnapshot,
  exportStatus,
  historyEntryScope,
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

describe("export workspace", () => {
  const scene = { id: "scene", narration: "Narration" };
  const prepared = {
    ...state,
    revision: { ...state.revision, storyboard: { scenes: [scene] } },
  } as RevisionDetailResponse;
  const manifest = {
    id: "manifest",
    projectId: "project",
    revisionId: "revision",
    scenes: [
      {
        scene,
        audioAssetId: "audio",
        audioDurationMs: 500,
        captions: [{ id: "cue" }],
      },
    ],
  } as VideoManifest;
  it("requires the current verified snapshot to submit", () => {
    expect(canSubmitSnapshot(prepared, manifest, null)).toBe(true);
    expect(canSubmitSnapshot(prepared, null, null)).toBe(false);
    expect(canSubmitSnapshot(prepared, { ...manifest, id: "old" }, null)).toBe(
      false,
    );
    expect(
      canSubmitSnapshot(prepared, { ...manifest, revisionId: "other" }, null),
    ).toBe(false);
  });
  it("blocks submission during media reconciliation and regeneration", () => {
    expect(canSubmitSnapshot(prepared, manifest, "Media is updating")).toBe(
      false,
    );
    expect(
      canSubmitSnapshot(
        { ...prepared, render: stage("running") },
        manifest,
        null,
      ),
    ).toBe(false);
  });
  it("keeps retry possible only on the matching frozen snapshot", () => {
    const failed = { ...prepared, render: stage("failed") };
    expect(canSubmitSnapshot(failed, manifest, null)).toBe(true);
    expect(canSubmitSnapshot(failed, { ...manifest, id: "old" }, null)).toBe(
      false,
    );
  });
  it("describes durable status separately from verified artifact availability", () => {
    expect(exportStatus(state)).toBe("Ready to render");
    expect(exportStatus({ ...state, render: stage("completed") })).toBe(
      "Export reference missing",
    );
    expect(
      exportStatus({
        ...state,
        render: stage("completed"),
        exportId: "export",
      }),
    ).toBe("Render completed");
    expect(
      exportStatus({
        ...state,
        render: { ...stage("running"), cancelRequestedAt: "now" },
      }),
    ).toBe("Cancellation requested");
  });
  it("distinguishes selected submission, earlier retry and other revision", () => {
    const entry = {
      job: { id: "job", revisionId: "revision" },
    } as RenderHistoryResponse["entries"][number];
    expect(historyEntryScope(entry, "revision", "job")).toBe("current");
    expect(historyEntryScope(entry, "revision", "new-job")).toBe("earlier");
    expect(historyEntryScope(entry, "other", "job")).toBe("other");
    expect(historyEntryScope(entry, undefined, undefined)).toBe("other");
  });
});
