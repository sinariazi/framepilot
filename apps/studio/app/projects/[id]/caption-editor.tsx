"use client";

import { useEffect, useRef, useState } from "react";
import {
  replaceSceneCaptions,
  FrozenManifestResponseSchema,
  type Caption,
  type ResolvedScene,
  type VideoManifest,
} from "@framepilot/schemas";
import { apiRequest, errorMessage } from "../../../lib/studio-client";
import {
  addCaption,
  removeCaption,
  splitCaption,
} from "../../../lib/caption-operations";

export function CaptionEditor({
  manifest,
  entry,
  onSaved,
  onEditingChange,
}: {
  manifest: VideoManifest;
  entry: ResolvedScene;
  onSaved: () => Promise<void>;
  onEditingChange: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [cues, setCues] = useState<Caption[]>(entry.captions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const protectedEdit = (editing && !saved) || busy;
  useEffect(() => {
    onEditingChange(protectedEdit);
  }, [protectedEdit, onEditingChange]);
  useEffect(() => () => onEditingChange(false), [onEditingChange]);
  useEffect(() => {
    if (!protectedEdit) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardLink = (event: MouseEvent) => {
      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (link) {
        event.preventDefault();
        event.stopPropagation();
        window.alert("Save or discard subtitle edits before leaving.");
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLink, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guardLink, true);
    };
  }, [protectedEdit]);
  const input = {
    expectedManifestId: manifest.id,
    sceneId: entry.scene.id,
    captions: cues,
  };
  let valid = true;
  try {
    replaceSceneCaptions(
      manifest,
      input,
      manifest.id === "preview" ? "preview-2" : "preview",
    );
  } catch {
    valid = false;
  }
  function change(index: number, patch: Partial<Caption>) {
    setCues((old) =>
      old.map((cue, i) => (i === index ? { ...cue, ...patch } : cue)),
    );
  }
  const fps = manifest.format.fps;
  const addition = valid
    ? addCaption(cues, entry.audioDurationMs ?? 0, fps)
    : undefined;
  async function save() {
    if (lock.current || !valid || saved) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest(
        "revisions/" + manifest.revisionId + "/captions",
        FrozenManifestResponseSchema,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (
        result.manifest.revisionId !== manifest.revisionId ||
        result.manifest.id === manifest.id
      )
        throw Error("Unexpected caption snapshot.");
      setSaved(true);
      await onSaved();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!editing)
    return (
      <button
        className="button secondary"
        type="button"
        onClick={() => setEditing(true)}
      >
        Edit subtitles only
      </button>
    );
  return (
    <fieldset className="editor-fieldset" disabled={busy || saved}>
      <legend>Edit on-screen subtitles</legend>
      <p className="notice">
        These edits affect only on-screen text and timing, not the script or
        spoken audio. Regenerating this scene’s captions will replace these
        edits.
      </p>
      <p className="muted small">
        Times are milliseconds relative to narration. Maximum 120 characters per
        cue. Cues must not overlap or exceed {entry.audioDurationMs} ms.
      </p>
      {cues.map((cue, i) => (
        <div key={cue.id} className="scene-narration">
          <label className="field">
            Caption {i + 1}
            <textarea
              value={cue.text}
              maxLength={120}
              onChange={(e) => change(i, { text: e.target.value })}
            />
          </label>
          <div className="form-grid">
            <label className="field">
              Start (ms)
              <input
                type="number"
                min={0}
                max={entry.audioDurationMs}
                step={1}
                value={Number.isFinite(cue.startMs) ? cue.startMs : ""}
                onChange={(e) => change(i, { startMs: e.target.valueAsNumber })}
              />
            </label>
            <label className="field">
              End (ms)
              <input
                type="number"
                min={1}
                max={entry.audioDurationMs}
                step={1}
                value={Number.isFinite(cue.endMs) ? cue.endMs : ""}
                onChange={(e) => change(i, { endMs: e.target.valueAsNumber })}
              />
            </label>
          </div>
          <div className="generation-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!valid || !splitCaption(cues, i, fps)}
              onClick={() => setCues((old) => splitCaption(old, i, fps) ?? old)}
            >
              Split cue
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={cues.length <= 1}
              onClick={() => setCues((old) => removeCaption(old, i) ?? old)}
            >
              Delete cue
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={!addition}
        onClick={() => {
          if (addition) setCues(addition);
        }}
      >
        Add cue in gap
      </button>
      <p className="muted small">
        Splitting distributes words across an estimated time boundary; listen
        and adjust timing before saving. To add a cue, leave a gap in the audio
        timeline first.
      </p>
      {!valid && (
        <p role="alert" className="notice error">
          Invalid cue text or timing. Check duration, ordering and overlaps.
        </p>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error} Refresh media status before retrying if the snapshot changed.
        </p>
      )}
      <div className="generation-actions">
        <button
          type="button"
          className="button primary"
          disabled={!valid || busy || saved}
          onClick={() => void save()}
        >
          {saved ? "Subtitles saved" : busy ? "Saving…" : "Save subtitles only"}
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setCues(entry.captions);
            setEditing(false);
            setError("");
          }}
        >
          Discard edits
        </button>
      </div>
    </fieldset>
  );
}
