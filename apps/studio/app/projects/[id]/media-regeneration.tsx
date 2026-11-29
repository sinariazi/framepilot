"use client";
import { useEffect, useRef, useState } from "react";
import { MediaRegenerationResponseSchema, SubmitJobResponseSchema, type MediaRegenerationResponse, type VideoManifest } from "@framepilot/schemas";
import { apiRequest, cancelGeneration, errorMessage } from "../../../lib/studio-client";

export function MediaRegeneration({manifest, onRefresh}: {manifest: VideoManifest; onRefresh: () => Promise<void>}) {
  const [sceneId, setSceneId] = useState(manifest.scenes[0]?.scene.id ?? "");
  const [result, setResult] = useState<MediaRegenerationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const lock = useRef(false);
  const active = result?.job.status === "queued" || result?.job.status === "running";
  const route = "revisions/" + manifest.revisionId + "/media-regeneration";
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const value = await apiRequest(route, MediaRegenerationResponseSchema.nullable(), {signal: controller.signal});
        if (controller.signal.aborted || lock.current) return;
        setResult(value);
        setLoading(false);
        if (value?.job.status === "queued" || value?.job.status === "running") timer = setTimeout(() => void poll(), 1000);
      } catch (error) {
        if (controller.signal.aborted) return;
        setError(errorMessage(error));
        setLoading(true);
        timer = setTimeout(() => void poll(), 3000);
      }
    }
    void poll();
    return () => { controller.abort(); if (timer !== undefined) clearTimeout(timer); };
  }, [route, busy, refresh]);
  async function act(mode: "captions" | "narration" | "cancel") {
    if (lock.current || loading) return;
    if (mode !== "cancel" && !window.confirm("Regenerate selected scene media? Manual captions in this scene will be replaced. Other scenes remain unchanged.")) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (mode === "cancel" && result) await cancelGeneration(result.job.id);
      else if (mode !== "cancel") await apiRequest(route, SubmitJobResponseSchema, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({expectedManifestId: manifest.id, sceneId, mode})});
    } catch (error) { setError(errorMessage(error)); }
    finally { setLoading(true); lock.current = false; setBusy(false); setRefresh((n) => n+1); }
  }
  const stale = result?.job.status === "completed" && result.request.expectedManifestId === manifest.id;
  return <div className="generation-status">
    <h3>Regenerate selected scene media</h3>
    <p className="muted small">Caption regeneration reuses audio. Narration regeneration uses the original preparation voice and speed, then aligns new captions. Both replace manual captions only in the selected scene.</p>
    <label className="field">Scene<select value={sceneId} disabled={busy || active || loading} onChange={(e) => setSceneId(e.target.value)}>{manifest.scenes.map((entry, i) => <option key={entry.scene.id} value={entry.scene.id}>Scene {i+1} · {entry.scene.id}</option>)}</select></label>
    <div className="generation-actions">
      <button type="button" className="button secondary" disabled={busy || active || loading || stale} onClick={() => void act("captions")}>Regenerate captions</button>
      <button type="button" className="button secondary" disabled={busy || active || loading || stale} onClick={() => void act("narration")}>Regenerate narration and captions</button>
      {active && <button type="button" className="button secondary" disabled={busy || loading || !!result?.job.cancelRequestedAt} onClick={() => void act("cancel")}>Cancel regeneration</button>}
      <button type="button" className="button secondary" disabled={busy} onClick={() => {setRefresh((n) => n+1); void onRefresh();}}>Refresh media</button>
    </div>
    {result && <p role="status">{result.request.sceneId} · {result.request.mode} · {result.job.status} · {result.job.progress}% {result.job.errorCode ?? ""}</p>}
    {stale && <p role="status">Regeneration completed. Refresh media to load the new snapshot.</p>}
    {error && <p role="alert" className="notice error">{error}</p>}
  </div>;
}
