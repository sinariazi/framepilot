import type { CreatorThemeReferenceV1 } from "@framepilot/schemas";
import { listBrands } from "./brand-client";
import { listChannels } from "./channel-client";
import { listCreatorChannels } from "./creator-client";
import { listNativeThemes } from "./native-theme-client";

export type CreatorThemeOption = {
  reference: CreatorThemeReferenceV1;
  label: string;
  kind: "brand" | "profile" | "native";
};
export const themeReferenceKey = (ref: CreatorThemeReferenceV1) =>
  ref.presetId + ":" + ref.presetVersion + ":" + ref.sha256;

// Discover current library heads using existing APIs. Historical references
// on a saved channel remain exact even if the latest library head advances.
// Bound discovery; reject a malformed/repeating cursor instead of hanging.
export async function readCreatorThemeCatalog(
  authoring: boolean,
  signal?: AbortSignal,
): Promise<CreatorThemeOption[]> {
  const items: CreatorThemeOption[] = [];
  let after: string | undefined;
  const seen = new Set<string>();
  for (let page = 0; page < 100; page++) {
    const result = await listBrands(after, signal);
    items.push(
      ...result.presets.map(({ preset, sha256 }) => ({
        reference: {
          presetId: preset.theme.id,
          presetVersion: preset.revision,
          sha256,
        },
        label: preset.theme.name,
        kind: "brand" as const,
      })),
    );
    if (!result.nextCursor) break;
    if (seen.has(result.nextCursor) || page === 99)
      throw Error("Theme library pagination limit.");
    seen.add(result.nextCursor);
    after = result.nextCursor;
  }
  if (authoring) {
    after = undefined;
    seen.clear();
    for (let page = 0; page < 100; page++) {
      const result = await listChannels(after, signal);
      items.push(
        ...result.profiles.map(({ profile, sha256 }) => ({
          reference: {
            presetId: profile.theme.id,
            presetVersion: profile.revision,
            sha256,
          },
          label: profile.theme.name,
          kind: "profile" as const,
        })),
      );
      if (!result.nextCursor) break;
      if (seen.has(result.nextCursor) || page === 99)
        throw Error("Theme library pagination limit.");
      seen.add(result.nextCursor);
      after = result.nextCursor;
    }
  }
  after = undefined;
  seen.clear();
  for (let page = 0; page < 100; page++) {
    const result = await listNativeThemes(after, signal);
    items.push(
      ...result.presets.map(({ preset, sha256 }) => ({
        reference: {
          presetId: preset.theme.id,
          presetVersion: preset.revision,
          sha256,
        },
        label: preset.theme.name,
        kind: "native" as const,
      })),
    );
    if (!result.nextCursor) break;
    if (seen.has(result.nextCursor) || page === 99)
      throw Error("Native theme library pagination limit.");
    seen.add(result.nextCursor);
    after = result.nextCursor;
  }
  // A standalone video may reuse a historical version still pinned by a
  // channel. Do not silently advance that version to the current head.
  const byKey = new Map(
    items.map((item) => [themeReferenceKey(item.reference), item]),
  );
  const heads = new Map(items.map((item) => [item.reference.presetId, item]));
  after = undefined;
  seen.clear();
  for (let page = 0; page < 100; page++) {
    const result = await listCreatorChannels(after, signal);
    for (const saved of result.channels) {
      for (const reference of saved.channel.themes) {
        const head = heads.get(reference.presetId);
        const key = themeReferenceKey(reference);
        if (head && !byKey.has(key))
          byKey.set(key, { reference, label: head.label, kind: head.kind });
      }
    }
    if (!result.nextCursor) break;
    if (seen.has(result.nextCursor) || page === 99)
      throw Error("Channel library pagination limit.");
    seen.add(result.nextCursor);
    after = result.nextCursor;
  }
  return [...byKey.values()];
}
