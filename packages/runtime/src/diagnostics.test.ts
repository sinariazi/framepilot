import { describe, expect, it } from "vitest";
import { safeCheck } from "./diagnostics.ts";

describe("diagnostic isolation", () => {
  it("reports successful checks", async () => {
    expect(
      await safeCheck("test", "Test", "Unavailable", async () => "Ready"),
    ).toEqual({ id: "test", label: "Test", status: "ok", detail: "Ready" });
  });

  it("isolates failures and never returns raw exception secrets", async () => {
    const result = await safeCheck(
      "test",
      "Test",
      "Check configuration.",
      async () => {
        throw new Error("postgresql://user:secret@localhost/db");
      },
    );
    expect(result).toEqual({
      id: "test",
      label: "Test",
      status: "unavailable",
      detail: "Check configuration.",
    });
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});
