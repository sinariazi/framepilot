"use client";
import { useState } from "react";
import type { VideoManifest } from "@framepilot/schemas";
import { inspectEditorialProduction } from "@framepilot/video/editorial-production-review";
export function EditorialProductionReview({
  manifest,
}: {
  manifest: VideoManifest;
}) {
  const entries = manifest.scenes.filter(
    (e) =>
      e.illustratedMotion?.source.composition.storybook?.direction
        ?.compositionPlan?.coordinated,
  );
  const [report, setReport] = useState<{
    manifestId: string;
    revisionId: string;
    rows: {
      sceneId: string;
      audioSha256: string;
      review: ReturnType<typeof inspectEditorialProduction>;
    }[];
  } | null>(null);
  const [error, setError] = useState("");
  if (!entries.length) return null;
  const current = report?.manifestId === manifest.id ? report : null;
  function calculate() {
    setError("");
    setReport(null);
    try {
      const rows = entries.map((e) => {
        const source = e.illustratedMotion!.source;
        if (
          source.revisionId !== manifest.revisionId ||
          source.sceneId !== e.scene.id
        )
          throw new Error("Binding mismatch");
        return {
          sceneId: e.scene.id,
          audioSha256: source.audioSha256,
          review: inspectEditorialProduction(source),
        };
      });
      setReport({
        manifestId: manifest.id,
        revisionId: manifest.revisionId,
        rows,
      });
    } catch {
      setError("Could not calculate diagnostics for this manifest.");
    }
  }
  function save() {
    if (!current) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, ...current }, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `editorial-review-${manifest.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="notice">
      <h3>Editorial production diagnostics</h3>
      <p>
        Derived from the frozen manifest. Audio bytes and rendered framing are
        not independently verified. Editorial approval remains separate.
      </p>
      <button type="button" onClick={calculate}>
        Calculate production diagnostics
      </button>
      {error && <p role="alert">{error}</p>}
      {current && (
        <>
          <button type="button" onClick={save}>
            Save diagnostic report
          </button>
          {current.rows.map((row) => (
            <details key={row.sceneId}>
              <summary>
                {row.sceneId}: {row.review.physical.warnings.length} physical
                warning groups, {row.review.temporal.warnings.length} temporal
                warnings
              </summary>
              <pre>{JSON.stringify(row.review, null, 2)}</pre>
            </details>
          ))}
        </>
      )}
    </section>
  );
}
