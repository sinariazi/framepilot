import type {
  ActorArtwork,
  IllustrativeComparisonDetail,
  ObjectDiagramProps,
  Theme,
  VideoFormat,
} from "@framepilot/schemas";
import { ActorArtworkGraphic } from "./ActorArtworkGraphic.tsx";
import { DiagramObjectGlyph } from "./DiagramObjectGlyph.tsx";
import { StandardArchitectureArtwork } from "./StandardArchitectureArtwork.tsx";
import { UnitStackVisual } from "./UnitStackVisual.tsx";
import { IntegratedInstructionalVisual } from "./IntegratedInstructionalVisual.tsx";
import { InstructionalPanel } from "./InstructionalPanel.tsx";
import { AuthoredEvidencePanel } from "./AuthoredEvidencePanel.tsx";
import { IllustrativeTimeline } from "./IllustrativeTimeline.tsx";
import {
  semanticPalette,
  stateSequenceStage,
} from "./AuthoredStateSequenceVisual.tsx";
import { fitText, themeTokens } from "./layout.ts";

import {
  authoredViewBox,
  evidencePanelGeometry,
  type ContentViewport,
} from "./authored-presentation.ts";

type Window = { startFrame: number; endFrame: number };

export function AuthoredComparisonVisual({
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
  detail: IllustrativeComparisonDetail;
  theme: Theme;
  format: VideoFormat;
  frame: number;
  windows?: readonly Window[];
  actorArtwork?: ActorArtwork;
  contentViewport?: ContentViewport;
}) {
  const { background, foreground, accent, fontFamily } = themeTokens(theme);
  const portrait = format.height > format.width;
  const largeArtwork = actorArtwork?.version === 2;
  const { w, h } = authoredViewBox(format, contentViewport);
  const active = stateSequenceStage(windows, frame);
  const phase = detail.phases[active];
  const window = windows?.[active];
  const reveal = window
    ? Math.max(
        0,
        Math.min(
          1,
          (frame - window.startFrame + 1) /
            Math.max(
              1,
              Math.min(window.endFrame - window.startFrame, format.fps * 1.2),
            ),
        ),
      )
    : 0;
  if (
    detail.kind === "comparison-v2" &&
    detail.presentation === "integrated-v1"
  ) {
    if (!actorArtwork)
      throw Error("Integrated presentation requires pinned actor artwork");
    const progress = window
      ? Math.min(
          1,
          Math.max(
            0,
            (frame - window.startFrame) /
              Math.max(1, window.endFrame - window.startFrame - 1),
          ),
        )
      : 0;
    return (
      <IntegratedInstructionalVisual
        diagram={diagram}
        detail={detail}
        actorArtwork={actorArtwork}
        theme={theme}
        format={format}
        contentViewport={contentViewport}
        active={active}
        progress={progress}
      />
    );
  }
  const palette = semanticPalette(background, foreground, accent);
  const label = (
    x: number,
    y: number,
    value: string,
    size: number,
    maxWidth: number,
    color = foreground,
  ) => (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      fill={color}
      fontFamily={fontFamily}
      fontWeight="600"
      fontSize={Math.min(size, maxWidth / Math.max(1, value.length) / 0.62)}
    >
      {value}
    </text>
  );
  const margin = 52,
    span = w - 2 * margin;
  const wrappedLabel = (
    y: number,
    height: number,
    value: string,
    maximum: number,
    color = foreground,
  ) => (
    <foreignObject x={margin} y={y} width={span} height={height}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          height: "100%",
          fontFamily,
          fontWeight: 600,
          lineHeight: 1.15,
          color,
          fontSize: fitText(value, span, height, maximum, 1.15),
          overflowWrap: "anywhere",
        }}
      >
        {value}
      </div>
    </foreignObject>
  );

  const actorWidth = span / diagram.nodes.length;
  const evidenceType = phase?.panels[0]?.type;
  const unitStack = evidenceType === "unit-stack-v1";
  const instructional =
    detail.kind === "comparison-v2" &&
    detail.presentation === "instructional-v1";
  const footer = !windows
    ? "Draft preview · measured motion pending"
    : detail.kind === "comparison-v2" && evidenceType === "metrics"
      ? "Metric definitions · no live readings"
      : detail.kind === "comparison-v2" && evidenceType === "code"
        ? "Code shown for explanation · not executed"
        : detail.kind === "comparison-v2" && evidenceType === "records"
          ? "Authored records · provenance shown above"
          : evidenceType === "unit-stack-v1"
            ? "Authored quantities · provenance shown above"
            : "Illustrative comparison · not measured data";
  const stackRows = Math.max(
    1,
    ...detail.phases.flatMap((p) =>
      p.panels.map((panel) =>
        panel.type === "unit-stack-v1" ? panel.rows.length : 0,
      ),
    ),
  );
  const stackMaxUnits = Math.max(
    1,
    ...detail.phases.flatMap((p) =>
      p.panels.flatMap((panel) =>
        panel.type === "unit-stack-v1"
          ? panel.rows.map((row) => row.count)
          : [],
      ),
    ),
  );
  const panelCount = phase?.panels.length ?? 1;
  const responsive = contentViewport
    ? evidencePanelGeometry(w, h, panelCount)
    : undefined;
  const panelW =
    responsive?.width ??
    (portrait ? span : (span - (panelCount - 1) * 24) / panelCount);
  const panelH = instructional
    ? h - 100 - 245
    : unitStack
      ? h - 100 - 230
      : (responsive?.height ??
        (portrait ? (panelCount === 1 ? 650 : 340) : 435));
  return (
    <div style={{ position: "absolute", inset: 0, background }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%" }}
        role="img"
        aria-label={diagram.title}
        data-conceptual-composition={detail.kind}
        data-comparison-stage={active}
      >
        {label(w / 2, 58, diagram.title, 58, span)}
        {phase
          ? diagram.nodes.map((node, i) => {
              const x = margin + (i + 0.5) * actorWidth;
              const asset = diagram.artworkPresentation?.nodes.find(
                (a) => a.nodeId === node.id,
              );
              const selection = actorArtwork?.nodes.find(
                (a) => a.nodeId === node.id,
              );
              if (actorArtwork && !selection)
                throw Error("Missing comparison actor artwork.");
              return (
                <g key={node.id} data-comparison-actor={node.id}>
                  {!unitStack && (
                    <rect
                      x={x - actorWidth / 2 + 6}
                      y="93"
                      width={actorWidth - 12}
                      height="76"
                      rx="12"
                      fill={background}
                      stroke={foreground}
                      strokeOpacity=".35"
                    />
                  )}
                  {selection ? (
                    <g
                      transform={`translate(${largeArtwork ? x - actorWidth * 0.26 : x} ${largeArtwork ? 131 : 115})`}
                    >
                      <ActorArtworkGraphic
                        selection={selection}
                        size={
                          largeArtwork ? Math.min(58, actorWidth * 0.34) : 36
                        }
                        theme={theme}
                      />
                    </g>
                  ) : asset ? (
                    <g
                      transform={`translate(${x} 115)`}
                      data-architecture-artwork={asset.assetId}
                    >
                      <StandardArchitectureArtwork
                        assetId={asset.assetId}
                        kind={node.kind}
                        size={30}
                      />
                    </g>
                  ) : null}
                  {label(
                    largeArtwork ? x + actorWidth * 0.18 : x,
                    largeArtwork ? 140 : 152,
                    node.label,
                    27,
                    largeArtwork ? actorWidth * 0.55 : actorWidth - 22,
                  )}
                </g>
              );
            })
          : null}
        {(!actorArtwork || !phase) &&
          label(w / 2, phase ? 210 : 145, detail.intro, 35, span)}
        {!phase ? (
          <g data-comparison-overview="true">
            {diagram.nodes.map((node, i) => {
              const columns = portrait ? 2 : diagram.nodes.length;
              const rows = Math.ceil(diagram.nodes.length / columns);
              const cw = (span - (columns - 1) * 24) / columns;
              const ch = responsive
                ? Math.min(380, (h - 340) / rows - 24)
                : portrait
                  ? Math.min(290, 640 / rows - 24)
                  : 320;
              const x = margin + (i % columns) * (cw + 24),
                y =
                  (portrait ? 260 : 270) + Math.floor(i / columns) * (ch + 24);
              const asset = diagram.artworkPresentation?.nodes.find(
                (a) => a.nodeId === node.id,
              );
              const selection = actorArtwork?.nodes.find(
                (a) => a.nodeId === node.id,
              );
              if (actorArtwork && !selection)
                throw Error("Missing comparison actor artwork.");
              const size = Math.min(100, cw * 0.35, ch * 0.4);
              return (
                <g key={node.id} data-comparison-actor={node.id}>
                  <rect
                    x={x}
                    y={y}
                    width={cw}
                    height={ch}
                    rx="18"
                    fill={background}
                    stroke={foreground}
                    strokeOpacity=".45"
                  />
                  {asset ? (
                    <g
                      transform={`translate(${x + 28} ${y + 28})`}
                      data-architecture-artwork={asset.assetId}
                    >
                      <StandardArchitectureArtwork
                        assetId={asset.assetId}
                        kind={node.kind}
                        size={32}
                      />
                    </g>
                  ) : null}
                  {selection ? (
                    <g
                      transform={`translate(${x + cw / 2} ${y + ch * 0.23 + size / 2})`}
                    >
                      <ActorArtworkGraphic
                        selection={selection}
                        size={size}
                        theme={theme}
                      />
                    </g>
                  ) : (
                    <DiagramObjectGlyph
                      kind={node.kind}
                      x={x + cw / 2 - size / 2}
                      y={y + ch * 0.23}
                      size={size}
                      color={accent}
                    />
                  )}
                  {label(x + cw / 2, y + ch * 0.78, node.label, 36, cw - 32)}
                </g>
              );
            })}
          </g>
        ) : null}
        {phase
          ? instructional
            ? wrappedLabel(174, 65, phase.summary, 42, accent)
            : label(
                w / 2,
                unitStack ? 210 : actorArtwork ? 240 : 270,
                phase.summary,
                42,
                span,
                accent,
              )
          : null}
        {phase?.panels.map((panel, i) => {
          const x = portrait ? margin : margin + i * (panelW + 24);
          const y = instructional
            ? 245
            : unitStack
              ? 230
              : (responsive?.y ?? 305) + (portrait ? i * (panelH + 22) : 0);
          const color = palette[panel.tone];
          return (
            <g key={panel.title} data-comparison-panel={panel.type}>
              {panel.type !== "unit-stack-v1" && (
                <rect
                  x={x}
                  y={y}
                  width={panelW}
                  height={panelH}
                  rx="18"
                  fill={background}
                  stroke={color}
                  strokeWidth="2"
                />
              )}
              {label(
                x + panelW / 2,
                y + 52,
                panel.title,
                37,
                panelW - 42,
                color,
              )}
              {instructional &&
              (panel.type === "code" || panel.type === "statement") ? (
                <InstructionalPanel
                  panel={panel}
                  x={x}
                  y={y + 84}
                  width={panelW}
                  height={panelH - 104}
                  foreground={foreground}
                  background={background}
                  accent={color}
                  fontFamily={fontFamily}
                  lineSlots={Math.max(
                    1,
                    ...detail.phases.flatMap((p) =>
                      p.panels.map((item) =>
                        item.type === "code" ? item.lines.length : 0,
                      ),
                    ),
                  )}
                />
              ) : panel.type === "timeline" ? (
                <>
                  <IllustrativeTimeline
                    x={x + 26}
                    y={y + 110}
                    width={panelW - 52}
                    rowHeight={Math.min(
                      110,
                      (panelH - 155) / panel.rows.length,
                    )}
                    rows={panel.rows.map((row) => ({
                      label: row.label,
                      positions: row.positions,
                      color: palette[row.tone],
                    }))}
                    ink={foreground}
                    muted={foreground}
                    fontFamily={fontFamily}
                    reveal={reveal}
                  />
                  {label(
                    x + panelW / 2,
                    y + panelH - 25,
                    "Relative time →",
                    24,
                    panelW - 42,
                  )}
                </>
              ) : panel.type === "statement" ? (
                <foreignObject
                  x={x + 32}
                  y={y + 85}
                  width={panelW - 64}
                  height={panelH - 112}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      textAlign: "center",
                      height: "100%",
                      fontFamily,
                      fontSize: portrait ? 36 : 39,
                      lineHeight: 1.2,
                      color: foreground,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {panel.body}
                  </div>
                </foreignObject>
              ) : panel.type === "unit-stack-v1" ? (
                <UnitStackVisual
                  panel={panel}
                  previous={(() => {
                    const prior = detail.phases[active - 1]?.panels[0];
                    return prior?.type === "unit-stack-v1" ? prior : undefined;
                  })()}
                  rowCount={stackRows}
                  maxUnits={stackMaxUnits}
                  reveal={reveal}
                  x={x}
                  y={y + 84}
                  width={panelW}
                  height={panelH - 104}
                  foreground={foreground}
                  palette={palette}
                  fontFamily={fontFamily}
                />
              ) : (
                <AuthoredEvidencePanel
                  responsive={!!responsive}
                  panel={panel}
                  x={x}
                  y={y + 84}
                  width={panelW}
                  height={panelH - 104}
                  background={background}
                  foreground={foreground}
                  accent={accent}
                  fontFamily={fontFamily}
                />
              )}
            </g>
          );
        })}
        {phase
          ? instructional
            ? wrappedLabel(h - 98, 65, phase.note, 31)
            : label(
                w / 2,
                responsive ? h - 60 : portrait ? 1110 : 785,
                phase.note,
                31,
                span,
              )
          : null}
        {label(
          w / 2,
          responsive ? h - 24 : portrait ? 1190 : 850,
          footer,
          25,
          span,
        )}
      </svg>
    </div>
  );
}
