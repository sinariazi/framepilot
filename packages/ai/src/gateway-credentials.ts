import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { AiError } from "./types.ts";

// Keep credentials out of shared runtime configuration and diagnostics.
// Only the explicitly authorized hosted execution path calls this helper.
export function loadGatewayApiKey(
  root: string,
  env: Record<string, string | undefined> = process.env,
): string {
  let key = env.AI_GATEWAY_API_KEY;
  if (key === undefined) {
    const file = resolve(root, ".env");
    try {
      if (existsSync(file))
        key = parseEnv(readFileSync(file, "utf8")).AI_GATEWAY_API_KEY;
    } catch {
      throw new AiError(
        "INVALID_REQUEST",
        "Cannot read the workspace .env file. Check syntax and permissions.",
      );
    }
  }
  if (!key)
    throw new AiError(
      "INVALID_REQUEST",
      "Set AI_GATEWAY_API_KEY in the workspace .env or process environment.",
    );
  if (
    key.length > 4096 ||
    /\s/.test(key) ||
    /["']/.test(key) ||
    /^(?:your_.*(?:key|here).*|replace_.*|gw_xxx)$/i.test(key)
  )
    throw new AiError(
      "INVALID_REQUEST",
      "AI_GATEWAY_API_KEY must contain only the full API secret, not a placeholder or command.",
    );
  return key;
}
