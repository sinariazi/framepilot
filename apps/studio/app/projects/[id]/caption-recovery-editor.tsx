"use client";
import { useState } from "react";
import type { RevisionDetailResponse } from "@framepilot/schemas";
import { errorMessage, saveCaptionRecovery } from "../../../lib/studio-client";

type Issue = NonNullable<RevisionDetailResponse["captionIssues"]>[number];
const spacing = (text: string) => text.trim().replace(/\s+/gu, " ");

export function CaptionRecoveryEditor({
  revisionId,
  issue,
  onSaved,
}: {
  revisionId: string;
  issue: Issue & { recovery: NonNullable<Issue["recovery"]> };
  onSaved: () => Promise<void>;
}) {
  const evidence = issue.recovery;
  const [texts, setTexts] = useState(evidence.rawCues.map((cue) => cue.text));
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matches =
    spacing(texts.join(" ")) === spacing(issue.script) &&
    texts.every((text) => text.trim().length > 0 && text.trim().length <= 120);
  async function save() {
    if (!matches || !confirmed || busy) return;
    setBusy(true);
    setError("");
    try {
      await saveCaptionRecovery(revisionId, {
        sceneId: issue.sceneId,
        audioAssetId: evidence.audioAssetId,
        audioSha256: evidence.audioSha256,
        rawSha256: evidence.rawSha256,
        confirmed: true,
        texts,
      });
      await onSaved();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="storyboard-review">
      <p>
        Listen to the complete recording above. Correct each cue only to match
        the words spoken during its displayed time. The combined cues must
        exactly reproduce the approved narration, including numbers and
        punctuation. Timing and the original recognition are retained.
      </p>
      {evidence.rawCues.map((cue, i) => (
        <label className="field" key={cue.id}>
          {(cue.startMs / 1000).toFixed(2)}–{(cue.endMs / 1000).toFixed(2)} s ·
          Raw: {cue.text}
          <textarea
            rows={2}
            maxLength={120}
            value={texts[i]}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              setTexts((previous) =>
                previous.map((text, index) => (index === i ? value : text)),
              );
              setConfirmed(false);
            }}
          />
        </label>
      ))}
      <p role="status">
        {matches
          ? "Corrected text matches the approved narration."
          : "Combined cue text must match the approved narration exactly."}
      </p>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={!matches || busy}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        I listened to this exact recording and verified every corrected cue,
        including numbers, negation, and its measured time window.
      </label>
      <button
        type="button"
        disabled={!matches || !confirmed || busy}
        onClick={() => void save()}
      >
        {busy ? "Saving verification…" : "Save verified captions"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
