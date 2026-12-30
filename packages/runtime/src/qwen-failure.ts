// Fixed adapter exit protocol. Never forward child stderr (private paths/text).
export const QWEN_FAILURES = {
  QWEN_SWAP: "Host swap exceeds the 4096 MiB starting limit.",
  QWEN_MEMORY: "Host memory-pressure free percentage is below 25%.",
  QWEN_DISK: "Qwen scratch filesystem has less than 25 GiB free.",
  QWEN_BUSY: "Ollama or another Qwen synthesis process is active.",
  QWEN_DIAGNOSTICS: "Qwen could not verify host resource diagnostics.",
  QWEN_SWAP_GROWTH: "Host swap exceeded the active synthesis resource budget.",
  QWEN_MEMORY_DURING: "Host memory pressure exceeded the synthesis budget.",
  QWEN_DISK_DURING: "Qwen scratch space fell below 25 GiB during synthesis.",
  QWEN_RUNTIME:
    "The approved Qwen runtime, model, reference or qualified fingerprint is unavailable or changed.",
  QWEN_TIMEOUT: "Qwen synthesis exceeded its time limit.",
  QWEN_AUDIO: "Qwen produced missing, invalid or clipped PCM audio.",
  QWEN_SYNTHESIS: "Qwen synthesis failed. Inspect the local worker diagnostic.",
} as const;
export type QwenFailureCode = keyof typeof QWEN_FAILURES;
export const QWEN_DEFER_CODES = [
  "QWEN_SWAP",
  "QWEN_MEMORY",
  "QWEN_DISK",
  "QWEN_BUSY",
] as const;
export type QwenDeferCode = (typeof QWEN_DEFER_CODES)[number];
export function isQwenDeferCode(code: string): code is QwenDeferCode {
  return QWEN_DEFER_CODES.some((item) => item === code);
}
export function qwenExitCode(code: unknown): QwenFailureCode {
  switch (code) {
    case 70:
      return "QWEN_SWAP";
    case 71:
      return "QWEN_MEMORY";
    case 72:
      return "QWEN_DISK";
    case 73:
      return "QWEN_BUSY";
    case 74:
      return "QWEN_DIAGNOSTICS";
    case 75:
      return "QWEN_SWAP_GROWTH";
    case 76:
      return "QWEN_MEMORY_DURING";
    case 77:
      return "QWEN_DISK_DURING";
    case 80:
    case "ENOENT":
    case "EACCES":
      return "QWEN_RUNTIME";
    default:
      return "QWEN_SYNTHESIS";
  }
}
