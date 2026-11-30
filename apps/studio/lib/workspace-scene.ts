export type WorkspaceSceneSelection = {
  revisionId: string;
  sceneId: string | undefined;
};

// A copied scene ID in a different revision is not the same selection.
export function sceneIdForRevision(
  selection: WorkspaceSceneSelection | null,
  revisionId: string | undefined,
): string | undefined {
  return selection && selection.revisionId === revisionId
    ? selection.sceneId
    : undefined;
}

// Resolve against the caller's actual scene list (the unsaved draft or frozen snapshot).
export function resolveSceneId(
  scenes: readonly { id: string }[],
  requested: string | undefined,
): string | undefined {
  return scenes.find((scene) => scene.id === requested)?.id ?? scenes[0]?.id;
}

export function sceneStartFrame(
  scenes: readonly { scene: { id: string }; startFrame: number }[],
  requested: string | undefined,
): number {
  return (
    scenes.find((entry) => entry.scene.id === requested)?.startFrame ??
    scenes[0]?.startFrame ??
    0
  );
}
