import type { RuntimeConfig } from "@framepilot/runtime";
import {
  GatewayProvider,
  type AdvancedGatewayModel,
  type GatewayOptions,
} from "./gateway.ts";
import { OllamaProvider } from "./ollama.ts";

export type ProviderSelection =
  | { provider: "ollama"; config: RuntimeConfig }
  | {
      provider: "vercel-ai-gateway";
      options: GatewayOptions<AdvancedGatewayModel>;
    };

export function createAiProvider(selection: ProviderSelection) {
  if (selection.provider === "vercel-ai-gateway")
    return new GatewayProvider(selection.options);
  const config = selection.config;
  return new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    access: config.ollamaAccess,
    model: config.ollamaModel,
    timeoutMs: config.inferenceTimeoutMs,
    discoveryTimeoutMs: config.diagnosticTimeoutMs,
  });
}
