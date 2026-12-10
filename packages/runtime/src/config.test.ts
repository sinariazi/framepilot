import { describe, expect, it } from "vitest";
import { parseRuntimeConfig } from "./config.ts";

describe("runtime configuration", () => {
  it("uses local defaults and single-job limits", () => {
    const config = parseRuntimeConfig({}, "/workspace");
    expect(config.ollamaBaseUrl).toBe("http://127.0.0.1:11434");
    expect(config.ollamaModel).toBe("gemma4:12b");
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

describe("Ollama privacy policy", () => {
  const configure = (base: string, extra: Record<string, string> = {}) =>
    parseRuntimeConfig({ OLLAMA_BASE_URL: base, ...extra }, "/workspace");

  it("allows recognized loopback defaults without additional consent", () => {
    for (const endpoint of [
      "http://127.0.0.1:11434",
      "http://localhost:11434",
      "http://[::1]:11434",
    ]) {
      const config = configure(endpoint);
      expect(config.ollamaScope).toBe("loopback");
      expect(config.ollamaAccess).toEqual({
        allowRemote: false,
        allowHostBridge: false,
      });
    }
  });

  it("blocks remote addresses, LAN hosts and lookalike names without opt-in", () => {
    for (const endpoint of [
      "https://remote.example",
      "http://192.168.1.20:11434",
      "http://localhost.example",
      "http://0.0.0.0:11434",
      "http://host.docker.internal:11434",
    ]) {
      expect(() => configure(endpoint)).toThrow(
        "FRAMEPILOT_ALLOW_REMOTE_OLLAMA=1",
      );
    }
  });

  it("allows only the exact Docker host bridge under explicit host permission", () => {
    const env = { FRAMEPILOT_ALLOW_HOST_OLLAMA: "1" };
    expect(
      configure("http://host.docker.internal:11434", env).ollamaScope,
    ).toBe("host-bridge");
    expect(() => configure("http://host.docker.internal.example", env)).toThrow(
      "FRAMEPILOT_ALLOW_REMOTE_OLLAMA=1",
    );
    expect(() => configure("http://192.168.1.20:11434", env)).toThrow();
  });

  it("requires consent and HTTPS for remote endpoints", () => {
    const env = { FRAMEPILOT_ALLOW_REMOTE_OLLAMA: "1" };
    expect(configure("https://remote.example", env).ollamaScope).toBe("remote");
    expect(() => configure("http://remote.example", env)).toThrow(
      "requires HTTPS",
    );
    expect(() => configure("https://user:secret@remote.example", env)).toThrow(
      "without credentials",
    );
  });

  it("rejects malformed consent settings rather than treating them as truthy", () => {
    for (const key of [
      "FRAMEPILOT_ALLOW_REMOTE_OLLAMA",
      "FRAMEPILOT_ALLOW_HOST_OLLAMA",
    ]) {
      for (const value of ["", "true", "yes", "2"]) {
        expect(() =>
          configure("http://localhost:11434", { [key]: value }),
        ).toThrow(key + " must be 0 or 1");
      }
    }
  });

  it("requires explicit consent for recognizable cloud model tags even on loopback", () => {
    for (const model of [
      "gpt-oss:120b-cloud",
      "example:cloud",
      "example-cloud:latest",
    ]) {
      expect(() =>
        configure("http://localhost:11434", { OLLAMA_MODEL: model }),
      ).toThrow("Cloud model selection requires");
      expect(
        configure("http://localhost:11434", {
          OLLAMA_MODEL: model,
          FRAMEPILOT_ALLOW_REMOTE_OLLAMA: "1",
        }).ollamaModel,
      ).toBe(model);
    }
  });
});
