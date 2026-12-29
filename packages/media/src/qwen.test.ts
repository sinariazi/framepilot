import { describe, expect, it } from "vitest";
import {
  QWEN_SNAPSHOT,
  QWEN_VOICE,
  QwenSpeechProvider,
  validateQwenRequest,
} from "./qwen.ts";

describe("Qwen candidate contract", () => {
  const request = {
    text: "A partition preserves ordering.",
    voiceId: QWEN_VOICE,
    language: "en-US",
    speed: 1,
  };
  it("accepts only the calibrated voice, language, speed and bounded text", () => {
    expect(validateQwenRequest(request)).toEqual({ text: request.text });
    for (const change of [
      { voiceId: "af_sarah" },
      { language: "de" },
      { speed: 1.1 },
      { text: " " },
      { text: "x".repeat(2401) },
    ]) {
      expect(() => validateQwenRequest({ ...request, ...change })).toThrow();
    }
  });
  const options = {
    pythonPath: "/private/python",
    scriptPath: "/private/qwen_synthesize_v1.py",
    modelPath: "/private/" + QWEN_SNAPSHOT,
    referencePath: "/private/reference.wav",
  };
  it("rejects alternate snapshot and relative runtime paths", () => {
    expect(
      () => new QwenSpeechProvider({ ...options, modelPath: "/other" }),
    ).toThrow();
    expect(
      () => new QwenSpeechProvider({ ...options, pythonPath: "python" }),
    ).toThrow();
  });
  it("rejects cancelled and empty work before starting the runtime", async () => {
    const provider = new QwenSpeechProvider(options);
    const signal = AbortSignal.abort();
    await expect(
      provider.synthesize({ ...request, signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    await expect(provider.synthesizeBatch([])).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
  });
});
