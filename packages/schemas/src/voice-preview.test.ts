import { describe, expect, it } from "vitest";
import { JobInputSchema } from "./projects.ts";
import { SubmitJobRequestSchema } from "./api.ts";

describe("voice preview job", () => {
  const job = {
    schemaVersion: 1,
    projectId: "project-1",
    revisionId: "revision-1",
    kind: "voice-preview",
    narrationSettings: { voiceId: "af_heart", speed: 1.15 },
  };
  it("accepts only validated settings and no arbitrary sample text", () => {
    expect(JobInputSchema.parse(job)).toEqual(job);
    expect(JobInputSchema.safeParse({ ...job, text: "custom" }).success).toBe(
      false,
    );
    expect(
      JobInputSchema.safeParse({
        ...job,
        narrationSettings: { voiceId: "unknown", speed: 1 },
      }).success,
    ).toBe(false);
    expect(
      SubmitJobRequestSchema.safeParse({ kind: "voice-preview" }).success,
    ).toBe(false);
  });
});
