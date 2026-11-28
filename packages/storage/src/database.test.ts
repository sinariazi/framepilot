import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "./database.ts";
describe("isolated persistence tests", () => {
  it("selects only the dedicated local test database", () => {
    expect(
      new URL(
        testDatabaseUrl("postgresql://user:password@127.0.0.1:5433/framepilot"),
      ).pathname,
    ).toBe("/framepilot_test");
  });
  it("rejects remote hosts, different source databases and query overrides", () => {
    for (const url of [
      "postgresql://u:p@remote.example/framepilot",
      "postgresql://u:p@localhost/other",
      "postgresql://u:p@localhost/framepilot?dbname=other",
    ])
      expect(() => testDatabaseUrl(url)).toThrow();
  });
});
