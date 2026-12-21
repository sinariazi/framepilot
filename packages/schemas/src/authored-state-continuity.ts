import type { Scene } from "./scenes.ts";

// Explicit editorial continuity, never an inferred execution simulation.
// Each continued scene carries its opening independently for modular rendering.
export function stateContinuityIssue(scene: Scene, previous?: Scene) {
  if (
    scene.type !== "diagram" ||
    scene.conceptualDetail?.kind !== "state-sequence-v1" ||
    !scene.conceptualDetail.continuity
  )
    return;
  const detail = scene.conceptualDetail;
  const opening = detail.continuity!;
  if (
    !previous ||
    previous.id !== opening.previousSceneId ||
    previous.type !== "diagram" ||
    previous.conceptualDetail?.kind !== "state-sequence-v1" ||
    previous.conceptualDetail.presentation !== "mechanism-board-v1" ||
    !("objectVersion" in previous.props) ||
    !("objectVersion" in scene.props) ||
    previous.actorArtwork?.version !== 2 ||
    scene.actorArtwork?.version !== 2
  )
    return "Continuation requires the immediately preceding pinned mechanism board.";
  const prior = previous.conceptualDetail;
  if (prior.motion !== detail.motion)
    return "Continued mechanism boards must preserve motion policy.";
  if (prior.direction !== detail.direction)
    return "Continued mechanism boards must preserve shot direction.";
  if (prior.rows.length !== detail.rows.length)
    return "Continued mechanism board actor count must remain stable.";
  for (const [i, row] of detail.rows.entries()) {
    const before = prior.rows[i];
    const a = previous.props.nodes.find((n) => n.id === row.nodeId);
    const b = scene.props.nodes.find((n) => n.id === row.nodeId);
    const artA = previous.actorArtwork.nodes.find(
      (n) => n.nodeId === row.nodeId,
    );
    const artB = scene.actorArtwork.nodes.find((n) => n.nodeId === row.nodeId);
    if (
      !before ||
      before.nodeId !== row.nodeId ||
      !a ||
      !b ||
      a.label !== b.label ||
      a.kind !== b.kind ||
      !artA ||
      !artB ||
      artA.assetId !== artB.assetId ||
      artA.sha256 !== artB.sha256
    )
      return "Continued mechanism boards must preserve actor order, identity, labels and pinned artwork.";
    const final = before.cells.at(-1);
    const initial = opening.opening[i]?.cell;
    if (
      !final ||
      !initial ||
      final.text !== initial.text ||
      final.tone !== initial.tone
    )
      return "Continuation opening must match the preceding board's final authored state.";
  }
  const aMechanism = prior.mechanism;
  const bMechanism = detail.mechanism;
  if (!!aMechanism !== !!bMechanism)
    return "Continued boards must preserve connected mechanism geometry.";
  if (aMechanism && bMechanism) {
    if (aMechanism.composition?.layout !== bMechanism.composition?.layout)
      return "Continued mechanisms must preserve their composition layout.";
    if (
      aMechanism.links.length !== bMechanism.links.length ||
      aMechanism.links.some((link, i) => {
        const next = bMechanism.links[i];
        return (
          !next ||
          link.from !== next.from ||
          link.to !== next.to ||
          link.phases.at(-1)?.mode !== next.openingMode
        );
      })
    )
      return "Continued mechanisms must preserve the prior link modes.";
    if (
      aMechanism.occupancy.length !== bMechanism.occupancy.length ||
      aMechanism.occupancy.some((o, i) => {
        const next = bMechanism.occupancy[i];
        return (
          !next ||
          o.nodeId !== next.nodeId ||
          o.label !== next.label ||
          o.capacity !== next.capacity ||
          o.used.at(-1) !== next.openingUsed
        );
      })
    )
      return "Continued mechanisms must preserve prior occupancy and capacity.";
  }
  const edgeKey = (edge: object) =>
    JSON.stringify(edge, Object.keys(edge).sort());
  if (
    JSON.stringify(previous.props.edges.map(edgeKey).sort()) !==
    JSON.stringify(scene.props.edges.map(edgeKey).sort())
  )
    return "Continued mechanism boards must preserve graph relationships.";
}
