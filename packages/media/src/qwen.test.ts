import { describe, expect, it } from "vitest";
import {
  QWEN_SNAPSHOT,
  QWEN_VOICE,
  QwenSpeechProvider,
  validateQwenRequest,
  classifyQwenChild,
  QwenBatchFailure,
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
  it("classifies only fixed child protocol codes, never private stderr", () => {
    expect(classifyQwenChild({ code: 70, stderr: "/secret" })).toBe(
      "QWEN_SWAP",
    );
    expect(classifyQwenChild({ code: 75 })).toBe("QWEN_SWAP_GROWTH");
    expect(classifyQwenChild({ code: "EACCES" })).toBe("QWEN_RUNTIME");
    expect(classifyQwenChild({ killed: true, signal: "SIGKILL" })).toBe(
      "QWEN_TIMEOUT",
    );
    expect(classifyQwenChild({ code: 1 })).toBe("QWEN_SYNTHESIS");
    expect(new QwenBatchFailure("QWEN_SWAP").completed).toEqual([]);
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

it("accepts only numeric Qwen telemetry, not arbitrary stderr", async () => {
  const { qwenResourceDiagnostic } = await import("./qwen.ts");
  const sample =
    "Qwen resources: baseline=776.75 swap=2644.69 peak=2644.69 free=33 disk=48.00";
  expect(qwenResourceDiagnostic("private path\n" + sample + "\nignored")).toBe(
    sample,
  );
  expect(qwenResourceDiagnostic(sample + " /private")).toBeUndefined();
});
