import { afterEach, describe, expect, it, vi } from "vitest";
import { createLocalApi } from "./local-api.ts";
import { canPlanEditorialDraft } from "./editorial-draft.ts";
import { APPROVED_LOCAL_MODEL, CreateNativeVideoRequestSchema } from "@framepilot/schemas";
import fixture from "./editorial-draft-fixture.json";
import * as draft from "./editorial-draft.ts";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("editorial draft review route", () => {
  const path = "creator-native-editorial-plan";
  const call = (handler: ReturnType<typeof createLocalApi>, body: unknown) => handler(new Request("http://127.0.0.1:3000/api/v1/" + path, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body)}), [path]);
  it("requires explicit opt-in and rejects invalid input without database access", async () => {
    const db = vi.fn((): never => {throw new Error("unexpected database access");});
    const handler = createLocalApi(db);
    vi.stubEnv("FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "1");
    vi.stubEnv("FRAMEPILOT_ENABLE_EDITORIAL_PLANNING", "0");
    expect((await call(handler, fixture)).status).toBe(404);
    vi.stubEnv("FRAMEPILOT_ENABLE_EDITORIAL_PLANNING", "1");
    expect((await call(handler, {})).status).toBe(400);
    expect(db).not.toHaveBeenCalled();
  });
  it("routes an eligible draft to review without persisting or approving it", async () => {
    vi.stubEnv("FRAMEPILOT_ENABLE_CREATOR_WORKFLOW", "1");
    vi.stubEnv("FRAMEPILOT_ENABLE_EDITORIAL_PLANNING", "1");
    const input = CreateNativeVideoRequestSchema.parse(fixture);
    expect(canPlanEditorialDraft(input)).toBe(true);
    const result = {request:input, decisions:[], qualityWarnings:[], editorialApproval:false as const, model: APPROVED_LOCAL_MODEL, publication:"HOLD" as const};
    const planner = vi.spyOn(draft,"planEditorialDraft").mockResolvedValue(result);
    const db = vi.fn((): never => {throw new Error("unexpected database access");});
    const response = await call(createLocalApi(db), input);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(planner).toHaveBeenCalledOnce();
    expect(db).not.toHaveBeenCalled();
  });
});
