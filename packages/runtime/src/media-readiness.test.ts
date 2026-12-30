import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { mediaReadiness, studioWhisperModel } from "./media-readiness.ts";

describe("media prerequisite checks", () => {
  it("reports missing files and isolates provider failures", async () => {
    const root = await mkdtemp(join(tmpdir(), "framepilot-readiness-"));
    try {
      const env = { PATH: "", WHISPER_PATH: join(root, "secret-cli") };
      const qwen = await mediaReadiness(root, {
        ...env,
        FRAMEPILOT_ENABLE_QWEN_NARRATION: "1",
      });
      expect(qwen[2]).toMatchObject({ id: "qwen", status: "unavailable" });
      expect(JSON.stringify(qwen)).not.toContain(root);
      const missing = await mediaReadiness(root, env);
      expect(missing.map((check) => check.status)).toEqual([
        "unavailable",
        "unavailable",
      ]);
      expect(JSON.stringify(missing)).not.toContain(root);
      for (const name of [
        "models/kokoro/.venv/bin/python",
        "packages/media/python/kokoro_synthesize.py",
        "models/kokoro/kokoro-v1.0.onnx",
        "models/kokoro/voices-v1.0.bin",
      ]) {
        const file = join(root, name);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, "fixture", { mode: 0o700 });
      }
      expect(
        (await mediaReadiness(root, env)).map((check) => check.status),
      ).toEqual(["ok", "unavailable"]);
      await mkdir(join(root, "models", "whisper"), { recursive: true });
      await writeFile(
        join(root, "models", "whisper", "ggml-base.en.bin"),
        "fixture",
      );
      await writeFile(env.WHISPER_PATH, "fixture", { mode: 0o700 });
      expect(
        (await mediaReadiness(root, env)).map((check) => check.status),
      ).toEqual(["ok", "ok"]);
      const selected = { ...env, FRAMEPILOT_STUDIO_WHISPER_MODEL: "small.en" };
      expect(studioWhisperModel(root, env)).toEqual({
        modelVariant: "base.en",
        modelPath: join(root, "models/whisper/ggml-base.en.bin"),
      });
      expect(studioWhisperModel(root, selected)).toEqual({
        modelVariant: "small.en",
        modelPath: join(root, "models/whisper/ggml-small.en.bin"),
      });
      expect((await mediaReadiness(root, selected))[1]?.status).toBe(
        "unavailable",
      );
      await writeFile(
        join(root, "models/whisper/ggml-small.en.bin"),
        "fixture",
      );
      expect((await mediaReadiness(root, selected))[1]?.status).toBe("ok");
      const invalid = { ...env, FRAMEPILOT_STUDIO_WHISPER_MODEL: "../unknown" };
      expect(() => studioWhisperModel(root, invalid)).toThrow(/must be/);
      expect((await mediaReadiness(root, invalid))[1]?.status).toBe(
        "unavailable",
      );
      const linuxPython = join(root, "linux-python");
      await writeFile(linuxPython, "fixture", { mode: 0o700 });
      await rm(join(root, "models/kokoro/.venv/bin/python"));
      expect((await mediaReadiness(root, env))[0]?.status).toBe("unavailable");
      expect(
        (
          await mediaReadiness(root, {
            ...env,
            KOKORO_PYTHON_PATH: linuxPython,
          })
        )[0]?.status,
      ).toBe("ok");
      await writeFile(join(root, "models/kokoro/voices-v1.0.bin"), "");
      expect((await mediaReadiness(root, env))[0]?.status).toBe("unavailable");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
