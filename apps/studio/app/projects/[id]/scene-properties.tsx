"use client";
import {
  COMPARISON_SYMBOLS,
  BUNDLED_ARTWORK_IDS,
  ACTOR_ARTWORK_CATALOG,
  ACTOR_ARTWORK_ROLES,
  actorArtworkSelection,
  artworkSelection,
  WHITEBOARD_SYMBOLS,
  FIGURE_ACTIONS,
  FIGURE_ACTION_POSES,
  ILLUSTRATED_ASSET_KINDS_V1,
  ILLUSTRATED_LAYOUTS_V1,
  type IllustratedAssetKindV1,
  type IllustratedAssetAppearanceV1,
  LIMITS,
  type Scene,
} from "@framepilot/schemas";
import { convertDiagram } from "../../../lib/diagram-editor.ts";
import { SemanticDiagramEditor } from "./semantic-diagram-editor.tsx";

function TextField({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
}) {
  return (
    <label className="field">
      {label}
      <input
        value={value}
        maxLength={max}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
}) {
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((item) => (
          <option key={item} value={item}>
            {item.replaceAll("-", " ")}
          </option>
        ))}
      </select>
    </label>
  );
}
export function SceneProperties({
  scene,
  onChange,
}: {
  scene: Scene;
  onChange: (scene: Scene) => void;
}) {
  switch (scene.type) {
    case "typography": {
      const p = scene.props;
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      return (
        <>
          <TextField
            label="Headline"
            value={p.headline}
            max={140}
            onChange={(headline) => update({ headline })}
          />
          <TextField
            label="Subheadline (optional)"
            value={p.subheadline ?? ""}
            max={200}
            onChange={(subheadline) =>
              update({ subheadline: subheadline || undefined })
            }
          />
          <Choice
            label="Animation"
            value={p.animation}
            options={["fade-up", "typewriter", "scale-in"]}
            onChange={(animation) => update({ animation })}
          />
        </>
      );
    }
    case "stick-figure": {
      const p = scene.props;
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      return (
        <>
          <div className="form-grid">
            <Choice
              label="Character"
              value={p.character}
              options={["person", "guide"]}
              onChange={(character) => update({ character })}
            />
            <Choice
              label="Character action"
              value={p.action ?? "none"}
              options={["none", ...FIGURE_ACTIONS] as const}
              onChange={(action) =>
                update(
                  action === "none"
                    ? { action: undefined, presentation: undefined }
                    : {
                        action,
                        presentation:
                          action === "presenting" ? p.presentation : undefined,
                        pose: FIGURE_ACTION_POSES[action],
                        animation: "idle",
                      },
                )
              }
            />
            <Choice
              label="Pose"
              value={p.pose}
              options={[
                "standing",
                "sitting",
                "thinking",
                "pointing",
                "walking",
              ]}
              onChange={(pose) =>
                update({ pose, action: undefined, presentation: undefined })
              }
            />
            <Choice
              label="Emotion"
              value={p.emotion}
              options={["neutral", "happy", "sad", "confused", "determined"]}
              onChange={(emotion) => update({ emotion })}
            />
            <Choice
              label="Animation"
              value={p.animation}
              options={
                p.action
                  ? ["idle", "appear"]
                  : ["idle", "walk", "gesture", "appear"]
              }
              onChange={(animation) => update({ animation })}
            />
          </div>
          <TextField
            label="Label (optional)"
            value={p.label ?? ""}
            max={80}
            onChange={(label) => update({ label: label || undefined })}
          />
          {p.action === "presenting" && (
            <>
              <label className="field">
                <input
                  type="checkbox"
                  checked={p.presentation !== undefined}
                  onChange={(event) =>
                    update({
                      presentation: event.target.checked
                        ? { title: "Key idea", points: ["First point"] }
                        : undefined,
                    })
                  }
                />
                Presentation board
              </label>
              {p.presentation && (
                <>
                  <TextField
                    label="Board title"
                    value={p.presentation.title}
                    max={80}
                    onChange={(title) =>
                      update({ presentation: { ...p.presentation!, title } })
                    }
                  />
                  {p.presentation.points.map((point, index) => (
                    <div className="editor-row" key={index}>
                      <TextField
                        label={"Board point " + (index + 1)}
                        value={point}
                        max={64}
                        onChange={(value) =>
                          update({
                            presentation: {
                              ...p.presentation!,
                              points: p.presentation!.points.map((item, i) =>
                                i === index ? value : item,
                              ),
                            },
                          })
                        }
                      />
                      <button
                        type="button"
                        disabled={p.presentation!.points.length === 1}
                        onClick={() =>
                          update({
                            presentation: {
                              ...p.presentation!,
                              points: p.presentation!.points.filter(
                                (_, i) => i !== index,
                              ),
                            },
                          })
                        }
                      >
                        Remove point
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={p.presentation.points.length === 3}
                    onClick={() =>
                      update({
                        presentation: {
                          ...p.presentation!,
                          points: [...p.presentation!.points, "New point"],
                        },
                      })
                    }
                  >
                    Add point
                  </button>
                </>
              )}
            </>
          )}
        </>
      );
    }
    case "diagram": {
      const p = scene.props;
      if ("objectVersion" in p) {
        return (
          <>
            <SemanticDiagramEditor
              key={scene.id}
              diagram={p}
              onChange={(props) => onChange({ ...scene, props })}
            />
            {scene.actorArtwork?.version === 2 &&
              scene.conceptualDetail?.kind === "state-sequence-v1" && (
                <Choice
                  label="State presentation"
                  value={scene.conceptualDetail.presentation ?? "table"}
                  options={["table", "layered-actors-v1", "mechanism-board-v1"]}
                  onChange={(value) => {
                    if (scene.conceptualDetail?.kind !== "state-sequence-v1")
                      return;
                    const detail = { ...scene.conceptualDetail };
                    if (
                      value === "layered-actors-v1" ||
                      value === "mechanism-board-v1"
                    )
                      detail.presentation = value;
                    else delete detail.presentation;
                    if (value !== "mechanism-board-v1") {
                      delete detail.continuity;
                      delete detail.mechanism;
                      delete detail.direction;
                    }
                    onChange({ ...scene, conceptualDetail: detail });
                  }}
                />
              )}
            {scene.conceptualDetail?.kind === "state-sequence-v1" &&
              scene.conceptualDetail.mechanism && (
                <p className="small">
                  Connected mechanism · authored link modes, packets and
                  illustrative occupancy are preserved.
                  {scene.conceptualDetail.mechanism.composition &&
                    " Open composition and explicit phase focus are preserved."}
                  {scene.conceptualDetail.mechanism.composition?.layout ===
                    "adaptive-open" &&
                    " Adaptive layout and measured camera groups are preserved."}{" "}
                  Edit the authored storyboard to change phase bindings.
                </p>
              )}
            {(scene.conceptualDetail?.kind === "flow-v2" ||
              scene.conceptualDetail?.kind === "state-sequence-v1" ||
              scene.conceptualDetail?.kind === "comparison-v2") &&
              scene.conceptualDetail.motion === "action-only-v1" && (
                <p>
                  Action-only motion: stable framing and artwork scale; measured
                  transfers, state changes and highlights remain active. Edit
                  the authored storyboard to change this policy.
                </p>
              )}
            {scene.actorArtwork?.version === 2 &&
              (scene.conceptualDetail?.kind === "flow-v2" ||
                (scene.conceptualDetail?.kind === "state-sequence-v1" &&
                  scene.conceptualDetail.presentation ===
                    "mechanism-board-v1")) && (
                <Choice
                  label="Shot direction"
                  value={scene.conceptualDetail.direction ?? "standard"}
                  options={["standard", "guided-v1"]}
                  onChange={(value) => {
                    const existing = scene.conceptualDetail;
                    if (
                      existing?.kind !== "flow-v2" &&
                      existing?.kind !== "state-sequence-v1"
                    )
                      return;
                    const detail = { ...existing };
                    if (value === "guided-v1") detail.direction = value;
                    else {
                      delete detail.direction;
                      if (detail.kind === "flow-v2") {
                        delete detail.framing;
                        delete detail.initialActorIds;
                      }
                    }
                    onChange({ ...scene, conceptualDetail: detail });
                  }}
                />
              )}
            {scene.conceptualDetail?.kind === "flow-v2" &&
              scene.conceptualDetail.initialActorIds && (
                <p className="small">
                  Opening actors:{" "}
                  {scene.conceptualDetail.initialActorIds
                    .map(
                      (id) =>
                        p.nodes.find((node) => node.id === id)?.label ?? id,
                    )
                    .join(", ")}
                  . Token timing remains independent. Edit the authored
                  storyboard to change the opening actor selection.
                </p>
              )}
            {scene.actorArtwork?.version === 2 &&
              scene.conceptualDetail?.kind === "flow-v2" &&
              scene.conceptualDetail.direction === "guided-v1" && (
                <Choice
                  label="Actor framing"
                  value={scene.conceptualDetail.framing ?? "standard"}
                  options={["standard", "foreground-v1"]}
                  onChange={(value) => {
                    const existing = scene.conceptualDetail;
                    if (existing?.kind !== "flow-v2") return;
                    const detail = { ...existing };
                    if (value === "foreground-v1") detail.framing = value;
                    else delete detail.framing;
                    onChange({ ...scene, conceptualDetail: detail });
                  }}
                />
              )}
            {scene.actorArtwork?.version === 2 &&
              scene.conceptualDetail?.kind === "comparison-v2" &&
              scene.conceptualDetail.presentation === "integrated-v1" && (
                <Choice
                  label="Instructional framing"
                  value={scene.conceptualDetail.framing ?? "standard"}
                  options={["standard", "open-focus-v1", "foreground-v1"]}
                  onChange={(value) => {
                    const existing = scene.conceptualDetail;
                    if (existing?.kind !== "comparison-v2") return;
                    const detail = { ...existing };
                    if (value === "standard") delete detail.framing;
                    else detail.framing = value;
                    onChange({ ...scene, conceptualDetail: detail });
                  }}
                />
              )}
            {scene.conceptualDetail?.kind === "comparison-v2" &&
              scene.conceptualDetail.presentation === "integrated-v1" && (
                <p className="small">
                  Integrated evidence presentation · authored actor focus and
                  directed transfers are preserved.
                  {scene.conceptualDetail.framing === "open-focus-v1" &&
                    " Open focus framing is preserved."}{" "}
                  Edit the authored storyboard to change phase bindings.
                </p>
              )}
            {scene.actorArtwork?.version === 2 &&
              scene.conceptualDetail?.kind === "comparison-v2" &&
              scene.conceptualDetail.presentation !== "integrated-v1" &&
              scene.conceptualDetail.phases.every(
                (phase) =>
                  phase.panels.length === 1 &&
                  phase.panels.every(
                    (panel) =>
                      panel.type === "statement" ||
                      (panel.type === "code" &&
                        panel.lines.every((line) =>
                          /^[ -~]{0,34}$/.test(line),
                        )),
                  ),
              ) && (
                <Choice
                  label="Evidence presentation"
                  value={scene.conceptualDetail.presentation ?? "standard"}
                  options={["standard", "instructional-v1"]}
                  onChange={(value) => {
                    if (scene.conceptualDetail?.kind !== "comparison-v2")
                      return;
                    const detail = { ...scene.conceptualDetail };
                    if (value === "instructional-v1")
                      detail.presentation = value;
                    else delete detail.presentation;
                    onChange({ ...scene, conceptualDetail: detail });
                  }}
                />
              )}
            {scene.conceptualDetail?.kind === "comparison-v2" &&
              scene.conceptualDetail.phases.some((phase) =>
                phase.panels.some((panel) => panel.type === "unit-stack-v1"),
              ) && (
                <p className="small">
                  Progressive unit comparison · authored quantities and
                  provenance are retained with the storyboard.
                </p>
              )}
            {scene.actorArtwork && (
              <>
                <h4>Actor artwork</h4>
                <p className="small">
                  Pinned artwork belongs to the graph actor. Changes must
                  preserve its semantic role and illustration family.
                </p>
                {scene.actorArtwork.nodes.map((binding) => {
                  const node = p.nodes.find((n) => n.id === binding.nodeId);
                  const style = ACTOR_ARTWORK_CATALOG.find(
                    (a) => a.id === binding.assetId,
                  )?.style;
                  const options = ACTOR_ARTWORK_CATALOG.filter(
                    (a) =>
                      a.style === style &&
                      node &&
                      ACTOR_ARTWORK_ROLES[a.id]?.includes(node.kind),
                  ).map((a) => a.id);
                  return (
                    <div key={binding.nodeId}>
                      <Choice
                        label={node?.label ?? binding.nodeId}
                        value={binding.assetId}
                        options={Array.from(
                          new Set([binding.assetId, ...options]),
                        )}
                        onChange={(assetId) =>
                          onChange({
                            ...scene,
                            actorArtwork: {
                              ...scene.actorArtwork!,
                              nodes: scene.actorArtwork!.nodes.map((item) =>
                                item.nodeId === binding.nodeId
                                  ? actorArtworkSelection(item.nodeId, assetId)
                                  : item,
                              ),
                            },
                          })
                        }
                      />
                      <p className="small">Source SHA-256: {binding.sha256}</p>
                    </div>
                  );
                })}
              </>
            )}
          </>
        );
      }
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      const converted = convertDiagram(p);
      const candidates = p.nodes.flatMap((from) =>
        p.nodes
          .filter(
            (to) =>
              to.id !== from.id &&
              !p.edges.some(
                (edge) => edge.from === from.id && edge.to === to.id,
              ),
          )
          .map((to) => ({ from: from.id, to: to.id })),
      );
      return (
        <>
          <button
            type="button"
            className="button secondary"
            disabled={!converted.success}
            onClick={() => {
              if (
                converted.success &&
                window.confirm(
                  "Convert this draft to semantic objects? Radial layout becomes horizontal. Labels, IDs and connections are retained.",
                )
              )
                onChange({ ...scene, props: converted.data });
            }}
          >
            Convert to semantic diagram
          </button>
          {!converted.success && (
            <p className="small">
              Conversion requires a valid diagram, title up to 80 characters and
              labels up to 40 characters. Shorten text before converting.
            </p>
          )}
          <TextField
            label="Diagram title"
            value={p.title}
            max={140}
            onChange={(title) => update({ title })}
          />
          <div className="form-grid">
            <Choice
              label="Layout"
              value={p.layout}
              options={["horizontal", "vertical", "radial"]}
              onChange={(layout) => update({ layout })}
            />
            <Choice
              label="Animation"
              value={p.animation}
              options={["reveal", "flow"]}
              onChange={(animation) => update({ animation })}
            />
          </div>
          <h4>Nodes</h4>
          {p.nodes.map((node, i) => (
            <div className="editor-row" key={node.id}>
              <TextField
                label={"Node " + (i + 1) + " label"}
                value={node.label}
                max={80}
                onChange={(label) =>
                  update({
                    nodes: p.nodes.map((n) =>
                      n.id === node.id ? { ...n, label } : n,
                    ),
                  })
                }
              />
              <button
                type="button"
                className="button secondary"
                disabled={p.nodes.length <= 1}
                onClick={() =>
                  update({
                    nodes: p.nodes.filter((n) => n.id !== node.id),
                    edges: p.edges.filter(
                      (e) => e.from !== node.id && e.to !== node.id,
                    ),
                  })
                }
              >
                Remove node {i + 1}
              </button>
            </div>
          ))}
          <button
            type="button"
            className="button secondary"
            disabled={p.nodes.length >= LIMITS.maxNodes}
            onClick={() =>
              update({
                nodes: [
                  ...p.nodes,
                  { id: crypto.randomUUID(), label: "New node" },
                ],
              })
            }
          >
            Add node
          </button>
          <h4>Connections</h4>
          {p.edges.map((edge, i) => (
            <div className="editor-row" key={i}>
              <label className="field">
                From
                <select
                  value={edge.from}
                  onChange={(e) =>
                    update({
                      edges: p.edges.map((item, j) =>
                        j === i ? { ...item, from: e.target.value } : item,
                      ),
                    })
                  }
                >
                  {p.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                To
                <select
                  value={edge.to}
                  onChange={(e) =>
                    update({
                      edges: p.edges.map((item, j) =>
                        j === i ? { ...item, to: e.target.value } : item,
                      ),
                    })
                  }
                >
                  {p.nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  update({ edges: p.edges.filter((_, j) => j !== i) })
                }
              >
                Remove connection
              </button>
            </div>
          ))}
          <button
            type="button"
            className="button secondary"
            disabled={!candidates.length || p.edges.length >= LIMITS.maxEdges}
            onClick={() => {
              const edge = candidates[0];
              if (edge) update({ edges: [...p.edges, edge] });
            }}
          >
            Add connection
          </button>
        </>
      );
    }
    case "artwork-sequence": {
      const p = scene.props;
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      const updatePhase = (
        i: number,
        patch: Partial<(typeof p.phases)[number]>,
      ) =>
        update({
          phases: p.phases.map((phase, j) =>
            i === j ? { ...phase, ...patch } : phase,
          ),
        });
      return (
        <>
          <TextField
            label="Title"
            value={p.title}
            max={80}
            onChange={(title) => update({ title })}
          />
          <TextField
            label="Introduction"
            value={p.introduction}
            max={100}
            onChange={(introduction) => update({ introduction })}
          />
          {p.phases.map((phase, i) => (
            <fieldset key={i}>
              <legend>Artwork phase {i + 1}</legend>
              <TextField
                label="Exact spoken phrase"
                value={phase.phrase}
                max={160}
                onChange={(phrase) => updatePhase(i, { phrase })}
              />
              <TextField
                label="Summary"
                value={phase.summary}
                max={80}
                onChange={(summary) => updatePhase(i, { summary })}
              />
              <TextField
                label="Detail"
                value={phase.detail}
                max={120}
                onChange={(detail) => updatePhase(i, { detail })}
              />
              {phase.assets.length > 1 && (
                <TextField
                  label="Relationship"
                  value={phase.relationship ?? ""}
                  max={60}
                  onChange={(relationship) => updatePhase(i, { relationship })}
                />
              )}
              {phase.assets.map((asset, j) => (
                <div key={j}>
                  <Choice
                    label="Pinned artwork"
                    value={asset.id}
                    options={BUNDLED_ARTWORK_IDS}
                    onChange={(id) =>
                      updatePhase(i, {
                        assets: phase.assets.map((a, k) =>
                          k === j ? artworkSelection(id, a.label) : a,
                        ),
                      })
                    }
                  />
                  <TextField
                    label="Subject label"
                    value={asset.label}
                    max={40}
                    onChange={(label) =>
                      updatePhase(i, {
                        assets: phase.assets.map((a, k) =>
                          k === j ? { ...a, label } : a,
                        ),
                      })
                    }
                  />
                </div>
              ))}
            </fieldset>
          ))}
        </>
      );
    }
    case "illustrated-composition": {
      const p = scene.props;
      const update = (props: typeof p) => onChange({ ...scene, props });
      const setObjects = (objects: typeof p.objects, layout = p.layout) => {
        const relationships =
          layout === "comparison"
            ? []
            : objects.slice(1).map((object, i) => ({
                from:
                  layout === "character-story"
                    ? objects[0]!.id
                    : objects[i]!.id,
                to: object.id,
              }));
        update({ ...p, layout, objects, relationships });
      };
      const neutralAppearance = (
        kind: IllustratedAssetKindV1,
      ): IllustratedAssetAppearanceV1 => {
        switch (kind) {
          case "person":
            return { kind, expression: "neutral", pose: "neutral" };
          case "brain":
            return { kind, state: "neutral" };
          case "browser":
            return { kind, state: "idle" };
          case "server":
            return { kind, state: "idle" };
          case "clock":
            return { kind, state: "idle" };
        }
      };
      return (
        <>
          <TextField
            label="Illustrated title"
            value={p.title}
            max={80}
            onChange={(title) => update({ ...p, title })}
          />
          <Choice
            label="Illustrated layout"
            value={p.layout}
            options={ILLUSTRATED_LAYOUTS_V1.filter((layout) =>
              layout === "comparison"
                ? p.objects.length === 2
                : layout === "character-story"
                  ? p.objects[0]?.kind === "person" &&
                    p.objects
                      .slice(1)
                      .every((object) => object.kind !== "person")
                  : true,
            )}
            onChange={(layout) => setObjects(p.objects, layout)}
          />
          {p.objects.map((object, index) => {
            const appearance =
              object.appearance ?? neutralAppearance(object.kind);
            const patch = (change: Partial<typeof object>) =>
              setObjects(
                p.objects.map((item, i) =>
                  i === index ? { ...item, ...change } : item,
                ),
              );
            return (
              <fieldset key={object.id}>
                <legend>Object {index + 1}</legend>
                <Choice
                  label="Object kind"
                  value={object.kind}
                  options={ILLUSTRATED_ASSET_KINDS_V1.filter(
                    (kind) =>
                      p.layout !== "character-story" ||
                      (index === 0 ? kind === "person" : kind !== "person"),
                  )}
                  onChange={(kind) =>
                    patch({ kind, appearance: neutralAppearance(kind) })
                  }
                />
                <TextField
                  label="Object label"
                  value={object.label}
                  max={24}
                  onChange={(label) => patch({ label })}
                />
                {appearance.kind === "person" ? (
                  <>
                    <Choice
                      label="Expression"
                      value={appearance.expression}
                      options={[
                        "neutral",
                        "happy",
                        "sad",
                        "confused",
                        "determined",
                      ]}
                      onChange={(expression) =>
                        patch({ appearance: { ...appearance, expression } })
                      }
                    />
                    <Choice
                      label="Pose"
                      value={appearance.pose}
                      options={[
                        "neutral",
                        "thinking",
                        "pointing",
                        "explaining",
                        "concerned",
                      ]}
                      onChange={(pose) =>
                        patch({ appearance: { ...appearance, pose } })
                      }
                    />
                  </>
                ) : appearance.kind === "browser" ? (
                  <Choice
                    label="Object state"
                    value={appearance.state}
                    options={["idle", "loading", "loaded", "error"]}
                    onChange={(state) =>
                      patch({ appearance: { ...appearance, state } })
                    }
                  />
                ) : appearance.kind === "server" ? (
                  <Choice
                    label="Object state"
                    value={appearance.state}
                    options={["idle", "processing", "completed", "error"]}
                    onChange={(state) =>
                      patch({ appearance: { ...appearance, state } })
                    }
                  />
                ) : appearance.kind === "brain" ? (
                  <Choice
                    label="Object state"
                    value={appearance.state}
                    options={["neutral", "active", "overloaded"]}
                    onChange={(state) =>
                      patch({ appearance: { ...appearance, state } })
                    }
                  />
                ) : (
                  <Choice
                    label="Object state"
                    value={appearance.state}
                    options={["idle", "running"]}
                    onChange={(state) =>
                      patch({ appearance: { ...appearance, state } })
                    }
                  />
                )}
                {p.objects.length > 2 &&
                  !(p.layout === "character-story" && index === 0) && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        setObjects(p.objects.filter((_, i) => i !== index))
                      }
                    >
                      Remove object {index + 1}
                    </button>
                  )}
              </fieldset>
            );
          })}
          {p.layout !== "comparison" && p.objects.length < 4 && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                let index = 1;
                while (
                  p.objects.some((object) => object.id === "object-" + index)
                )
                  index++;
                setObjects([
                  ...p.objects,
                  { id: "object-" + index, kind: "clock", label: "Time" },
                ]);
              }}
            >
              Add illustrated object
            </button>
          )}
          <p className="muted small">
            Existing reusable artwork. These appearance settings apply to the
            scene as a whole; within-scene choreography is not yet enabled.
          </p>
        </>
      );
    }
    case "quote": {
      const p = scene.props;
      const update = (props: typeof p) => onChange({ ...scene, props });
      return (
        <>
          <Choice
            label="Composition"
            value={p.mode}
            options={["takeaway", "quotation"]}
            onChange={(mode) => {
              if (mode === p.mode) return;
              const common = { text: p.text, animation: p.animation };
              update(
                mode === "takeaway"
                  ? { ...common, mode }
                  : { ...common, mode, attribution: "", source: "" },
              );
            }}
          />
          <TextField
            label={p.mode === "quotation" ? "Exact quotation" : "Takeaway"}
            value={p.text}
            max={220}
            onChange={(text) => update({ ...p, text })}
          />
          {p.mode === "quotation" && (
            <>
              <TextField
                label="Attribution (required)"
                value={p.attribution}
                max={80}
                onChange={(attribution) => update({ ...p, attribution })}
              />
              <TextField
                label="Source (required)"
                value={p.source}
                max={100}
                onChange={(source) => update({ ...p, source })}
              />
              <p className="small">
                Creator-supplied only. Verify the exact wording, source,
                attribution and rights before approval. FramePilot does not
                verify quotations.
              </p>
            </>
          )}
        </>
      );
    }
    case "whiteboard": {
      const p = scene.props;
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      return (
        <>
          <TextField
            label="Whiteboard title"
            value={p.title}
            max={80}
            onChange={(title) => update({ title })}
          />
          {p.steps.map((step, index) => (
            <div className="editor-row" key={index}>
              <TextField
                label={`Step ${index + 1} label`}
                value={step.label}
                max={48}
                onChange={(label) =>
                  update({
                    steps: p.steps.map((item, i) =>
                      i === index ? { ...item, label } : item,
                    ),
                  })
                }
              />
              <Choice
                label={`Step ${index + 1} symbol`}
                value={step.symbol}
                options={WHITEBOARD_SYMBOLS}
                onChange={(symbol) =>
                  update({
                    steps: p.steps.map((item, i) =>
                      i === index ? { ...item, symbol } : item,
                    ),
                  })
                }
              />
              <button
                type="button"
                disabled={index === 0}
                onClick={() => {
                  const steps = [...p.steps];
                  [steps[index - 1], steps[index]] = [
                    steps[index]!,
                    steps[index - 1]!,
                  ];
                  update({ steps });
                }}
              >
                Move step up
              </button>
              <button
                type="button"
                disabled={p.steps.length <= 2}
                onClick={() =>
                  update({ steps: p.steps.filter((_, i) => i !== index) })
                }
              >
                Remove step
              </button>
            </div>
          ))}
          <button
            type="button"
            disabled={p.steps.length >= 4}
            onClick={() =>
              update({
                steps: [...p.steps, { label: "New step", symbol: "action" }],
              })
            }
          >
            Add step
          </button>
        </>
      );
    }
    case "comparison": {
      const p = scene.props;
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      return (
        <>
          <TextField
            label="Comparison title"
            value={p.title}
            max={80}
            onChange={(title) => update({ title })}
          />
          {(["left", "right"] as const).map((side, index) => (
            <div className="editor-row" key={side}>
              <TextField
                label={`Side ${index + 1} label`}
                value={p[side].label}
                max={40}
                onChange={(label) => update({ [side]: { ...p[side], label } })}
              />
              <TextField
                label={`Side ${index + 1} explanation`}
                value={p[side].detail}
                max={80}
                onChange={(detail) =>
                  update({ [side]: { ...p[side], detail } })
                }
              />
              <Choice
                label={`Side ${index + 1} symbol`}
                value={p[side].symbol}
                options={COMPARISON_SYMBOLS}
                onChange={(symbol) =>
                  update({ [side]: { ...p[side], symbol } })
                }
              />
            </div>
          ))}
        </>
      );
    }
    case "line-chart":
    case "bar-chart": {
      const p = scene.props;
      const update = (patch: Partial<typeof p>) =>
        onChange({ ...scene, props: { ...p, ...patch } });
      return (
        <>
          <TextField
            label="Chart title"
            value={p.title}
            max={140}
            onChange={(title) => update({ title })}
          />
          <div className="form-grid">
            <TextField
              label="X axis"
              value={p.xLabel}
              max={80}
              onChange={(xLabel) => update({ xLabel })}
            />
            <TextField
              label="Y axis"
              value={p.yLabel}
              max={80}
              onChange={(yLabel) => update({ yLabel })}
            />
          </div>
          <Choice
            label="Chart data provenance"
            value={p.provenance ?? "unspecified"}
            options={
              ["unspecified", "illustrative", "creator-provided"] as const
            }
            onChange={(provenance) =>
              update({
                provenance:
                  provenance === "unspecified" ? undefined : provenance,
              })
            }
          />
          <p className="notice small">
            {p.provenance === "creator-provided"
              ? "You attest that these values are creator-provided. FramePilot does not verify their accuracy."
              : p.provenance === "illustrative"
                ? "Hypothetical values, not measured statistics. A disclosure appears in the video."
                : "Legacy or unspecified data. Review the values and choose a provenance before publishing."}{" "}
            Animation: {p.animation}.
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!p.labels}
              onChange={(e) =>
                update({
                  labels: e.target.checked
                    ? p.values.map((_, i) => "Item " + (i + 1))
                    : undefined,
                })
              }
            />{" "}
            Custom labels
          </label>
          {p.values.map((value, i) => (
            <div className="editor-row" key={i}>
              <label className="field">
                Value {i + 1}
                <input
                  type="number"
                  step="any"
                  min={-1e9}
                  max={1e9}
                  value={Number.isFinite(value) ? value : ""}
                  onChange={(e) =>
                    update({
                      values: p.values.map((v, j) =>
                        j === i ? e.target.valueAsNumber : v,
                      ),
                    })
                  }
                />
              </label>
              {p.labels && (
                <TextField
                  label={"Label " + (i + 1)}
                  value={p.labels[i] ?? ""}
                  max={80}
                  onChange={(label) =>
                    update({
                      labels: p.labels?.map((v, j) => (j === i ? label : v)),
                    })
                  }
                />
              )}
              <button
                type="button"
                className="button secondary"
                disabled={p.values.length <= 2}
                onClick={() =>
                  update({
                    values: p.values.filter((_, j) => j !== i),
                    labels: p.labels?.filter((_, j) => j !== i),
                  })
                }
              >
                Remove value {i + 1}
              </button>
            </div>
          ))}
          <button
            type="button"
            className="button secondary"
            disabled={p.values.length >= LIMITS.maxChartValues}
            onClick={() =>
              update({
                values: [...p.values, 0],
                labels: p.labels
                  ? [...p.labels, "Item " + (p.values.length + 1)]
                  : undefined,
              })
            }
          >
            Add value
          </button>
        </>
      );
    }
  }
}
