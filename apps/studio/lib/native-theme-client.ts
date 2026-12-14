import {
  NativeThemeListResponseSchema,
  StoredNativeThemeV1Schema,
  CreateNativeThemeRequestSchema,
  AppendNativeThemeRequestSchema,
  CreateNativeVideoRequestSchema,
  CreateNativeVideoResponseSchema,
  IdSchema,
  type NativeThemeV1,
  type CreateNativeVideoRequest,
} from "@framepilot/schemas";
import { apiRequest } from "./studio-client";
const path = (id: string) => encodeURIComponent(IdSchema.parse(id));
const version = (value: number) => {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647)
    throw Error("Invalid theme version.");
  return String(value);
};
const post = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
export const listNativeThemes = (after?: string, signal?: AbortSignal) =>
  apiRequest(
    "creator-native-themes?limit=50" + (after ? "&after=" + path(after) : ""),
    NativeThemeListResponseSchema,
    { signal },
  );
export const getNativeTheme = (id: string, v: number, signal?: AbortSignal) =>
  apiRequest(
    "creator-native-themes/" + path(id) + "/versions/" + version(v),
    StoredNativeThemeV1Schema,
    { signal },
  );
export const saveNativeTheme = (
  preset: NativeThemeV1,
  expectedVersion?: number,
) =>
  expectedVersion === undefined
    ? apiRequest(
        "creator-native-themes",
        StoredNativeThemeV1Schema,
        post(CreateNativeThemeRequestSchema.parse({ preset })),
      )
    : apiRequest(
        "creator-native-themes/" + path(preset.theme.id) + "/versions",
        StoredNativeThemeV1Schema,
        post(AppendNativeThemeRequestSchema.parse({ preset, expectedVersion })),
      );
export const createNativeVideo = (input: CreateNativeVideoRequest) =>
  apiRequest(
    "creator-native-videos",
    CreateNativeVideoResponseSchema,
    post(CreateNativeVideoRequestSchema.parse(input)),
  );
