import {
  AppendChannelProfileRequestSchema,
  ChannelProfileHistoryResponseSchema,
  ChannelProfileListResponseSchema,
  CreateChannelDraftRequestSchema,
  CreateChannelDraftResponseSchema,
  CreateChannelProfileRequestSchema,
  IdSchema,
  StoredChannelProfileSchema,
  type ChannelProfileV1,
} from "@framepilot/schemas";
import { apiRequest } from "./studio-client";

const path = (id: string) => encodeURIComponent(IdSchema.parse(id));
const post = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
export type StoredChannel = ReturnType<typeof StoredChannelProfileSchema.parse>;
export const listChannels = (after?: string, signal?: AbortSignal) =>
  apiRequest(
    "channel-profiles?limit=50" + (after ? "&after=" + path(after) : ""),
    ChannelProfileListResponseSchema,
    { signal },
  );
export const channelHistory = (
  id: string,
  before?: number,
  signal?: AbortSignal,
) =>
  apiRequest(
    "channel-profiles/" +
      path(id) +
      "/versions?limit=50" +
      (before ? "&before=" + String(before) : ""),
    ChannelProfileHistoryResponseSchema,
    { signal },
  );
export const saveChannel = (
  profile: ChannelProfileV1,
  expectedVersion?: number,
) =>
  expectedVersion === undefined
    ? apiRequest(
        "channel-profiles",
        StoredChannelProfileSchema,
        post(CreateChannelProfileRequestSchema.parse({ profile })),
      )
    : apiRequest(
        "channel-profiles/" + path(profile.theme.id) + "/versions",
        StoredChannelProfileSchema,
        post(
          AppendChannelProfileRequestSchema.parse({ profile, expectedVersion }),
        ),
      );
export const createChannelDraft = (input: unknown) =>
  apiRequest(
    "channel-drafts",
    CreateChannelDraftResponseSchema,
    post(CreateChannelDraftRequestSchema.parse(input)),
  );
export const getChannelProfileVersion = (
  id: string,
  version: number,
  signal?: AbortSignal,
) => {
  if (!Number.isInteger(version) || version < 1 || version > 2147483647)
    throw Error("Invalid profile version.");
  return apiRequest(
    "channel-profiles/" + path(id) + "/versions/" + version,
    StoredChannelProfileSchema,
    { signal },
  );
};
export const getChannelBinding = (id: string, signal?: AbortSignal) =>
  apiRequest(
    "revisions/" + path(id) + "/channel-profile",
    StoredChannelProfileSchema.nullable(),
    { signal },
  );
