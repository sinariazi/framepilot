import type {
  ActorArtwork,
  ObjectDiagramProps,
  StateSequenceDetail,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { ActorArtworkGraphic } from "./ActorArtworkGraphic.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import {
  IllustrativeStateSequence,
  type SequenceRow,
} from "./IllustrativeStateSequence.tsx";
import {
  MechanismBoardVisual,
  mechanismBadgeSize,
} from "./MechanismBoardVisual.tsx";
import { ConnectedMechanismVisual } from "./ConnectedMechanismVisual.tsx";
import { LayeredStateVisual } from "./LayeredStateVisual.tsx";
import { themeTokens } from "./layout.ts";

import {
  authoredViewBox,
  stateTableGeometry,
  type ContentViewport,
} from "./authored-presentation.ts";

type Window = { startFrame: number; endFrame: number };

export function stateSequenceStage(
  windows: readonly Window[] | undefined,
  frame: number,
) {
  let active = -1;
  for (const [i, window] of (windows ?? []).entries())
    if (frame >= window.startFrame) active = i;
  return active;
}

// Renderer-owned semantic tones. Adapt to the selected theme, rather than
// binding the component to the first channel's dark palette.
export function semanticPalette(
  background: string,
  foreground: string,
  accent: string,
) {
  const rgb = [1, 3, 5].map(
    (i) => parseInt(background.slice(i, i + 2), 16) / 255,
  );
  const dark = 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]! < 0.5;
  return {
    neutral: foreground,
    accent,
    pending: dark ? "#F2BB65" : "#805000",
    success: dark ? "#6FD19A" : "#17663D",
    failure: dark ? "#F07888" : "#A32139",
    group: dark ? "#B09AE9" : "#63439B",
  };
}

export function AuthoredStateSequenceVisual({
  diagram,
  detail,
  theme,
  format,
  frame,
  windows,
  actorArtwork,
  contentViewport,
}: {
  diagram: ObjectDiagramProps;
  detail: StateSequenceDetail;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  windows?: readonly Window[];
  actorArtwork?: ActorArtwork;
  contentViewport?: ContentViewport;
}) {
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const portrait = format.height > format.width;
  const { w, h } = authoredViewBox(format, contentViewport);
  const active = stateSequenceStage(windows, frame);
  const palette = semanticPalette(background, foreground, accent);
  const step = detail.steps[active];
  const layered = detail.presentation === "layered-actors-v1";
  const board = detail.presentation === "mechanism-board-v1";
  const guided = detail.direction === "guided-v1";
  const window = windows?.[active];
  const progress = window
    ? Math.min(
        1,
        Math.max(
          0,
          (frame - window.startFrame + 1) /
            Math.max(
              1,
              Math.min(window.endFrame - window.startFrame, format.fps * 0.6),
            ),
        ),
      )
    : 0;
  const moving =
    !!window && frame >= window.startFrame && frame < window.endFrame;
  const travelProgress = window
    ? Math.max(
        0,
        Math.min(
          1,
          (frame - window.startFrame) /
            Math.max(1, window.endFrame - window.startFrame - 1),
        ),
      )
    : 0;
  const rows: SequenceRow[] = detail.rows.map((row) => {
    const node = diagram.nodes.find((n) => n.id === row.nodeId)!;
    const asset = diagram.artworkPresentation?.nodes.find(
      (a) => a.nodeId === node.id,
    );
    const selection = actorArtwork?.nodes.find((a) => a.nodeId === node.id);
    if (actorArtwork && !selection) throw Error("Missing state actor artwork.");
    return {
      id: node.id,
      label: node.label,
      cells: row.cells.map((cell) => ({
        text: cell.text,
        color: palette[cell.tone],
      })),
      badge: selection ? (
        <ActorArtworkGraphic
          selection={selection}
          size={
            detail.mechanism
              ? 110
              : board
                ? mechanismBadgeSize(w, h, detail.rows.length, guided)
                : layered
                  ? 90
                  : actorArtwork?.version === 2
                    ? 52
                    : 40
          }
          theme={theme}
        />
      ) : asset ? (
        <g data-architecture-artwork={asset.assetId}>
          <StandardArchitectureArtwork
            assetId={asset.assetId}
            kind={node.kind}
            size={34}
          />
        </g>
      ) : undefined,
    };
  });
  const label = (
    y: number,
    value: string,
    size: number,
    color = foreground,
  ) => (
    <text
      x={w / 2}
      y={y}
      fill={color}
      fontFamily={fontFamily}
      fontWeight="600"
      textAnchor="middle"
      fontSize={Math.min(size, (w - 100) / Math.max(1, value.length) / 0.6)}
    >
      {value}
    </text>
  );
  return (
    <div style={{ position: "absolute", inset: 0, background }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%" }}
        role="img"
        aria-label={diagram.title}
        data-conceptual-composition="state-sequence-v1"
        data-state-stage={active}
      >
        {label(65, diagram.title, 58)}
        {label(
          139,
          actorArtwork ? (step?.summary ?? detail.intro) : detail.intro,
          40,
          actorArtwork ? accent : foreground,
        )}
        {!actorArtwork &&
          label(212, step?.summary ?? "Before the first step", 40, accent)}
        {detail.mechanism ? (
          <ConnectedMechanismVisual
            rows={rows}
            opening={detail.continuity?.opening.map(({ cell }) => ({
              text: cell.text,
              color: palette[cell.tone],
            }))}
            mechanism={detail.mechanism}
            actionOnly={detail.motion === "action-only-v1"}
            active={active}
            progress={travelProgress}
            moving={moving}
            w={w}
            h={h}
            ink={foreground}
            accent={accent}
            fontFamily={fontFamily}
            palette={palette}
          />
        ) : board ? (
          <MechanismBoardVisual
            rows={rows}
            opening={detail.continuity?.opening.map(({ cell }) => ({
              text: cell.text,
              color: palette[cell.tone],
            }))}
            active={active}
            progress={progress}
            w={w}
            h={h}
            ink={foreground}
            accent={accent}
            fontFamily={fontFamily}
            step={step?.label}
            guided={guided}
            actionOnly={detail.motion === "action-only-v1"}
          />
        ) : layered ? (
          <LayeredStateVisual
            rows={rows}
            steps={detail.steps.map((s) => s.label)}
            active={active}
            progress={progress}
            w={w}
            h={h}
            ink={foreground}
            accent={accent}
            fontFamily={fontFamily}
          />
        ) : (
          <IllustrativeStateSequence
            rows={rows}
            steps={detail.steps.map((s) => s.label)}
            active={active}
            portrait={portrait}
            ink={foreground}
            muted={foreground}
            panel={background}
            fontFamily={fontFamily}
            readable
            largeBadge={actorArtwork?.version === 2}
            geometry={
              contentViewport
                ? stateTableGeometry(w, h, rows.length)
                : undefined
            }
          />
        )}
        {step && (!guided || step.note !== step.summary)
          ? label(
              contentViewport || layered || board
                ? h - 65
                : portrait
                  ? 1020
                  : 746,
              step.note,
              34,
            )
          : null}
        {label(
          contentViewport || layered || board ? h - 25 : portrait ? 1120 : 815,
          windows
            ? detail.mechanism
              ? "Illustrative mechanism · not live activity"
              : "Illustrative states · not measured system activity"
            : "Draft preview · measured motion pending",
          25,
        )}
      </svg>
    </div>
  );
}
