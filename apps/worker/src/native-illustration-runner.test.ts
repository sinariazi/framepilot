import { createHash } from "node:crypto";
import { mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  nativeGenerationLockStatus,
  nativeModelConfig,
  nativeReservationToken,
  nativeRunnerConfig,
  readNativePrompt,
  verifyNativeCheckpoint,
  withNativeGenerationLock,
} from "./native-illustration-runner.ts";

const env = {
  FP_NATIVE_ILLUSTRATION_ENABLED: "1",
  FP_NATIVE_DATABASE_URL: "postgresql://test:fixture@127.0.0.1:5433/test",
  FP_NATIVE_DATA_DIR: "/tmp/fp-native",
};
async function exercise(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "fp-native-runner-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("explicit native runner boundary", () => {
  it("never inherits ambient production database or data configuration", () => {
    expect(() => nativeRunnerConfig({})).toThrow("disabled");
    expect(() =>
      nativeRunnerConfig({
        FP_NATIVE_ILLUSTRATION_ENABLED: "1",
        DATABASE_URL: env.FP_NATIVE_DATABASE_URL,
        FRAMEPILOT_DATA_DIR: env.FP_NATIVE_DATA_DIR,
      }),
    ).toThrow();
    expect(nativeRunnerConfig(env).databaseName).toBe("test");
    for (const url of [
      "postgresql://test:fixture@db:5432/test",
      "postgresql://test:fixture@127.0.0.1:5433/test?sslmode=disable",
    ])
      expect(() =>
        nativeRunnerConfig({ ...env, FP_NATIVE_DATABASE_URL: url }),
      ).toThrow();
  });

  it("requires an explicit random UUID v4 workload token", () => {
    const token = "21d3487b-9e85-4ce7-9c70-0f47e2cd82db";
    const tokenEnv = { FP_NATIVE_WORKLOAD_TOKEN: token };
    expect(nativeReservationToken(tokenEnv)).toBe(token);
    for (const invalid of [
      "",
      "invalid",
      token.toUpperCase(),
      "21d3487b-9e85-1ce7-9c70-0f47e2cd82db",
    ]) {
      expect(() =>
        nativeReservationToken({ FP_NATIVE_WORKLOAD_TOKEN: invalid }),
      ).toThrow("reservation token");
    }
    expect(() => nativeReservationToken({})).toThrow("reservation token");
  });

  it("requires an explicit local model configuration and digest", () => {
    const model = {
      FP_NATIVE_CHECKPOINT_PATH: "/tmp/model.safetensors",
      FP_NATIVE_CHECKPOINT_SHA256: "a".repeat(64),
      FP_NATIVE_CHECKPOINT_LICENSE: "Fixture only",
      FP_NATIVE_COMFY_ORIGIN: "http://127.0.0.1:8188",
    };
    expect(nativeModelConfig(model).checkpointSha256).toBe("a".repeat(64));
    expect(() =>
      nativeModelConfig({
        ...model,
        FP_NATIVE_COMFY_ORIGIN: "http://host.docker.internal:8188",
      }),
    ).toThrow();
    expect(() =>
      nativeModelConfig({ ...model, FP_NATIVE_CHECKPOINT_SHA256: "" }),
    ).toThrow();
  });

  it("bounds and validates the prompt file without accepting extra workflow fields", async () => {
    await exercise(async (dir) => {
      const path = join(dir, "prompt.json");
      const input = {
        prompt: "Editorial tree",
        width: 256,
        height: 256,
        seed: 42,
      };
      await writeFile(path, JSON.stringify(input));
      expect(await readNativePrompt(path)).toEqual(input);
      await writeFile(path, JSON.stringify({ ...input, workflow: {} }));
      await expect(readNativePrompt(path)).rejects.toThrow();
      await writeFile(path, "x".repeat(16385));
      await expect(readNativePrompt(path)).rejects.toThrow();
    });
  });

  it("checks actual checkpoint bytes before generation", async () => {
    await exercise(async (dir) => {
      const path = join(dir, "fixture.safetensors");
      const bytes = Buffer.from("fixture");
      await writeFile(path, bytes);
      const digest = createHash("sha256").update(bytes).digest("hex");
      await expect(
        verifyNativeCheckpoint(path, digest),
      ).resolves.toBeUndefined();
      await expect(
        verifyNativeCheckpoint(path, "f".repeat(64)),
      ).rejects.toThrow("digest");
    });
  });

  it("excludes overlapping native commands and releases only after success", async () => {
    await exercise(async (dir) => {
      const second = vi.fn(async () => "unexpected");
      await expect(
        withNativeGenerationLock(dir, async () => {
          await expect(withNativeGenerationLock(dir, second)).rejects.toThrow(
            "lock unavailable",
          );
          return "completed";
        }),
      ).resolves.toBe("completed");
      expect(second).not.toHaveBeenCalled();
      await expect(
        stat(join(dir, ".native-illustration.lock")),
      ).rejects.toMatchObject({ code: "ENOENT" });
      await expect(
        withNativeGenerationLock(dir, async () => "next"),
      ).resolves.toBe("next");
    });
  });

  it("reports lock state without creating, deleting or following it", async () => {
    await exercise(async (dir) => {
      const lock = join(dir, ".native-illustration.lock");
      await expect(nativeGenerationLockStatus(dir)).resolves.toBe("absent");
      await expect(stat(lock)).rejects.toMatchObject({ code: "ENOENT" });
      await withNativeGenerationLock(dir, async () => {
        await expect(nativeGenerationLockStatus(dir)).resolves.toBe("present");
      });
      await expect(nativeGenerationLockStatus(dir)).resolves.toBe("absent");
      await symlink(dir, lock);
      await expect(nativeGenerationLockStatus(dir)).resolves.toBe("unexpected");
      await rm(lock);
      await writeFile(lock, "not a lock directory");
      await expect(nativeGenerationLockStatus(dir)).resolves.toBe("unexpected");
    });
  });

  it("retains a lock after ambiguous failure and does not retry", async () => {
    await exercise(async (dir) => {
      const fail = vi.fn(async () => {
        throw new Error("Ambiguous provider failure");
      });
      await expect(withNativeGenerationLock(dir, fail)).rejects.toThrow(
        "Ambiguous",
      );
      expect(
        (await stat(join(dir, ".native-illustration.lock"))).isDirectory(),
      ).toBe(true);
      await expect(withNativeGenerationLock(dir, fail)).rejects.toThrow(
        "lock unavailable",
      );
      expect(fail).toHaveBeenCalledTimes(1);
    });
  });
});
