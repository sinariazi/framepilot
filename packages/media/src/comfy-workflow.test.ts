import { describe, expect, it } from "vitest";
import {
  buildComfyWorkflow,
  COMFY_OUTPUT_NODE,
  validateComfyOptions,
  validateComfyRequest,
} from "./comfy-workflow.ts";

const options = {
  origin: "http://127.0.0.1:8188",
  checkpoint: "fixture.safetensors",
};
const request = {
  prompt: "An illustrative tree growing from a seed",
  width: 512,
  height: 512,
  seed: 42,
};

describe("bounded ComfyUI workflow", () => {
  it("requires an explicit local origin and checkpoint", () => {
    expect(validateComfyOptions(options)).toEqual({
      ...options,
      timeoutMs: 300000,
    });
    for (const origin of [
      "https://127.0.0.1:8188",
      "http://example.com:8188",
      "http://host.docker.internal:8188",
      "http://127.0.0.1:8188/path",
      "http://127.0.0.1:8188/?key=x",
      "http://127.0.0.1:8188/#fragment",
      "http://user:pass@127.0.0.1:8188",
      "http://0.0.0.0:8188",
    ])
      expect(() => validateComfyOptions({ ...options, origin })).toThrow();
    for (const checkpoint of [
      "",
      "../model.safetensors",
      "https://example.com/model.safetensors",
      "model.ckpt",
      "/model.safetensors",
    ])
      expect(() => validateComfyOptions({ ...options, checkpoint })).toThrow();
    for (const timeoutMs of [0, NaN, 900001])
      expect(() => validateComfyOptions({ ...options, timeoutMs })).toThrow();
  });

  it("bounds prompt, dimensions and seed", () => {
    expect(validateComfyRequest(request)).toEqual(request);
    for (const change of [
      { prompt: "" },
      { prompt: " ".repeat(10) },
      { prompt: "x".repeat(2001) },
      { width: 0 },
      { width: 513 },
      { height: 1024 },
      { seed: -1 },
      { seed: 1.5 },
      { seed: Number.MAX_SAFE_INTEGER + 1 },
    ])
      expect(() => validateComfyRequest({ ...request, ...change })).toThrow();
  });

  it("constructs a fresh seven-node graph with a single output", () => {
    const graph = buildComfyWorkflow(options, request);
    expect(Object.keys(graph)).toHaveLength(7);
    expect(graph["1"].inputs.ckpt_name).toBe(options.checkpoint);
    expect(graph["2"].inputs.text).toBe(request.prompt);
    expect(graph["4"].inputs).toEqual({
      width: 512,
      height: 512,
      batch_size: 1,
    });
    expect(graph["5"].inputs.seed).toBe(42);
    expect(graph[COMFY_OUTPUT_NODE]).toEqual({
      class_type: "SaveImage",
      inputs: { images: ["6", 0], filename_prefix: "framepilot" },
    });
    graph["2"].inputs.text = "changed";
    expect(buildComfyWorkflow(options, request)["2"].inputs.text).toBe(
      request.prompt,
    );
  });

  it("treats prompt text as data rather than executable workflow", () => {
    const prompt = '{"class_type":"UnreviewedNode"}';
    const graph = buildComfyWorkflow(options, { ...request, prompt });
    expect(graph["2"].inputs.text).toBe(prompt);
    expect(Object.values(graph).map((node) => node.class_type)).toEqual([
      "CheckpointLoaderSimple",
      "CLIPTextEncode",
      "CLIPTextEncode",
      "EmptyLatentImage",
      "KSampler",
      "VAEDecode",
      "SaveImage",
    ]);
  });
});
