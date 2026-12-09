"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { getProject, errorMessage } from "../../lib/studio-client";
import {
  getChannelBinding,
  type StoredChannel,
} from "../../lib/channel-client";

export function ChannelProjectBoundary({
  projectId,
  enabled,
  children,
}: {
  projectId: string;
  enabled: boolean;
  children: ReactNode;
}) {
  const [result, setResult] = useState<{
    projectId: string;
    binding?: StoredChannel | null;
    error?: string;
    title?: string;
  } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    void (async () => {
      try {
        const { project } = await getProject(projectId, undefined, signal);
        const binding = project.currentDraftRevisionId
          ? await getChannelBinding(project.currentDraftRevisionId, signal)
          : null;
        if (!signal.aborted)
          setResult({ projectId, binding, title: project.title });
      } catch (error) {
        if (!signal.aborted)
          setResult({ projectId, error: errorMessage(error) });
      }
    })();
    return () => controller.abort();
  }, [enabled, projectId]);
  if (!enabled) return children;
  if (!result || result.projectId !== projectId)
    return <p role="status">Checking channel identity…</p>;
  if (result.error)
    return (
      <p role="alert" className="notice error">
        {result.error}
      </p>
    );
  if (!result.binding) return children;
  const { profile, sha256 } = result.binding;
  return (
    <section className="panel">
      <p className="eyebrow">Locked channel draft</p>
      <h1>{result.title}</h1>
      <h2>
        {profile.theme.name} · version {profile.revision}
      </h2>
      <p className="notice">
        This draft is bound to an immutable channel profile. Generation and
        editing will be available after the profile-aware workflow is qualified.
      </p>
      <p>{profile.channel.audience}</p>
      <p>Voice: {profile.channel.narration.voiceId}</p>
      <p>Assets: {profile.channel.visual.allowedAssets.join(", ")}</p>
      {profile.channel.visual.editorialPack && (
        <p>
          Editorial pack v{profile.channel.visual.editorialPack.version}:{" "}
          {profile.channel.visual.editorialPack.allowedAssets.join(", ")}
        </p>
      )}
      <p>
        Preferred model: {profile.channel.preferredVisualModel} (no paid
        consent)
      </p>
      <details>
        <summary>Exact profile and fingerprint</summary>
        <p>
          <code>{sha256}</code>
        </p>
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {JSON.stringify(profile, null, 2)}
        </pre>
      </details>
      <Link className="button secondary" href="/channels">
        Back to channels
      </Link>
    </section>
  );
}
