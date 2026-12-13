"use client";

import { useState } from "react";
import {
  LIMITS,
  OBJECT_ANIMATION_LIMITS,
  SceneSchema,
  ObjectStatusSchema,
  type ObjectAnimationEvent,
  type ObjectDiagramProps,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  addAnimationEvent,
  animationKinds,
  estimatedAnimationFrames,
  removeAnimation,
  removeAnimationEvent,
  replaceAnimationEvent,
  startAnimation,
  type AnimationKind,
  type DiagramScene,
  type SceneAnimation,
} from "../../../lib/animation-editor.ts";

const labels: Record<AnimationKind, string> = {
  enter: "Entrance",
  exit: "Exit",
  highlight: "Highlight",
  pulse: "Pulse",
  move: "Movement",
  disconnect: "Disconnect route",
  draw: "Connection drawing",
  packet: "Data packet",
  probe: "Recovery probe",
  reject: "Local rejection",
  state: "Persistent state",
};

function FrameField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={1}
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

function EventFields({
  event,
  index,
  diagram,
  animation,
  onChange,
  onRemove,
}: {
  event: ObjectAnimationEvent;
  index: number;
  diagram: ObjectDiagramProps;
  animation: SceneAnimation;
  onChange: (event: ObjectAnimationEvent) => void;
  onRemove: () => void;
}) {
  const name = "Event " + (index + 1);
  const max = animation.plan.durationInFrames;
  const nodeLabel = (id: string) =>
    diagram.nodes.find((node) => node.id === id)?.label ?? id;
  return (
    <section className="generation-status" aria-label={name}>
      <h5>
        {name} · {labels[event.type]}
      </h5>
      {"from" in event ? (
        <label className="field">
          {name} connection
          <select
            value={event.from + ":" + event.to}
            onChange={(change) => {
              const edge = diagram.edges.find(
                (item) => item.from + ":" + item.to === change.target.value,
              );
              if (edge) onChange({ ...event, ...edge });
            }}
          >
            {!diagram.edges.some(
              (edge) => edge.from === event.from && edge.to === event.to,
            ) && (
              <option value={event.from + ":" + event.to}>
                Missing connection
              </option>
            )}
            {diagram.edges.map((edge) => (
              <option
                key={edge.from + ":" + edge.to}
                value={edge.from + ":" + edge.to}
              >
                {nodeLabel(edge.from)} → {nodeLabel(edge.to)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className="field">
          {name} object
          <select
            value={event.nodeId}
            onChange={(change) =>
              onChange({ ...event, nodeId: change.target.value })
            }
          >
            {!diagram.nodes.some((node) => node.id === event.nodeId) && (
              <option value={event.nodeId}>Missing object</option>
            )}
            {diagram.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {event.type === "state" && (
        <label className="field">
          {name} status
          <select
            value={event.status}
            onChange={(change) => {
              const status = ObjectStatusSchema.safeParse(change.target.value);
              if (status.success) onChange({ ...event, status: status.data });
            }}
          >
            {ObjectStatusSchema.options.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </label>
      )}
      {event.type === "move" && (
        <label className="field">
          {name} direction
          <select
            value={event.direction}
            onChange={(change) => {
              const direction = change.target.value;
              if (
                direction === "left" ||
                direction === "right" ||
                direction === "up" ||
                direction === "down"
              )
                onChange({ ...event, direction });
            }}
          >
            {["left", "right", "up", "down"].map((direction) => (
              <option key={direction}>{direction}</option>
            ))}
          </select>
        </label>
      )}
      <div className="form-grid">
        <FrameField
          label={name + " start frame"}
          value={event.startFrame}
          min={0}
          max={Math.max(0, max - 1)}
          onChange={(startFrame) => onChange({ ...event, startFrame })}
        />
        <FrameField
          label={name + " end frame (exclusive)"}
          value={event.endFrame}
          min={1}
          max={max}
          onChange={(endFrame) => onChange({ ...event, endFrame })}
        />
      </div>
      <button type="button" className="button secondary" onClick={onRemove}>
        Remove {name.toLowerCase()}
      </button>
    </section>
  );
}

export function ObjectAnimationEditor({
  scene,
  diagram,
  fps,
  onChange,
}: {
  scene: DiagramScene;
  diagram: ObjectDiagramProps;
  fps: VideoFormat["fps"];
  onChange: (scene: DiagramScene) => void;
}) {
  const [kind, setKind] = useState<AnimationKind>("highlight");
  const animation = scene.objectAnimation;
  const estimate = estimatedAnimationFrames(scene.estimatedDurationSec, fps);
  const initial = startAnimation(scene, fps);
  if (!animation)
    return (
      <section aria-label="Object animations">
        <h4>Object animations</h4>
        <p className="small">
          Add an explicit frame-based plan to replace the automatic reveal.
        </p>
        <button
          type="button"
          className="button secondary"
          disabled={!initial}
          onClick={() => {
            if (initial) onChange({ ...scene, objectAnimation: initial });
          }}
        >
          Enable object animations
        </button>
      </section>
    );

  const update = (next: SceneAnimation) =>
    onChange({ ...scene, objectAnimation: next });
  const result = SceneSchema.safeParse(scene);
  const duration = animation.plan.durationInFrames;
  const validDuration =
    Number.isSafeInteger(duration) &&
    duration > 0 &&
    duration <= LIMITS.maxSceneSeconds * animation.fps;
  const canAdd =
    validDuration &&
    animation.plan.events.length < OBJECT_ANIMATION_LIMITS.maxEvents &&
    (kind === "packet" ||
    kind === "draw" ||
    kind === "probe" ||
    kind === "disconnect"
      ? diagram.edges.length > 0
      : diagram.nodes.length > 0);

  return (
    <section aria-label="Object animations">
      <h4>Object animations</h4>
      <p className="small">
        Authored at {animation.fps} fps. Frame ranges are scene-local; the end
        frame is excluded. Empty plans show a static diagram. Add events in the
        desired time order; events on the same property may not overlap.
      </p>
      <p className="small">
        The measured narration and pause must match the authored frame count at
        render time. The nominal estimate is not a measurement.
      </p>
      <FrameField
        label="Animation duration in frames"
        value={duration}
        min={1}
        max={LIMITS.maxSceneSeconds * animation.fps}
        onChange={(durationInFrames) =>
          update({
            ...animation,
            plan: { ...animation.plan, durationInFrames },
          })
        }
      />
      {estimate !== undefined && estimate !== duration && (
        <p className="notice small">
          Nominal estimate: {estimate} frames at {fps} fps. The authored plan is
          different; resolve timing before rendering.
        </p>
      )}
      {animation.fps !== fps && (
        <p className="notice error" role="alert">
          Frame rates differ. Remove and recreate the plan at the storyboard
          frame rate. Events are never automatically retimed.
        </p>
      )}
      <div className="form-grid">
        <label className="field">
          New animation preset
          <select
            value={kind}
            onChange={(event) => {
              const next = animationKinds.find(
                (item) => item === event.target.value,
              );
              if (next) setKind(next);
            }}
          >
            {animationKinds.map((item) => (
              <option key={item} value={item}>
                {labels[item]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button secondary"
          disabled={!canAdd}
          onClick={() =>
            update(
              addAnimationEvent(diagram, animation, kind, crypto.randomUUID()),
            )
          }
        >
          Add animation event
        </button>
      </div>
      {kind === "probe" && (
        <p className="small">
          A recovery probe requires an explicit trial state on its sending
          object at the probe start frame. Add or edit a persistent state event
          and choose trial. Saving remains blocked until the plan is valid.
        </p>
      )}
      <p className="small">
        {animation.plan.events.length}/{OBJECT_ANIMATION_LIMITS.maxEvents}{" "}
        events
      </p>
      {animation.plan.events.map((event, index) => (
        <EventFields
          key={event.id}
          event={event}
          index={index}
          diagram={diagram}
          animation={animation}
          onChange={(next) => update(replaceAnimationEvent(animation, next))}
          onRemove={() => update(removeAnimationEvent(animation, event.id))}
        />
      ))}
      {!result.success && (
        <div className="notice error" role="alert">
          <strong>Resolve scene validation errors before saving.</strong>
          <ul>
            {result.error.issues.slice(0, 5).map((issue, index) => (
              <li key={index}>
                {issue.path.join(".")}: {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          if (
            window.confirm(
              "Remove all explicit animation events and restore automatic reveal?",
            )
          )
            onChange(removeAnimation(scene));
        }}
      >
        Remove animation plan
      </button>
    </section>
  );
}
