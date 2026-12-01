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
  it("requires explicit opt-in for the exact Compose database endpoint", () => {
    const source = "postgresql://u:p@db:5432/framepilot";
    expect(() => testDatabaseUrl(source)).toThrow();
    expect(() =>
      testDatabaseUrl(source, { allowCompose: false }),
    ).toThrow();
    const result = new URL(testDatabaseUrl(source, { allowCompose: true }));
    expect(result.hostname).toBe("db");
    expect(result.port).toBe("5432");
    expect(result.pathname).toBe("/framepilot_test");
    expect(result.username).toBe("u");
    expect(result.password).toBe("p");
  });
  it("keeps native loopback support with or without Compose opt-in", () => {
    for (const host of ["127.0.0.1", "localhost", "[::1]"])
      for (const allowCompose of [false, true])
        expect(
          new URL(
            testDatabaseUrl(`postgresql://u:p@${host}:5433/framepilot`, {
              allowCompose,
            }),
          ).pathname,
        ).toBe("/framepilot_test");
  });
  it("rejects nonmatching endpoints and database overrides even with opt-in", () => {
    for (const url of [
      "postgresql://u:p@db/framepilot",
      "postgresql://u:p@db:5433/framepilot",
      "postgresql://u:p@db.example:5432/framepilot",
      "postgresql://u:p@host.docker.internal:5432/framepilot",
      "postgresql://u:p@db:5432/framepilot_test",
      "postgresql://u:p@db:5432/other",
      "postgresql://u:p@db:5432/framepilot?dbname=other",
      "postgresql://u:p@db:5432/framepilot#other",
      "https://u:p@db:5432/framepilot",
    ])
      expect(() => testDatabaseUrl(url, { allowCompose: true })).toThrow();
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
