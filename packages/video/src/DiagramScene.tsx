import {
  conceptualDetailStart,
  queueBufferingWindows,
  retryTimingWindows,
  commitRedeliveryWindows,
  stateSequenceWindows,
  comparisonWindows,
  flowWindows,
  type Scene,
} from "@framepilot/schemas";
import { useCurrentFrame } from "remotion";
import type { SceneViewProps } from "./contracts.ts";
import { graphLayout, edgeEndpoints, stagedProgress } from "./geometry.ts";
import { frameProgress } from "./animation.ts";
import { diagramViewport, fitText, themeTokens } from "./layout.ts";
import { SceneCanvas } from "./SceneCanvas.tsx";
import { ObjectDiagramVisual } from "./ObjectDiagramVisual.tsx";
import {
  ConceptualArchitectureDiagram,
  isCacheConceptualProjection,
} from "./ConceptualArchitectureDiagram.tsx";
import { AuthoredRoutedFlowVisual } from "./AuthoredRoutedFlowVisual.tsx";
import { AuthoredFlowVisual } from "./AuthoredFlowVisual.tsx";
import { AuthoredComparisonVisual } from "./AuthoredComparisonVisual.tsx";
import { AuthoredStateSequenceVisual } from "./AuthoredStateSequenceVisual.tsx";
import { CommitRedeliveryVisual } from "./CommitRedeliveryVisual.tsx";
import { RetryTimingVisual } from "./RetryTimingVisual.tsx";
import { QueueBufferingVisual } from "./QueueBufferingVisual.tsx";
import { IllustratedTransportVisual } from "./IllustratedTransportVisual.tsx";

type Diagram = Extract<Scene, { type: "diagram" }>;

