import {
  DEFAULT_NARRATION_SETTINGS,
  type RevisionDetailResponse,
  type VideoManifest,
} from "@framepilot/schemas";
import { matchesMediaManifest } from "./media-state";
import { durationReview } from "./duration-review";

export function compareMeasuredRevisions(
  parent: RevisionDetailResponse,
  before: VideoManifest,
  current: RevisionDetailResponse,
  after: VideoManifest,
) {
  if (
    current.sourceRevisionId !== parent.revision.id ||
    current.revision.projectId !== parent.revision.projectId ||
    before.id === after.id ||
    !matchesMediaManifest(parent, before) ||
    !matchesMediaManifest(current, after)
  )
    return null;
  const target = current.revision.brief.targetDurationSec;
  const previous = durationReview(
    parent.revision.brief.targetDurationSec,
    before,
  );
  const measured = durationReview(target, after);
  const oldSettings = parent.narrationSettings ?? DEFAULT_NARRATION_SETTINGS;
  const newSettings = current.narrationSettings ?? DEFAULT_NARRATION_SETTINGS;
  const sameSettings =
    oldSettings.voiceId === newSettings.voiceId &&
    oldSettings.speed === newSettings.speed;
  const comparable =
    previous.targetSec === target &&
    sameSettings &&
    parent.revision.brief.language === current.revision.brief.language &&
    before.format.fps === after.format.fps;
  const scenes = after.scenes.map((entry) => {
    const original = before.scenes.find(
      (item) => item.scene.id === entry.scene.id,
    );
    const unchangedNarration =
      !!original && original.scene.narration === entry.scene.narration;
    const sameAudio =
      !!original?.audioAssetId && original.audioAssetId === entry.audioAssetId;
    const sameCaptions =
      !!original &&
      JSON.stringify(original.captions) === JSON.stringify(entry.captions);
    return {
      sceneId: entry.scene.id,
      existed: !!original,
      unchangedNarration,
      sameAudio,
      sameCaptions,
      beforeAudioSec:
        original?.audioDurationMs === undefined
          ? null
          : original.audioDurationMs / 1000,
      afterAudioSec: (entry.audioDurationMs ?? 0) / 1000,
    };
  });
  const unchanged = scenes.filter((scene) => scene.unchangedNarration);
  const improvementSec =
    Math.abs(previous.deltaSec) - Math.abs(measured.deltaSec);
  return {
    before: previous,
    after: measured,
    comparable,
    sameSettings,
    improvementSec: comparable ? improvementSec : null,
    unchangedScenes: unchanged.length,
    reusedAudio: unchanged.filter((scene) => scene.sameAudio).length,
    identicalCaptions: unchanged.filter(
      (scene) => scene.sameAudio && scene.sameCaptions,
    ).length,
    removedScenes: before.scenes.filter(
      (entry) => !after.scenes.some((item) => item.scene.id === entry.scene.id),
    ).length,
    scenes,
  };
}
