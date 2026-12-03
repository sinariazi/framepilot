import {
  IdSchema,
  VideoManifestSchema,
  type VideoManifest,
} from "@framepilot/schemas";
import { COMPONENT_VERSION } from "./contracts.ts";

export const ILLUSTRATED_COMPOSITION_ID = "FramePilotIllustrated";

export function illustrationFileName(assetId: string) {
  return "illustrations/" + IdSchema.parse(assetId) + ".png";
}

// The frozen digest is part of the local preview URL, never an arbitrary URL.
export function previewIllustrationPath(assetId: string, sha256: string) {
  const id = IdSchema.parse(assetId);
  if (!/^[a-f0-9]{64}$/.test(sha256))
    throw new Error("Invalid illustration digest.");
  return "/api/v1/assets/" + id + "/illustration/" + sha256;
}

// Separate silent qualification gate; existing production gates remain closed.
export function validateIllustratedManifest(value: unknown): VideoManifest {
  const manifest = VideoManifestSchema.parse(value);
  if (manifest.componentVersion !== COMPONENT_VERSION)
    throw new Error("Unsupported component version.");
  const used = new Set<string>();
  for (const entry of manifest.scenes) {
    if (entry.audioAssetId !== undefined || entry.captions.length)
      throw new Error(
        "Illustration qualification supports silent scenes only.",
      );
    if (entry.illustration) {
      used.add(entry.illustration.assetId);
    } else if (entry.assetIds.length) {
      throw new Error("Unsupported unbound scene assets.");
    }
  }
  if (
    used.size !== manifest.assets.length ||
    manifest.assets.some((asset) => !used.has(asset.id))
  )
    throw new Error("Unexpected unused asset.");
  return manifest;
}

export function illustratedMetadata(input: unknown) {
  const manifest = validateIllustratedManifest(input);
  return {
    width: manifest.format.width,
    height: manifest.format.height,
    fps: manifest.format.fps,
    durationInFrames: manifest.durationInFrames,
    props: { manifest },
  };
}

export function illustrationLayout(
  width: number,
  height: number,
  imageWidth: number,
  imageHeight: number,
) {
  const padding = Math.round(Math.min(width, height) * 0.08);
  const header = Math.round(height * 0.16);
  const footer = Math.round(height * 0.12);
  const roomWidth = width - 2 * padding;
  const roomHeight = height - 2 * padding - header - footer;
  const scale = Math.min(roomWidth / imageWidth, roomHeight / imageHeight);
  const w = Math.round(imageWidth * scale);
  const h = Math.round(imageHeight * scale);
  return {
    left: Math.round((width - w) / 2),
    top: padding + header + Math.round((roomHeight - h) / 2),
    width: w,
    height: h,
    padding,
    header,
    footer,
  };
}