export function DiagramVisual({
  scene,
  theme,
  format,
  contentViewport,
  durationInFrames,
  technicalState,
  technicalSpatial,
  captions,
  frame,
}: SceneViewProps<Diagram> & { frame: number }) {
  if ("objectVersion" in scene.props) {
    if (scene.objectAnimation && scene.objectAnimation.fps !== format.fps)
      throw new Error("Animation frame rate does not match the scene format.");
    if (scene.conceptualDetail?.kind === "flow-v2")
      return (
        <AuthoredRoutedFlowVisual
          diagram={scene.props}
          actorArtwork={scene.actorArtwork}
          contentViewport={contentViewport}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          windows={
            captions?.length
              ? flowWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (scene.conceptualDetail?.kind === "flow-v1")
      return (
        <AuthoredFlowVisual
          diagram={scene.props}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          windows={
            captions?.length
              ? flowWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (
      scene.conceptualDetail?.kind === "comparison-v1" ||
      scene.conceptualDetail?.kind === "comparison-v2"
    )
      return (
        <AuthoredComparisonVisual
          diagram={scene.props}
          actorArtwork={scene.actorArtwork}
          contentViewport={contentViewport}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          windows={
            captions?.length
              ? comparisonWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (scene.conceptualDetail?.kind === "state-sequence-v1")
      return (
        <AuthoredStateSequenceVisual
          diagram={scene.props}
          actorArtwork={scene.actorArtwork}
          contentViewport={contentViewport}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          windows={
            captions?.length
              ? stateSequenceWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (scene.conceptualDetail?.kind === "commit-redelivery-v1")
      return (
        <CommitRedeliveryVisual
          diagram={scene.props}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          timing={
            captions?.length
              ? commitRedeliveryWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (scene.conceptualDetail?.kind === "retry-timing-v1")
      return (
        <RetryTimingVisual
          diagram={scene.props}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          plan={scene.objectAnimation?.plan}
          timing={
            captions?.length
              ? retryTimingWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (scene.conceptualDetail?.kind === "queue-buffering-v1")
      return (
        <QueueBufferingVisual
          diagram={scene.props}
          detail={scene.conceptualDetail}
          theme={theme}
          format={format}
          frame={frame}
          plan={scene.objectAnimation?.plan}
          timing={
            captions?.length
              ? queueBufferingWindows(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                  durationInFrames,
                )
              : undefined
          }
        />
      );
    if (
      scene.visualIntent === "conceptual-v1" &&
      scene.props.artworkPresentation?.version === 2 &&
      isCacheConceptualProjection(scene.props)
    )
      return (
        <ConceptualArchitectureDiagram
          diagram={scene.props}
          theme={theme}
          format={format}
          frame={frame}
          plan={scene.objectAnimation?.plan}
          detail={scene.conceptualDetail}
          detailStart={
            scene.conceptualDetail && captions?.length
              ? conceptualDetailStart(
                  scene.conceptualDetail,
                  captions,
                  format.fps,
                )
              : undefined
          }
        />
      );
    if (scene.props.transportPresentation)
      return (
        <IllustratedTransportVisual
          diagram={scene.props}
          theme={theme}
          format={format}
          durationInFrames={durationInFrames}
          frame={frame}
          animationPlan={scene.objectAnimation?.plan}
        />
      );
    return (
      <ObjectDiagramVisual
        diagram={scene.props}
        theme={theme}
        format={format}
        durationInFrames={durationInFrames}
        frame={frame}
        animationPlan={scene.objectAnimation?.plan}
        technicalState={technicalState}
        technicalSpatial={technicalSpatial}
      />
    );
  }
  const { title, layout, nodes, edges, animation } = scene.props;
  const tokens = themeTokens(theme);
  const viewport = diagramViewport(format, layout);
  const w = viewport.width,
    h = viewport.height;
  const positions = graphLayout(
    nodes.map((node) => node.id),
    viewport.layout,
    w - 40,
    h - 40,
  ).map((node) => ({ ...node, x: node.x + 20, y: node.y + 20 }));
  const byId = new Map(positions.map((node) => [node.id, node]));
  const markerId = "arrow-" + scene.id;
  const flow = frameProgress(
    frame,
    0,
    Math.min(durationInFrames - 1, Math.round(format.fps * 1.6)),
  );
  return (
    <SceneCanvas theme={theme} format={format} title={title}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "100%" }}
        role="img"
        aria-label={title}
      >
        <defs>
          <marker
            id={markerId}
            markerWidth={8}
            markerHeight={8}
            refX={7}
            refY={4}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0 0 L8 4 L0 8 Z" fill={tokens.accent} />
          </marker>
        </defs>
        {edges.map((edge, i) => {
          const a = byId.get(edge.from),
            b = byId.get(edge.to);
          if (!a || !b) throw new Error("Unresolved diagram edge.");
          const ends = edgeEndpoints(a, b);
          const p =
            animation === "flow"
              ? stagedProgress(
                  frame,
                  durationInFrames,
                  i,
                  edges.length,
                  format.fps,
                )
              : flow;
          const x = ends.from.x + (ends.to.x - ends.from.x) * p,
            y = ends.from.y + (ends.to.y - ends.from.y) * p;
          return (
            <line
              key={edge.from + ":" + edge.to}
              x1={ends.from.x}
              y1={ends.from.y}
              x2={x}
              y2={y}
              stroke={tokens.accent}
              strokeWidth={3}
              opacity={p === 0 ? 0 : 1}
              markerEnd={`url(#${markerId})`}
            />
          );
        })}
        {positions.map((node, i) => {
          const label = nodes[i]!.label;
          const opacity = stagedProgress(
            frame,
            durationInFrames,
            i,
            positions.length,
            format.fps,
          );
          const fontSize = fitText(
            label,
            node.width - 14,
            node.height - 8,
            24,
            1.1,
          );
          return (
            <g key={node.id} opacity={opacity}>
              <rect
                x={node.x - node.width / 2}
                y={node.y - node.height / 2}
                width={node.width}
                height={node.height}
                rx={Math.min(12, node.height / 6)}
                fill={tokens.background}
                stroke={tokens.accent}
                strokeWidth={3}
              />
              <foreignObject
                x={node.x - node.width / 2 + 7}
                y={node.y - node.height / 2 + 4}
                width={Math.max(1, node.width - 14)}
                height={Math.max(1, node.height - 8)}
              >
                <div
                  style={{
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    textAlign: "center",
                    overflow: "hidden",
                    overflowWrap: "anywhere",
                    fontFamily: tokens.fontFamily,
                    fontSize,
                    color: tokens.foreground,
                    fontWeight: 600,
                    lineHeight: 1.1,
                  }}
                >
                  {label}
                </div>
              </foreignObject>
            </g>
          );
        })}
      </svg>
    </SceneCanvas>
  );
}
export function DiagramScene(props: SceneViewProps<Diagram>) {
  return <DiagramVisual {...props} frame={useCurrentFrame()} />;
}
