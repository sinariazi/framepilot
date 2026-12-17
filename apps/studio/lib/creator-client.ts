import {
  CreateCreatorChannelRequestSchema,
  ChannelEditorialStyleViewSchema,
  ReplaceCreatorChannelRequestSchema,
  StoredCreatorChannelV1Schema,
  CreatorChannelListResponseSchema,
  CreateChannelDraftRequestSchema,
  CreateChannelDraftResponseSchema,
  ProjectListResponseSchema,
  IdSchema,
  type CreatorChannelV1,
} from "@framepilot/schemas";
import { apiRequest } from "./studio-client";

const path = (id: string) => encodeURIComponent(IdSchema.parse(id));
const page = (after?: string) =>
  "?limit=50" + (after ? "&after=" + path(after) : "");
const json = (body: unknown, method = "POST") => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
export const listCreatorChannels = (after?: string, signal?: AbortSignal) =>
  apiRequest(
    "creator-channels" + page(after),
    CreatorChannelListResponseSchema,
    { signal },
  );
export const getCreatorChannel = (id: string, signal?: AbortSignal) =>
  apiRequest("creator-channels/" + path(id), StoredCreatorChannelV1Schema, {
    signal,
  });
export const saveCreatorChannel = (
  channel: CreatorChannelV1,
  expectedEditVersion?: number,
) =>
  expectedEditVersion === undefined
    ? apiRequest(
        "creator-channels",
        StoredCreatorChannelV1Schema,
        json(CreateCreatorChannelRequestSchema.parse({ channel })),
      )
    : apiRequest(
        "creator-channels/" + path(channel.id),
        StoredCreatorChannelV1Schema,
        json(
          ReplaceCreatorChannelRequestSchema.parse({
            channel,
            expectedEditVersion,
          }),
          "PATCH",
        ),
      );
export const listCreatorProjects = (
  channelId: string | null,
  after?: string,
  signal?: AbortSignal,
) =>
  apiRequest(
    (channelId === null
      ? "creator-standalone-projects"
      : "creator-channels/" + path(channelId) + "/projects") + page(after),
    ProjectListResponseSchema,
    { signal },
  );
// Authoring-only until the profile-aware job path is qualified.
export const createGroupedChannelDraft = (channelId: string, input: unknown) =>
  apiRequest(
    "creator-channels/" + path(channelId) + "/drafts",
    CreateChannelDraftResponseSchema,
    json(CreateChannelDraftRequestSchema.parse(input)),
  );

export const getChannelEditorialStyle = (id: string, signal?: AbortSignal) =>
  apiRequest("creator-channels/" + path(id) + "/editorial-style", ChannelEditorialStyleViewSchema, { signal });
