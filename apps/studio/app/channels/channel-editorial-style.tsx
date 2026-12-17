"use client";

import { useEffect, useState } from "react";
import type { ChannelEditorialStyleView } from "@framepilot/schemas";
import { getChannelEditorialStyle } from "../../lib/creator-client";
import { errorMessage } from "../../lib/studio-client";

const labels = {
  "migration-pending": "Installation pending",
  missing: "Not configured",
  draft: "Draft · review required",
  stale: "Review required · channel changed",
  approved: "Approved",
} as const;

// Read-only projection of the canonical saved style, not a second editor.
// Normal Fast/Manual creation remains available even without a guide.
export function ChannelEditorialStyle({ channelId }: { channelId: string }) {
  const [view, setView] = useState<ChannelEditorialStyleView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void getChannelEditorialStyle(channelId, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setView(data); })
      .catch((cause) => { if (!controller.signal.aborted) setError(errorMessage(cause)); });
    return () => controller.abort();
  }, [channelId]);
  const saved = view?.editorialStyle;
  const style = saved?.style;
  return (
    <section aria-label="Channel style bible">
      <h3>Channel style bible</h3>
      {error ? <p role="status" className="muted">{error}</p> :
        !view ? <p role="status" className="muted">Loading editorial identity…</p> :
          <p role="status">{labels[view.status]}{style ? " · v" + style.version : ""}</p>}
      <p className="muted small">
        The permanent creative direction for ChatGPT-authored videos. Normal
        Fast and Manual production remain available. Style versions are reviewed
        and saved through the channel style consultant workflow.
      </p>
      {style && (
        <details>
          <summary>View complete saved style guide</summary>
          <p><strong>{style.identity.promise}</strong></p>
          <dl className="detail-list">
            <div><dt>Audience</dt><dd>{style.identity.audience}</dd></div>
            <div><dt>Storytelling</dt><dd>{style.storytelling.structure}</dd></div>
            <div><dt>Visual language</dt><dd>{style.artDirection.visualLanguage}</dd></div>
            <div><dt>Characters</dt><dd>{style.characterPolicy}</dd></div>
            <div><dt>Animation</dt><dd>{style.motion.objectActions}</dd></div>
            <div><dt>Artwork</dt><dd>{style.artwork.selectionPolicy}</dd></div>
            <div><dt>Voice</dt><dd>{style.storytelling.narration.voiceId} · {style.storytelling.narration.speed}×</dd></div>
          </dl>
          {style.capabilityGaps.length > 0 && <><h4>Capability gaps</h4><ul>{style.capabilityGaps.map((gap, i) => <li key={i}>{gap}</li>)}</ul></>}
          <details>
            <summary>Full versioned specification</summary>
            <pre style={{whiteSpace: "pre-wrap", overflowWrap: "anywhere"}}>{JSON.stringify(style, null, 2)}</pre>
            <p className="muted small" style={{overflowWrap: "anywhere"}}>SHA-256: {saved?.sha256}</p>
          </details>
        </details>
      )}
    </section>
  );
}
