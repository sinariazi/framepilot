"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  replaceSceneCaptions,
  ObjectDiagramPropsSchema,
  ObjectStatusSchema,
  MAX_CHOREOGRAPHY_CUES,
  supportsTechnicalDisconnect,
  type ChoreographyBinding,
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
  const [actions, setActions] = useState<ChoreographyBinding["cues"]>(
    entry.choreography?.cues ?? [],
  );
  const [reviewed, setReviewed] = useState(false);
  const diagram =
    entry.scene.type === "diagram" && "objectVersion" in entry.scene.props
      ? ObjectDiagramPropsSchema.parse(entry.scene.props)
      : undefined;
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
    ...(reviewed ? { choreographyCues: { cues: actions } } : {}),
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
  const addition =
    valid && !entry.illustratedMotion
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
        {entry.choreography
          ? "Edit subtitles and choreography"
          : "Edit subtitles only"}
      </button>
    );
  return (
    <fieldset
      ref={fields}
      tabIndex={-1}
      className="editor-fieldset"
      disabled={busy || saved}
    >
      <legend>
        {entry.choreography
          ? "Edit subtitles and choreography"
          : "Edit on-screen subtitles"}
      </legend>
      <p className="notice">
        {entry.choreography
          ? "These edits affect captions and resolved choreography, not the script or spoken audio. Creator cue selections are protected during regeneration."
          : entry.illustratedMotion
            ? "Illustrated actions are bound to these caption IDs and text. Timing edits recompile the motion; changing text or splitting cues requires media replanning. Regenerate media to rebuild the motion."
            : "These edits affect only on-screen text and timing, not the script or spoken audio. Regenerating this scene’s captions will replace these edits."}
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
              readOnly={Boolean(entry.illustratedMotion)}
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
              disabled={
                Boolean(entry.illustratedMotion) ||
                !valid ||
                !splitCaption(cues, i, fps)
              }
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
              disabled={Boolean(entry.illustratedMotion) || cues.length <= 1}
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
      {entry.choreography && diagram && (
        <div className="scene-narration">
          <h3>Narration choreography</h3>
          <p className="muted small">
            Actions are anchored to caption segments. Review the actions before
            changing caption text or splitting and deleting captions. Saving
            reviewed actions marks them as creator-owned.
          </p>
          {actions.map((action, index) => {
            const update = (next: ChoreographyBinding["cues"][number]) => {
              setReviewed(true);
              setActions((old) =>
                old.map((item, i) => (index === i ? next : item)),
              );
            };
            const anchors = {
              startCaptionId: action.startCaptionId,
              endCaptionId: action.endCaptionId,
            };
            return (
              <div key={index} className="form-grid">
                <label className="field">
                  Action {index + 1}
                  <select
                    value={action.type}
                    onChange={(event) => {
                      const type = event.target.value;
                      if (
                        type === "packet" ||
                        type === "draw" ||
                        type === "probe" ||
                        type === "disconnect"
                      ) {
                        const edge = diagram.edges[0];
                        if (edge)
                          update({
                            ...anchors,
                            type,
                            edge: edge.from + ":" + edge.to,
                          });
                      } else if (type === "state") {
                        update({
                          ...anchors,
                          type,
                          nodeId: diagram.nodes[0]!.id,
                          status: "neutral",
                        });
                      } else if (type === "move") {
                        update({
                          ...anchors,
                          type,
                          nodeId: diagram.nodes[0]!.id,
                          direction: "right",
                        });
                      } else if (
                        type === "enter" ||
                        type === "exit" ||
                        type === "highlight" ||
                        type === "pulse" ||
                        type === "reject"
                      ) {
                        update({
                          ...anchors,
                          type,
                          nodeId: diagram.nodes[0]!.id,
                        });
                      }
                    }}
                  >
                    {[
                      "enter",
                      "exit",
                      "highlight",
                      "pulse",
                      "move",
                      "draw",
                      ...(supportsTechnicalDisconnect(
                        entry.choreography?.continuity,
                      )
                        ? ["disconnect"]
                        : []),
                      "packet",
                      "probe",
                      "reject",
                      "state",
                    ].map((type) => (
                      <option
                        key={type}
                        value={type}
                        disabled={
                          !diagram.edges.length &&
                          (type === "draw" ||
                            type === "packet" ||
                            type === "probe" ||
                            type === "disconnect")
                        }
                      >
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Target
                  {"edge" in action ? (
                    <select
                      value={action.edge}
                      onChange={(e) =>
                        update({ ...action, edge: e.target.value })
                      }
                    >
                      {diagram.edges.map((edge) => (
                        <option
                          key={edge.from + ":" + edge.to}
                          value={edge.from + ":" + edge.to}
                        >
                          {
                            diagram.nodes.find((node) => node.id === edge.from)
                              ?.label
                          }{" "}
                          →{" "}
                          {
                            diagram.nodes.find((node) => node.id === edge.to)
                              ?.label
                          }
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={action.nodeId}
                      onChange={(e) =>
                        update({ ...action, nodeId: e.target.value })
                      }
                    >
                      {diagram.nodes.map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.label}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
                {action.type === "state" && (
                  <label className="field">
                    Status
                    <select
                      value={action.status}
                      onChange={(e) => {
                        const status = ObjectStatusSchema.safeParse(
                          e.target.value,
                        );
                        if (status.success)
                          update({ ...action, status: status.data });
                      }}
                    >
                      {ObjectStatusSchema.options.map((status) => (
                        <option key={status}>{status}</option>
                      ))}
                    </select>
                  </label>
                )}
                {action.type === "move" && (
                  <label className="field">
                    Direction
                    <select
                      value={action.direction}
                      onChange={(e) => {
                        const direction = e.target.value;
                        if (
                          direction === "left" ||
                          direction === "right" ||
                          direction === "up" ||
                          direction === "down"
                        )
                          update({ ...action, direction });
                      }}
                    >
                      {["left", "right", "up", "down"].map((direction) => (
                        <option key={direction}>{direction}</option>
                      ))}
                    </select>
                  </label>
                )}
                {(["startCaptionId", "endCaptionId"] as const).map((field) => (
                  <label key={field} className="field">
                    {field === "startCaptionId"
                      ? "Start caption"
                      : "End caption"}
                    <select
                      value={action[field]}
                      onChange={(e) =>
                        update({ ...action, [field]: e.target.value })
                      }
                    >
                      {!cues.some((cue) => cue.id === action[field]) && (
                        <option value={action[field]} disabled>
                          Missing caption — choose replacement
                        </option>
                      )}
                      {cues.map((cue, i) => (
                        <option key={cue.id} value={cue.id}>
                          {i + 1}: {cue.text}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button
                  type="button"
                  className="button secondary"
                  disabled={actions.length <= 1}
                  onClick={() => {
                    setReviewed(true);
                    setActions((old) => old.filter((_, i) => i !== index));
                  }}
                >
                  Remove action
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="button secondary"
            disabled={actions.length >= MAX_CHOREOGRAPHY_CUES || !cues.length}
            onClick={() => {
              setReviewed(true);
              setActions((old) => [
                ...old,
                {
                  type: "highlight",
                  nodeId: diagram.nodes[0]!.id,
                  startCaptionId: cues.at(-1)!.id,
                  endCaptionId: cues.at(-1)!.id,
                },
              ]);
            }}
          >
            Add action
          </button>
          <label className="field">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => {
                setReviewed(e.target.checked);
                if (!e.target.checked)
                  setActions(entry.choreography?.cues ?? []);
              }}
            />
            Apply reviewed choreography
          </label>
        </div>
      )}
      {!valid && (
        <p role="alert" className="notice error">
          Invalid caption or choreography cues. Check duration, ordering,
          anchors and overlaps.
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
          {saved
            ? "Subtitles saved"
            : busy
              ? "Saving…"
              : entry.choreography
                ? "Save subtitles and choreography"
                : "Save subtitles only"}
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            focusRequest.current = { target: "edit" };
            setCues(entry.captions);
            setActions(entry.choreography?.cues ?? []);
            setReviewed(false);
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
