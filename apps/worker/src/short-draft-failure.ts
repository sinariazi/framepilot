import { DraftGenerationError } from "@framepilot/ai";
import { PermanentJobError } from "./worker.ts";

// The short draft generator has already spent its own repair budget. A full
// queue retry would discard the script and repeat the entire inference cycle.
export function classifyShortDraftFailure(error: unknown): never {
  if (
    error instanceof DraftGenerationError &&
    ["SCHEMA_INVALID", "INVALID_JSON"].includes(error.code)
  ) {
    throw new PermanentJobError(
      "Short draft exhausted structured-output repair; explicit retry required.",
      { cause: error },
    );
  }
  throw error;
}
