import { APPROVED_LOCAL_MODEL, AUTHORED_ILLUSTRATED_VISUAL_POLICY, CreateNativeVideoRequestSchema, type CreateNativeVideoRequest } from "@framepilot/schemas";
import { OllamaProvider, eligibleEditorialScene, planAuthoredEditorialRequest, type AiProvider } from "@framepilot/ai";

export function canPlanEditorialDraft(request: CreateNativeVideoRequest) {
  return request.brief.documentaryVisualPolicy === AUTHORED_ILLUSTRATED_VISUAL_POLICY &&
    !request.automaticPrivateExport &&
    !!request.authoredStoryboard?.scenes.some(scene => scene.type === "illustrated-composition" && eligibleEditorialScene(scene.props));
}

// Explicit review-only operation. No project, job, approval or export is created.
export async function planEditorialDraft(input: unknown, provider?: AiProvider) {
  const request = CreateNativeVideoRequestSchema.parse(input);
  if (!canPlanEditorialDraft(request)) throw new Error("Eligible manual illustrated draft required");
  const result = await planAuthoredEditorialRequest(provider ?? new OllamaProvider({baseUrl: "http://127.0.0.1:11434", model: APPROVED_LOCAL_MODEL}), request);
  return { ...result, model: APPROVED_LOCAL_MODEL, publication: "HOLD" as const };
}
