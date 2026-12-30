import { describe, it, expect } from "vitest";
import type { RevisionDetailResponse } from "@framepilot/schemas";
import {
  canPrepareMedia,
  canCancelMedia,
  mediaActive,
  mediaStatus,
} from "./media-state.ts";
import { newScene } from "./storyboard-editor.ts";
const board = {
  schemaVersion: 1 as const,
  title: "Media",
  format: { width: 1920 as const, height: 1080 as const, fps: 30 as const },
  themeId: "minimal-ink",
  scenes: [newScene("one", "typography", "Narration")],
};
const state = {
  revision: {
    schemaVersion: 1,
    id: "revision",
    projectId: "project",
    revisionNumber: 1,
    status: "approved",
    brief: {
      topic: "Media",
      audience: "Learners",
      tone: "educational",
      language: "en",
      themeId: "minimal-ink",
      targetDurationSec: 10,
      format: board.format,
    },
    storyboard: board,
    createdAt: "2026-11-28T00:00:00.000Z",
    approvedAt: "2026-11-28T00:00:00.000Z",
  },
  generation: {
    id: "generation",
    status: "completed",
    attempt: 1,
    maxAttempts: 3,
    progress: 100,
  },
  sourceRevisionId: null,
  media: null,
  manifestId: null,
} as Pick<
  RevisionDetailResponse,
  "revision" | "generation" | "sourceRevisionId" | "media" | "manifestId"
>;
const stage = (status: NonNullable<typeof state.media>["status"]) => ({
  id: "media",
  status,
  attempt: 1,
  maxAttempts: 3,
  progress: 5,
});
describe("media preparation policy", () => {
  it("shows a resource wait instead of a generic queued state", () => {
    expect(
      mediaStatus({
        ...state,
        media: { ...stage("queued"), errorCode: "QWEN_SWAP" },
      }),
    ).toBe("Waiting for Qwen host resources");
    expect(
      canCancelMedia({
        ...state,
        media: { ...stage("queued"), errorCode: "QWEN_SWAP" },
      }),
    ).toBe(true);
  });
  it("allows approved generated or forked narrated revisions", () => {
    expect(canPrepareMedia(state)).toBe(true);
    expect(
      canPrepareMedia({
        ...state,
        generation: null,
        sourceRevisionId: "source",
      }),
    ).toBe(true);
  });
  it("permits explicitly imported content only after normal approval", () => {
    const imported = {
      ...state,
      generation: null,
      authoredStoryboard: true as const,
    };
    expect(canPrepareMedia(imported)).toBe(true);
    expect(
      canPrepareMedia({
        ...imported,
        revision: { ...state.revision, status: "draft" },
      }),
    ).toBe(false);
  });
  it("blocks draft, ungenerated and blank narrated boards", () => {
    expect(
      canPrepareMedia({
        ...state,
        revision: { ...state.revision, status: "draft" },
      }),
    ).toBe(false);
    expect(canPrepareMedia({ ...state, generation: null })).toBe(false);
    expect(
      canPrepareMedia({
        ...state,
        revision: {
          ...state.revision,
          storyboard: { ...board, scenes: [newScene("one")] },
        },
      }),
    ).toBe(false);
  });
  it("allows retry only after failed or cancelled", () => {
    for (const status of ["failed", "cancelled"] as const)
      expect(canPrepareMedia({ ...state, media: stage(status) })).toBe(true);
    for (const status of ["queued", "running", "completed"] as const)
      expect(canPrepareMedia({ ...state, media: stage(status) })).toBe(false);
    expect(canPrepareMedia({ ...state, manifestId: "frozen" })).toBe(false);
  });
  it("keeps cancellation pending in the active state", () => {
    const running = { ...state, media: stage("running") };
    expect(mediaActive(running)).toBe(true);
    expect(canCancelMedia(running)).toBe(true);
    const requested = {
      ...running,
      media: { ...running.media, cancelRequestedAt: "2026-11-28T00:00:00Z" },
    };
    expect(canCancelMedia(requested)).toBe(false);
    expect(mediaStatus(requested)).toBe("Cancellation requested");
  });
  it("requires manifest before showing media ready", () => {
    expect(mediaStatus({ ...state, media: stage("completed") })).toContain(
      "unavailable",
    );
    expect(
      mediaStatus({
        ...state,
        media: stage("completed"),
        manifestId: "frozen",
      }),
    ).toBe("Media prepared");
  });
});
