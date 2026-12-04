import { describe, expect, it } from "vitest";
import {
  IllustrationEditRequestSchema,
  MAX_STAGED_ILLUSTRATION_BYTES,
  replaceSceneIllustration,
} from "./illustration-edit.ts";
import { illustrationEditFixture } from "./illustration-edit-fixture.ts";

describe("explicit illustration snapshot edits", () => {
  it("accepts only a snapshot, scene and explicit asset identity", () => {
    const { request } = illustrationEditFixture();
    expect(IllustrationEditRequestSchema.parse(request)).toEqual(request);
    for (const change of [
      { sha256: "invalid" },
      { assetId: "../file" },
      { url: "http://example.com/image.png" },
      { prompt: "injected generation" },
      { action: "remove" },
    ])
      expect(
        IllustrationEditRequestSchema.safeParse({ ...request, ...change })
          .success,
      ).toBe(false);
  });

  it("creates an immutable successor preserving narration, captions and timing", () => {
    const { manifest, image, audio, request } = illustrationEditFixture();
    const snapshot = structuredClone(manifest);
    const next = replaceSceneIllustration(manifest, request, "next", image);
    expect(manifest).toEqual(snapshot);
    expect(next.assets).toEqual([audio, image]);
    expect(next.scenes[0]).toEqual({
      ...manifest.scenes[0],
      assetIds: [image.id],
      illustration: { assetId: image.id, fit: "contain" },
    });
    expect(next.durationInFrames).toBe(manifest.durationInFrames);
    expect(next.revisionId).toBe(manifest.revisionId);
  });

  it("changes camera motion through an immutable verified same-image successor", () => {
    const { manifest, image, request } = illustrationEditFixture();
    const first = replaceSceneIllustration(
      manifest,
      { ...request, motion: "push-in" },
      "first",
      image,
    );
    const before = structuredClone(first);
    const second = replaceSceneIllustration(
      first,
      { ...request, expectedManifestId: "first", motion: "pan-left" },
      "second",
      image,
    );
    expect(first).toEqual(before);
    expect(second.assets).toEqual(first.assets);
    expect(second.scenes[0]).toEqual({
      ...first.scenes[0],
      illustration: { assetId: image.id, fit: "contain", motion: "pan-left" },
    });
    expect(() =>
      replaceSceneIllustration(
        second,
        { ...request, expectedManifestId: "second", motion: "pan-left" },
        "duplicate",
        image,
      ),
    ).toThrow("already attached");
    const still = replaceSceneIllustration(
      second,
      { ...request, expectedManifestId: "second", motion: "static" },
      "still",
      image,
    );
    expect(still.scenes[0]?.illustration).toEqual({
      assetId: image.id,
      fit: "contain",
    });
    expect(still.scenes[0]?.captions).toEqual(first.scenes[0]?.captions);
    expect(still.scenes[0]?.audioAssetId).toBe(first.scenes[0]?.audioAssetId);
    expect(still.durationInFrames).toBe(first.durationInFrames);
    for (const motion of ["custom", { scale: 20 }, 2])
      expect(
        IllustrationEditRequestSchema.safeParse({ ...request, motion }).success,
      ).toBe(false);
  });

  it("removes the binding without deleting historical source assets", () => {
    const { manifest, image, request } = illustrationEditFixture();
    const attached = replaceSceneIllustration(manifest, request, "next", image);
    const restored = replaceSceneIllustration(
      attached,
      { action: "remove", expectedManifestId: "next", sceneId: "intro" },
      "restored",
    );
    expect(restored).toEqual({ ...manifest, id: "restored" });
    expect(attached.assets).toContainEqual(image);
  });

  it("preserves a shared image until its last binding is removed", () => {
    const { manifest, image, request } = illustrationEditFixture();
    const second = structuredClone(manifest.scenes[0]!);
    second.scene.id = "second";
    second.startFrame = manifest.durationInFrames;
    manifest.scenes.push(second);
    manifest.durationInFrames *= 2;
    const first = replaceSceneIllustration(manifest, request, "first", image);
    const shared = replaceSceneIllustration(
      first,
      { ...request, expectedManifestId: "first", sceneId: "second" },
      "shared",
      image,
    );
    expect(shared.assets.filter((asset) => asset.id === image.id)).toHaveLength(
      1,
    );
    const removed = replaceSceneIllustration(
      shared,
      { action: "remove", expectedManifestId: "shared", sceneId: "intro" },
      "removed",
    );
    expect(removed.assets).toContainEqual(image);
    expect(removed.scenes[1]).toEqual(shared.scenes[1]);
  });

  it("rejects an attachment exceeding the renderer aggregate image budget", () => {
    const { manifest, image, request } = illustrationEditFixture();
    const second = structuredClone(manifest.scenes[0]!);
    second.scene.id = "second";
    second.startFrame = manifest.durationInFrames;
    manifest.scenes.push(second);
    manifest.durationInFrames *= 2;
    const first = replaceSceneIllustration(manifest, request, "first", {
      ...image,
      sizeBytes: MAX_STAGED_ILLUSTRATION_BYTES,
    });
    const replacement = { ...image, id: "image-2", sha256: "c".repeat(64) };
    expect(() =>
      replaceSceneIllustration(
        first,
        {
          ...request,
          expectedManifestId: first.id,
          sceneId: "second",
          assetId: replacement.id,
          sha256: replacement.sha256,
        },
        "second",
        replacement,
      ),
    ).toThrow("64 MiB");
  });

  it("replaces a selected image without retaining an unused old image", () => {
    const { manifest, image, request } = illustrationEditFixture();
    const first = replaceSceneIllustration(manifest, request, "first", image);
    const replacement = { ...image, id: "image-2", sha256: "c".repeat(64) };
    const next = replaceSceneIllustration(
      first,
      {
        ...request,
        expectedManifestId: "first",
        assetId: replacement.id,
        sha256: replacement.sha256,
      },
      "second",
      replacement,
    );
    expect(next.assets).not.toContainEqual(image);
    expect(next.assets).toContainEqual(replacement);
    expect(first.assets).toContainEqual(image);
  });

  it("rejects stale requests, unknown scenes, reused IDs and unverified identity", () => {
    const { manifest, image, request } = illustrationEditFixture();
    for (const edit of [
      { ...request, expectedManifestId: "stale" },
      { ...request, sceneId: "missing" },
      { ...request, sha256: "d".repeat(64) },
    ])
      expect(() =>
        replaceSceneIllustration(manifest, edit, "next", image),
      ).toThrow();
    expect(() =>
      replaceSceneIllustration(manifest, request, manifest.id, image),
    ).toThrow();
    expect(() => replaceSceneIllustration(manifest, request, "next")).toThrow();
    const attached = replaceSceneIllustration(manifest, request, "next", image);
    expect(() =>
      replaceSceneIllustration(
        attached,
        { ...request, expectedManifestId: "next" },
        "again",
        image,
      ),
    ).toThrow("already attached");
  });

  it("rejects unprepared media and unsupported assets", () => {
    const { manifest, image, audio, request } = illustrationEditFixture();
    const unprepared = structuredClone(manifest);
    unprepared.scenes[0]!.captions = [];
    expect(() =>
      replaceSceneIllustration(unprepared, request, "next", image),
    ).toThrow();
    expect(() =>
      replaceSceneIllustration(
        manifest,
        { ...request, assetId: audio.id, sha256: audio.sha256 },
        "next",
        audio,
      ),
    ).toThrow();
  });
});
