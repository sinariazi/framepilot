"use client";
import { useRef, useState } from "react";
import { CreateNativeVideoRequestSchema } from "@framepilot/schemas";
import type { CreateNativeVideoRequest } from "@framepilot/schemas";
import { useRouter } from "next/navigation";
import { createNativeVideo } from "../../../../lib/native-theme-client";
import { listCreatorProjects } from "../../../../lib/creator-client";
import {
  checkProjectTitle,
  reviewExternalDirection,
  parseEditorialReview,
} from "../../../../lib/editorial-review-result";
export function EditorialDraftReview({
  allowPlanning,
}: {
  allowPlanning: boolean;
}) {
  const [external, setExternal] = useState(false);
  const [input, setInput] = useState<CreateNativeVideoRequest | null>(null);
  const [result, setResult] = useState<ReturnType<
    typeof parseEditorialReview
  > | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  const router = useRouter();
  const creationLocked = useRef(false);
  const [creating, setCreating] = useState(false);
  const [creationAttempted, setCreationAttempted] = useState(false);
  async function createDraft() {
    if (!result || !ack || busy || creationLocked.current) return;
    creationLocked.current = true;
    let submitted = false;
    setCreating(true);
    setError("");
    try {
      const request = CreateNativeVideoRequestSchema.parse(result.request);
      if (
        !request.authoredStoryboard ||
        request.automaticPrivateExport ||
        request.brief.documentaryVisualPolicy !==
          "authored-native-illustrated-v1"
      )
        throw new Error("Expected a manual illustrated draft.");
      await checkProjectTitle(request.title, (cursor) =>
        listCreatorProjects(request.channelId ?? null, cursor),
      );
      submitted = true;
      setCreationAttempted(true);
      const created = await createNativeVideo(request);
      if (created.binding.sha256 !== request.reference.sha256)
        throw new Error("Unexpected saved theme.");
      router.push("/projects/" + encodeURIComponent(created.projectId));
    } catch (e) {
      if (!submitted) {
        creationLocked.current = false;
        setError(
          e instanceof Error ? e.message : "Could not check the project title.",
        );
        return;
      }
      setError(
        (e instanceof Error ? e.message : "Creation failed") +
          " Check Videos before attempting another import; the request may have committed.",
      );
    } finally {
      setCreating(false);
    }
  }
  async function plan() {
    if (!allowPlanning || external || !input || busy || creationLocked.current)
      return;
    setBusy(true);
    setError("");
    setResult(null);
    setAck(false);
    try {
      const response = await fetch("/api/v1/creator-native-editorial-plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok)
        throw new Error(`Planning failed (HTTP ${response.status}).`);
      setResult(parseEditorialReview(await response.json()));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Planning failed");
    } finally {
      setBusy(false);
    }
  }
  function download() {
    if (!result || !ack) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result.request, null, 2)], {
        type: "application/json",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "reviewed-editorial-draft.json";
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="panel">
      <p>
        Load an authored native video request for a channel or standalone video.
        Completed directions are reviewed as supplied. Creating a draft requires
        a separate action.
      </p>
      <label>
        Authored request JSON{" "}
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy || creating || creationAttempted}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setExternal(false);
            setInput(null);
            setResult(null);
            setAck(false);
            setError("");
            if (!file) return;
            try {
              if (file.size > 2 * 1024 * 1024)
                throw new Error("Request exceeds 2 MiB");
              setBusy(true);
              const request = CreateNativeVideoRequestSchema.parse(
                JSON.parse(await file.text()),
              );
              const review = reviewExternalDirection(request);
              if (!review && !allowPlanning)
                throw new Error(
                  "Supply direction for every scene. Local planning is disabled.",
                );
              setExternal(!!review);
              setInput(request);
              setResult(review);
            } catch (err) {
              setError(
                err instanceof Error && err.name === "Error"
                  ? err.message
                  : "Invalid native video request.",
              );
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {input && <p>Topic: {input.brief.topic}</p>}
      {allowPlanning && !external && (
        <button
          className="button primary"
          disabled={!input || busy || creationAttempted}
          onClick={plan}
        >
          {busy
            ? "Planning locally…"
            : "Plan missing directions with local Ollama"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <h2>{external ? "Supplied directions" : "Draft decisions"}</h2>
          <pre style={{ whiteSpace: "pre-wrap" }}>
            {JSON.stringify(result.decisions, null, 2)}
          </pre>
          <h2>Semantic warnings</h2>
          <pre style={{ whiteSpace: "pre-wrap" }}>
            {JSON.stringify(result.qualityWarnings, null, 2)}
          </pre>
          <p>
            Physical, temporal and rendered review require measured production
            media. Publication HOLD.
          </p>
          <label>
            <input
              type="checkbox"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
            />{" "}
            I reviewed the draft decisions and warnings.
          </label>
          <button
            className="button secondary"
            disabled={!ack}
            onClick={download}
          >
            Save reviewed draft JSON
          </button>
          <button
            className="button primary"
            disabled={!ack || busy || creating || creationAttempted}
            onClick={createDraft}
          >
            {creating ? "Creating draft…" : "Create reviewed draft project"}
          </button>
          <p>
            Creates an unapproved project using the existing authored import
            transaction. Final approval remains separate.
          </p>
        </>
      )}
    </section>
  );
}
