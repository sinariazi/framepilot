"use client";

import { useState } from "react";
import {
  DIAGRAM_OBJECT_KINDS,
  DIAGRAM_OBJECT_LIMITS as limits,
  ObjectDiagramPropsSchema,
  type DiagramObjectKind,
  type ObjectDiagramProps,
} from "@framepilot/schemas";
import {
  availableDiagramEdges,
  moveDiagramNode,
  removeDiagramGroup,
  removeDiagramNode,
  wrapDiagramNode,
} from "../../../lib/diagram-editor.ts";

type Animation = ObjectDiagramProps["animation"];

function LabelField({
  label,
  value,
  max = limits.maxLabelChars,
  onChange,
}: {
  label: string;
  value: string;
  max?: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      {label}
      <input
        value={value}
        maxLength={max}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function SemanticDiagramEditor({
  diagram,
  onChange,
}: {
  diagram: ObjectDiagramProps;
  onChange: (props: ObjectDiagramProps) => void;
}) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const candidates = availableDiagramEdges(diagram);
  const update = (patch: Partial<ObjectDiagramProps>) => {
    setError("");
    setMessage("");
    onChange({ ...diagram, ...patch });
  };
  const apply = (candidate: ObjectDiagramProps) => {
    const result = ObjectDiagramPropsSchema.safeParse(candidate);
    if (!result.success) {
      setMessage("");
      const messages = result.error.issues.map((issue) => issue.message);
      setError(messages.slice(0, 3).join(" "));
      return;
    }
    const removed = diagram.groups.filter(
      (group) => !result.data.groups.some((item) => item.id === group.id),
    );
    setError("");
    setMessage(
      removed.length
        ? "Removed boundaries: " + removed.map((g) => g.label).join(", ")
        : "",
    );
    onChange(result.data);
  };

  return (
    <section aria-label="Semantic diagram properties">
      <h4>Semantic diagram</h4>
      <p className="small">
        Objects and connections are positioned automatically. Removing or moving
        the last object out of a group removes empty boundaries.
      </p>
      <LabelField
        label="Diagram title"
        value={diagram.title}
        max={limits.maxTitleChars}
        onChange={(title) => update({ title })}
      />
      <div className="form-grid">
        <label className="field">
          Layout
          <select
            value={diagram.layout}
            onChange={(event) =>
              update({
                layout: event.target.value as ObjectDiagramProps["layout"],
              })
            }
          >
            <option value="horizontal">Horizontal</option>
            <option value="vertical">Vertical</option>
          </select>
        </label>
        <label className="field">
          Animation
          <select
            value={diagram.animation}
            onChange={(event) => {
              const animation = event.target.value as Animation;
              update({ animation });
            }}
          >
            <option value="reveal">Reveal</option>
            <option value="flow">Flow</option>
          </select>
        </label>
      </div>
      <h4>Objects</h4>
      {diagram.nodes.map((node, index) => (
        <div className="editor-row" key={node.id}>
          <LabelField
            label={"Object " + (index + 1) + " label"}
            value={node.label}
            onChange={(label) =>
              update({
                nodes: diagram.nodes.map((item) =>
                  item.id === node.id ? { ...item, label } : item,
                ),
              })
            }
          />
          <label className="field">
            Object {index + 1} kind
            <select
              value={node.kind}
              onChange={(event) => {
                const kind = event.target.value as DiagramObjectKind;
                update({
                  nodes: diagram.nodes.map((item) =>
                    item.id === node.id ? { ...item, kind } : item,
                  ),
                });
              }}
            >
              {DIAGRAM_OBJECT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind.replaceAll("-", " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Object {index + 1} group
            <select
              value={node.groupId ?? ""}
              onChange={(event) =>
                apply(
                  moveDiagramNode(
                    diagram,
                    node.id,
                    event.target.value || undefined,
                  ),
                )
              }
            >
              <option value="">No group</option>
              {diagram.groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button secondary"
            disabled={diagram.groups.length >= limits.maxGroups}
            onClick={() =>
              apply(wrapDiagramNode(diagram, node, crypto.randomUUID()))
            }
          >
            Group object {index + 1}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={diagram.nodes.length <= 1}
            onClick={() => apply(removeDiagramNode(diagram, node.id))}
          >
            Remove object {index + 1}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={diagram.nodes.length >= limits.maxNodes}
        onClick={() =>
          apply({
            ...diagram,
            nodes: [
              ...diagram.nodes,
              {
                id: crypto.randomUUID(),
                label: "New object",
                kind: "generic",
              },
            ],
          })
        }
      >
        Add object
      </button>
      <h4>System groups</h4>
      {diagram.groups.map((group, index) => (
        <div className="editor-row" key={group.id}>
          <LabelField
            label={"Group " + (index + 1) + " label"}
            value={group.label}
            onChange={(label) =>
              update({
                groups: diagram.groups.map((item) =>
                  item.id === group.id ? { ...item, label } : item,
                ),
              })
            }
          />
          <label className="field">
            Group {index + 1} parent
            <select
              value={group.parentId ?? ""}
              onChange={(event) => {
                const parentId = event.target.value || undefined;
                apply({
                  ...diagram,
                  groups: diagram.groups.map((item) =>
                    item.id === group.id ? { ...item, parentId } : item,
                  ),
                });
              }}
            >
              <option value="">Root</option>
              {diagram.groups
                .filter((item) => item.id !== group.id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className="button secondary"
            onClick={() => apply(removeDiagramGroup(diagram, group.id))}
          >
            Remove group {index + 1}
          </button>
        </div>
      ))}
      <h4>Connections</h4>
      {diagram.edges.map((edge, index) => (
        <div className="editor-row" key={edge.from + ":" + edge.to}>
          {(["from", "to"] as const).map((side) => (
            <label className="field" key={side}>
              Connection {index + 1} {side}
              <select
                value={edge[side]}
                onChange={(event) =>
                  apply({
                    ...diagram,
                    edges: diagram.edges.map((item, i) =>
                      i === index
                        ? { ...item, [side]: event.target.value }
                        : item,
                    ),
                  })
                }
              >
                {diagram.nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button
            type="button"
            className="button secondary"
            onClick={() =>
              apply({
                ...diagram,
                edges: diagram.edges.filter((_, i) => i !== index),
              })
            }
          >
            Remove connection {index + 1}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={!candidates.length || diagram.edges.length >= limits.maxEdges}
        onClick={() => {
          const edge = candidates[0];
          if (edge) apply({ ...diagram, edges: [...diagram.edges, edge] });
        }}
      >
        Add connection
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
