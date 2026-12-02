"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  onSaved: (manifestId: string, restoreFocus: boolean) => Promise<void>;
  onEditingChange: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [cues, setCues] = useState<Caption[]>(entry.captions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const focusRequest = useRef<
    { target: "open" | "edit" } | { target: "cue"; id: string } | null
  >(null);
  const saveFocus = useRef(false);
  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    focusRequest.current = null;
    if (request.target === "edit") {
      editButton.current?.focus();
      return;
    }
    const inputs = Array.from(
      fields.current?.querySelectorAll<HTMLTextAreaElement>(
        "textarea[data-cue-id]",
      ) ?? [],
    );
    const target =
      request.target === "cue"
        ? inputs.find((element) => element.dataset.cueId === request.id)
        : inputs[0];
    (target ?? fields.current)?.focus();
  }, [editing, cues]);
  useLayoutEffect(() => {
    if (busy || !error || !saveFocus.current) return;
    saveFocus.current = false;
    if (document.activeElement === document.body) errorRef.current?.focus();
  }, [busy, error]);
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
  function replaceCues(next: Caption[] | undefined, id: string | undefined) {
    if (!next) return;
    focusRequest.current = id ? { target: "cue", id } : { target: "open" };
    setCues(next);
  }
  async function save(trigger: HTMLButtonElement) {
    if (lock.current || !valid || saved) return;
    saveFocus.current = document.activeElement === trigger;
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
      const restoreFocus =
        saveFocus.current &&
        (document.activeElement === trigger ||
          document.activeElement === document.body);
      setSaved(true);
      await onSaved(result.manifest.id, restoreFocus);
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
        ref={editButton}
        onClick={() => {
          focusRequest.current = { target: "open" };
          setEditing(true);
        }}
      >
        Edit subtitles only
      </button>
    );
  return (
    <fieldset
      ref={fields}
      tabIndex={-1}
      className="editor-fieldset"
      disabled={busy || saved}
    >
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
              data-cue-id={cue.id}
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
              onClick={() => {
                const next = splitCaption(cues, i, fps);
                replaceCues(next, next?.[i + 1]?.id);
              }}
            >
              Split cue
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={cues.length <= 1}
              onClick={() => {
                const next = removeCaption(cues, i);
                replaceCues(next, next?.[Math.min(i, next.length - 1)]?.id);
              }}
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
          if (addition) {
            const added = addition.find(
              (cue) => !cues.some((previous) => previous.id === cue.id),
            );
            replaceCues(addition, added?.id);
          }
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
        <p ref={errorRef} tabIndex={-1} role="alert" className="notice error">
          {error} Refresh media status before retrying if the snapshot changed.
        </p>
      )}
      <div className="generation-actions">
        <button
          type="button"
          className="button primary"
          disabled={!valid || busy || saved}
          onClick={(event) => void save(event.currentTarget)}
        >
          {saved ? "Subtitles saved" : busy ? "Saving…" : "Save subtitles only"}
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            focusRequest.current = { target: "edit" };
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
