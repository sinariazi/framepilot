import type { ImageRequest } from "./types.ts";

export const COMFY_WORKFLOW_VERSION = "checkpoint-txt2img-v1";
export const COMFY_OUTPUT_NODE = "7";

export interface ComfyWorkflowOptions {
  origin: string;
  checkpoint: string;
  timeoutMs?: number;
}

export class ComfyInputError extends Error {
  readonly code = "INVALID_INPUT";
  constructor(message: string) {
    super(message);
    this.name = "ComfyInputError";
  }
}

export function validateComfyOptions(options: ComfyWorkflowOptions) {
  let endpoint: URL;
  try {
    endpoint = new URL(options.origin);
  } catch {
    throw new ComfyInputError("Invalid ComfyUI origin.");
  }
  if (
    endpoint.protocol !== "http:" ||
    !["127.0.0.1", "[::1]", "localhost"].includes(endpoint.hostname) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== "/" ||
    endpoint.search ||
    endpoint.hash ||
    options.origin !== endpoint.origin
  )
    throw new ComfyInputError(
      "ComfyUI requires an explicit HTTP loopback origin.",
    );

  const checkpoint = options.checkpoint;
  if (
    typeof checkpoint !== "string" ||
    checkpoint.length > 200 ||
    !/^[a-zA-Z0-9][a-zA-Z0-9 _.-]*\.safetensors$/.test(checkpoint) ||
    checkpoint.includes("..")
  )
    throw new ComfyInputError(
      "Select an explicit local safetensors checkpoint.",
    );

  const timeoutMs = options.timeoutMs ?? 300000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 900000)
    throw new ComfyInputError("Invalid ComfyUI deadline.");

  return { origin: endpoint.origin, checkpoint, timeoutMs };
}

export function validateComfyRequest(request: ImageRequest) {
  if (
    typeof request.prompt !== "string" ||
    !request.prompt.trim() ||
    request.prompt.length > 2000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(request.prompt)
  )
    throw new ComfyInputError("Invalid illustration prompt.");
  for (const dimension of [request.width, request.height]) {
    if (
      !Number.isInteger(dimension) ||
      dimension < 256 ||
      dimension > 768 ||
      dimension % 64 !== 0
    )
      throw new ComfyInputError(
        "Image dimensions must be 256–768 in steps of 64.",
      );
  }
  if (!Number.isSafeInteger(request.seed) || request.seed < 0)
    throw new ComfyInputError("Invalid illustration seed.");
  return {
    prompt: request.prompt,
    width: request.width,
    height: request.height,
    seed: request.seed,
  };
}

// A closed graph: no arbitrary nodes, model URLs, custom workflow injection
// or AI-controlled output paths. Intended for compatible SD-style checkpoints.
export function buildComfyWorkflow(
  options: ComfyWorkflowOptions,
  request: ImageRequest,
) {
  const { checkpoint } = validateComfyOptions(options);
  const { prompt, width, height, seed } = validateComfyRequest(request);
  return {
    "1": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: checkpoint },
    },
    "2": {
      class_type: "CLIPTextEncode",
      inputs: { text: prompt, clip: ["1", 1] },
    },
    "3": {
      class_type: "CLIPTextEncode",
      inputs: { text: "", clip: ["1", 1] },
    },
    "4": {
      class_type: "EmptyLatentImage",
      inputs: { width, height, batch_size: 1 },
    },
    "5": {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 20,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 1,
        model: ["1", 0],
        positive: ["2", 0],
        negative: ["3", 0],
        latent_image: ["4", 0],
      },
    },
    "6": {
      class_type: "VAEDecode",
      inputs: { samples: ["5", 0], vae: ["1", 2] },
    },
    [COMFY_OUTPUT_NODE]: {
      class_type: "SaveImage",
      inputs: { images: ["6", 0], filename_prefix: "framepilot" },
    },
  };
}
