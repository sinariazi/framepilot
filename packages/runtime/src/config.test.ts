import { describe, expect, it } from "vitest";
import { parseRuntimeConfig } from "./config.ts";

describe("runtime configuration", () => {
  it("uses local defaults and single-job limits", () => {
    const config = parseRuntimeConfig({}, "/workspace");
    expect(config.ollamaBaseUrl).toBe("http://127.0.0.1:11434");
    expect(config.ollamaModel).toBe("qwen3:4b");
    expect(config.dataDir).toBe("/workspace/data");
    expect(config.renderConcurrency).toBe(1);
    expect(config.inferenceConcurrency).toBe(1);
    expect(config.databaseUrl).toBeUndefined();
  });

  it("accepts a configured PostgreSQL connection", () => {
    const databaseUrl =
      "postgresql://framepilot:example@localhost:5433/framepilot";
    expect(
      parseRuntimeConfig({ DATABASE_URL: databaseUrl }, "/workspace")
        .databaseUrl,
    ).toBe(databaseUrl);
  });

  it.each(["0", "-1", "2.5", "abc", "9"])(
    "rejects invalid concurrency %s",
    (value) => {
      expect(() =>
        parseRuntimeConfig(
          { FRAMEPILOT_RENDER_CONCURRENCY: value },
          "/workspace",
        ),
      ).toThrow("FRAMEPILOT_RENDER_CONCURRENCY");
    },
  );

  it("rejects invalid URLs without disclosing credentials", () => {
    expect(() =>
      parseRuntimeConfig({ DATABASE_URL: "invalid-secret" }, "/workspace"),
    ).toThrow("DATABASE_URL must be");
    expect(() =>
      parseRuntimeConfig(
        { OLLAMA_BASE_URL: "http://user:secret@localhost:11434" },
        "/workspace",
      ),
    ).toThrow("without credentials");
  });

  it("rejects the example database password", () => {
    expect(() =>
      parseRuntimeConfig(
        {
          DATABASE_URL:
            "postgresql://framepilot:replace_with_random_password@localhost:5433/framepilot",
        },
        "/workspace",
      ),
    ).toThrow("non-placeholder password");
  });

  it("validates timeout and executable configuration", () => {
    expect(() =>
      parseRuntimeConfig(
        { FRAMEPILOT_DIAGNOSTIC_TIMEOUT_MS: "20" },
        "/workspace",
      ),
    ).toThrow("FRAMEPILOT_DIAGNOSTIC_TIMEOUT_MS");
    expect(() =>
      parseRuntimeConfig({ FFMPEG_PATH: " " }, "/workspace"),
    ).toThrow("FFMPEG_PATH");
  });
});
