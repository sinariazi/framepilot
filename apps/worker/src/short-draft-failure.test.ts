import { DraftGenerationError } from "@framepilot/ai";
import { describe, expect, it } from "vitest";
import { classifyShortDraftFailure } from "./short-draft-failure.ts";
import { PermanentJobError } from "./worker.ts";

describe("short draft queue failure boundary", () => {
  it.each(["SCHEMA_INVALID", "INVALID_JSON"])(
    "stops after the generator exhausts its %s repair budget",
    (code) => {
      const error = new DraftGenerationError("storyboard", 2, code, "Rejected");
      expect(() => classifyShortDraftFailure(error)).toThrow(PermanentJobError);
    },
  );

  it.each(["TIMEOUT", "HTTP_ERROR", "ABORTED", "INVALID_REQUEST"])(
    "preserves the original %s error for the normal queue policy",
    (code) => {
      const error = new DraftGenerationError("storyboard", 1, code, "Failed");
      expect(() => classifyShortDraftFailure(error)).toThrow(error);
    },
  );

  it("does not convert an unrelated error into a permanent failure", () => {
    const error = new Error("Unrelated failure");
    expect(() => classifyShortDraftFailure(error)).toThrow(error);
  });
});
