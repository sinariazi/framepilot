"use client";
import { useEffect, useState } from "react";
import type {
  RevisionDetailResponse,
  VideoManifest,
} from "@framepilot/schemas";
import {
  getRevision,
  getFrozenManifest,
  errorMessage,
} from "../../../lib/studio-client";
import { compareMeasuredRevisions } from "../../../lib/duration-comparison";

export function DurationComparison({
  state,
  manifest,
}: {
  state: RevisionDetailResponse;
  manifest: VideoManifest;
}) {
  const sourceId = state.sourceRevisionId;
  const [source, setSource] = useState<{
    parent?: RevisionDetailResponse;
    before?: VideoManifest;
    error?: string;
  } | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!sourceId) return;
    const controller = new AbortController();
    async function load(id: string) {
      try {
        const parent = await getRevision(id, controller.signal);
        if (controller.signal.aborted) return;
        if (!parent.manifestId || parent.media?.status !== "completed") {
          setSource({ parent });
          return;
        }
        const result = await getFrozenManifest(id, controller.signal);
        if (!controller.signal.aborted)
          setSource({ parent, before: result.manifest });
      } catch (error) {
        if (!controller.signal.aborted)
          setSource({ error: errorMessage(error) });
      }
    }
    void load(sourceId);
    return () => controller.abort();
  }, [sourceId, refresh]);
  const comparison =
    source?.parent && source.before
      ? compareMeasuredRevisions(source.parent, source.before, state, manifest)
      : null;
  return (
    <div className="proposal-panel" aria-label="Measured revision comparison">
      <div className="section-heading">
        <h3>Measured revision comparison</h3>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setSource(null);
            setRefresh((n) => n + 1);
          }}
        >
          Refresh comparison
        </button>
      </div>
      {!source ? (
        <p role="status">Loading measured parent…</p>
      ) : source.error ? (
        <p role="alert" className="notice error">
          {source.error}
        </p>
      ) : !comparison ? (
        <p className="muted small">
          No matching prepared parent snapshot is available.
        </p>
      ) : (
        <>
          <p className="muted small">
            Current prepared snapshot of parent revision{" "}
            {source.parent?.revision.revisionNumber} compared with this
            revision. Parent manifest {source.before?.id}.
          </p>
          <dl className="detail-list small">
            <div>
              <dt>Parent timeline / target</dt>
              <dd>
                {comparison.before.timelineSec.toFixed(2)} /{" "}
                {comparison.before.targetSec}s
              </dd>
            </div>
            <div>
              <dt>Current timeline / target</dt>
              <dd>
                {comparison.after.timelineSec.toFixed(2)} /{" "}
                {comparison.after.targetSec}s
              </dd>
            </div>
            <div>
              <dt>Absolute deviation</dt>
              <dd>
                {Math.abs(comparison.before.deltaSec).toFixed(2)} →{" "}
                {Math.abs(comparison.after.deltaSec).toFixed(2)} s
              </dd>
            </div>
            <div>
              <dt>Unchanged narration scenes retaining audio ID</dt>
              <dd>
                {comparison.reusedAudio}/{comparison.unchangedScenes}
              </dd>
            </div>
            <div>
              <dt>
                Unchanged narration scenes retaining audio and identical cues
              </dt>
              <dd>
                {comparison.identicalCaptions}/{comparison.unchangedScenes}
              </dd>
            </div>
          </dl>
          {!comparison.comparable ? (
            <p className="notice small">
              Target, language, frame rate or narration settings differ. This is
              not a like-for-like duration comparison.
            </p>
          ) : (
            <p role="status">
              {comparison.improvementSec! > 0
                ? "Closer to target by " +
                  comparison.improvementSec!.toFixed(2) +
                  " s."
                : comparison.improvementSec! < 0
                  ? "Further from target by " +
                    Math.abs(comparison.improvementSec!).toFixed(2) +
                    " s."
                  : "Absolute deviation unchanged."}{" "}
              {comparison.after.status === "within"
                ? "Within tolerance."
                : "Outside tolerance."}
            </p>
          )}
          <details>
            <summary>Scene evidence</summary>
            <ul className="scene-list">
              {comparison.scenes.map((entry, index) => (
                <li key={entry.sceneId} className="scene-card">
                  <strong>
                    Scene {index + 1} · {entry.sceneId}
                  </strong>
                  <p className="small">
                    {!entry.existed
                      ? "New scene"
                      : entry.unchangedNarration
                        ? "Narration unchanged"
                        : "Narration changed"}{" "}
                    ·{" "}
                    {entry.beforeAudioSec === null
                      ? "—"
                      : entry.beforeAudioSec.toFixed(2) + "s"}{" "}
                    → {entry.afterAudioSec.toFixed(2)}s
                  </p>
                  <p className="muted small">
                    {entry.sameAudio
                      ? "Same audio asset"
                      : "Different audio asset"}{" "}
                    ·{" "}
                    {entry.sameCaptions
                      ? "Identical caption cues"
                      : "Different caption cues"}
                  </p>
                </li>
              ))}
            </ul>
            {comparison.removedScenes > 0 && (
              <p>{comparison.removedScenes} parent scenes removed.</p>
            )}
          </details>
          <p className="muted small">
            Asset identity and cue equality are observed snapshot evidence, not
            cache-hit counters. A cache miss can occur after provider changes or
            invalid records; worker media.cache events report actual hits.
            Another correction requires a new explicit draft and newly measured
            media.
          </p>
        </>
      )}
    </div>
  );
}
