"use client";
import { useEffect, useRef, useState } from "react";
import { resolveSceneId } from "../../../lib/workspace-scene";
import {
  MediaRegenerationResponseSchema,
  SubmitJobResponseSchema,
  type MediaRegenerationResponse,
  type VideoManifest,
} from "@framepilot/schemas";
import {
  apiRequest,
  cancelGeneration,
  errorMessage,
} from "../../../lib/studio-client";

export function MediaRegeneration({
  manifest,
  onRefresh,
  selectedSceneId,
  onSelectScene,
  captionEditing,
  onLockedChange,
}: {
  manifest: VideoManifest;
  onRefresh: () => Promise<void>;
  selectedSceneId: string | undefined;
  onSelectScene: (id: string | undefined) => void;
  captionEditing: boolean;
  onLockedChange: (locked: boolean) => void;
}) {
  const sceneId =
    resolveSceneId(
      manifest.scenes.map((entry) => entry.scene),
      selectedSceneId,
    ) ?? "";
  const [result, setResult] = useState<MediaRegenerationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const lock = useRef(false);
  const active =
    result?.job.status === "queued" || result?.job.status === "running";
  const route = "revisions/" + manifest.revisionId + "/media-regeneration";
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const value = await apiRequest(
          route,
          MediaRegenerationResponseSchema.nullable(),
          { signal: controller.signal },
        );
        if (controller.signal.aborted || lock.current) return;
        setResult(value);
        setLoading(false);
        if (value?.job.status === "queued" || value?.job.status === "running")
          timer = setTimeout(() => void poll(), 1000);
      } catch (error) {
        if (controller.signal.aborted) return;
        setError(errorMessage(error));
        setLoading(true);
        timer = setTimeout(() => void poll(), 3000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [route, busy, refresh]);
  async function act(mode: "captions" | "narration" | "cancel") {
    if (lock.current || loading || captionEditing) return;
    if (
      mode !== "cancel" &&
      !window.confirm(
        mode === "captions"
          ? "Replace subtitles for this scene using its existing audio? Manual subtitle edits in this scene will be lost. Audio and other scenes remain unchanged."
          : "Recreate this scene’s voice audio from the locked approved script, then replace its subtitles? Edited subtitles are not used as speech input. Other scenes retain their media.",
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (mode === "cancel" && result) await cancelGeneration(result.job.id);
      else if (mode !== "cancel")
        await apiRequest(route, SubmitJobResponseSchema, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedManifestId: manifest.id,
            sceneId,
            mode,
          }),
        });
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(true);
      lock.current = false;
      setBusy(false);
      setRefresh((n) => n + 1);
    }
  }
  const stale =
    result?.job.status === "completed" &&
    result.request.expectedManifestId === manifest.id;
  useEffect(() => {
    onLockedChange(loading || busy || active || stale);
  }, [loading, busy, active, stale, onLockedChange]);
  return (
    <div className="generation-status">
      <h3>Recreate generated media</h3>
      <p className="notice">
        Need to change spoken words? Edit the script in a new revision from the
        Script stage. Neither regeneration action uses manually edited subtitles
        as speech input.
      </p>
      <p className="muted small">
        Re-align subtitles: keep the existing audio and replace subtitles.
        Recreate voice and subtitles: read the locked script with the original
        voice and speed, then replace subtitles. Only the selected scene is
        regenerated.
      </p>
      <label className="field">
        Scene
        <select
          value={sceneId}
          disabled={busy || active || loading || captionEditing}
          onChange={(e) => onSelectScene(e.target.value)}
        >
          {manifest.scenes.map((entry, i) => (
            <option key={entry.scene.id} value={entry.scene.id}>
              Scene {i + 1} · {entry.scene.id}
            </option>
          ))}
        </select>
      </label>
      <div className="scene-narration">
        <p className="eyebrow">Source script for selected scene (read-only)</p>
        <p className="wrap-text">
          {
            manifest.scenes.find((entry) => entry.scene.id === sceneId)?.scene
              .narration
          }
        </p>
      </div>
      <div className="generation-actions">
        <button
          type="button"
          className="button secondary"
          disabled={captionEditing || busy || active || loading || stale}
          onClick={() => void act("captions")}
        >
          Re-align subtitles (keep audio)
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={captionEditing || busy || active || loading || stale}
          onClick={() => void act("narration")}
        >
          Recreate voice and subtitles
        </button>
        {active && (
          <button
            type="button"
            className="button secondary"
            disabled={
              captionEditing ||
              busy ||
              loading ||
              !!result?.job.cancelRequestedAt
            }
            onClick={() => void act("cancel")}
          >
            Cancel regeneration
          </button>
        )}
        <button
          type="button"
          className="button secondary"
          disabled={captionEditing || busy}
          onClick={() => {
            setRefresh((n) => n + 1);
            void onRefresh();
          }}
        >
          Refresh media
        </button>
      </div>
      {result && (
        <p role="status">
          {result.request.sceneId} ·{" "}
          {result.request.mode === "captions"
            ? "Subtitle alignment"
            : "Voice and subtitle generation"}{" "}
          · {result.job.status} · {result.job.progress}%{" "}
          {result.job.errorCode ?? ""}
        </p>
      )}
      {stale && (
        <p role="status">
          Regeneration completed. Refresh media to load the new snapshot.
        </p>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
    </div>
  );
}
