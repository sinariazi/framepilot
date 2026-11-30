import { describe, it, expect } from "vitest";
import type { RevisionDetailResponse } from "@framepilot/schemas";
import {
  initialWorkspaceStage,
  stageSummary,
  workspaceStages,
} from "./workspace-stage";

// Only fields consumed by the navigation selectors are needed in this fixture.
const state = (patch: Partial<RevisionDetailResponse> = {}, approved = false) =>
  ({
    revision: { status: approved ? "approved" : "draft" },
    ...patch,
  }) as RevisionDetailResponse;
describe("workspace navigation summaries", () => {
  it("keeps all four stages available, including history without a selected revision", () => {
    expect(workspaceStages).toEqual(["script", "media", "preview", "export"]);
    expect(stageSummary("export", null)).toBe("Project history");
  });
  it("starts draft revisions in script", () => {
    expect(initialWorkspaceStage(state())).toBe("script");
    expect(stageSummary("media", state())).toBe("Approve script first");
  });
  it("starts approved unprepared revisions in media", () => {
    expect(initialWorkspaceStage(state({}, true))).toBe("media");
    expect(stageSummary("media", state({}, true))).toBe("Ready to prepare");
  });
  it("requires a completed media job and manifest for preview", () => {
    const media = { status: "completed" } as RevisionDetailResponse["media"];
    expect(initialWorkspaceStage(state({ media }, true))).toBe("media");
    expect(
      initialWorkspaceStage(state({ media, manifestId: "snapshot" }, true)),
    ).toBe("preview");
    expect(stageSummary("preview", state({ media }, true))).toBe(
      "Prepare media first",
    );
  });
  it("reports active render progress and resumes at export", () => {
    const render = {
      status: "running",
      progress: 35,
    } as RevisionDetailResponse["render"];
    const current = state({ render }, true);
    expect(initialWorkspaceStage(current)).toBe("export");
    expect(stageSummary("export", current)).toBe("running · 35%");
  });
});
