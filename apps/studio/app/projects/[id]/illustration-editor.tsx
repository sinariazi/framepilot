"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  IdSchema,
  ILLUSTRATION_MOTIONS,
  IllustrationMotionSchema,
  type IllustrationMotion,
  replaceSceneIllustration,
  type Asset,
  type IllustrationEditRequest,
  type ResolvedScene,
  type VideoManifest,
} from "@framepilot/schemas";
import {
  editIllustration,
  errorMessage,
  getIllustrationAsset,
  listIllustrations,
} from "../../../lib/studio-client";

type Illustration = Extract<Asset, { kind: "image" }>;

export function IllustrationEditor({
  manifest,
  entry,
  disabled,
  onEditingChange,
  onRefresh,
}: {
  manifest: VideoManifest;
  entry: ResolvedScene;
  disabled: boolean;
  onEditingChange: (editing: boolean) => void;
  onRefresh: () => Promise<void>;
}) {
  const [assetId, setAssetId] = useState("");
  const [motion, setMotion] = useState<IllustrationMotion>(
    entry.illustration?.motion ?? "static",
  );
  const [available, setAvailable] = useState<Asset[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<Illustration | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const life = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => controller.abort();
  }, []);
  const attached = manifest.assets.find(
    (asset) => asset.id === entry.illustration?.assetId,
  );
  function choose(id: string) {
    setAssetId(id);
    setCandidate(null);
    setLoaded(false);
    setError("");
  }
  async function discover(after?: string) {
    if (disabled || lock.current) return;
    const signal = life.current?.signal;
    if (!signal || signal.aborted) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const page = await listIllustrations(after, signal);
      if (signal.aborted) return;
      setAvailable(page.assets);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (!signal.aborted) setError(errorMessage(error));
    } finally {
      lock.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  async function lookup() {
    if (disabled || lock.current || !IdSchema.safeParse(assetId).success)
      return;
    const signal = life.current?.signal;
    if (!signal || signal.aborted) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setCandidate(null);
    setLoaded(false);
    try {
      const asset = await getIllustrationAsset(assetId, signal);
      if (signal.aborted) return;
      if (
        asset.id !== assetId ||
        asset.kind !== "image" ||
        asset.mimeType !== "image/png" ||
        asset.provenance.source !== "generated" ||
        asset.provenance.provider !== "comfyui" ||
        !asset.provenance.license
      )
        throw new Error("Unsupported illustration asset.");
      setCandidate(asset);
    } catch (error) {
      if (!signal.aborted) setError(errorMessage(error));
    } finally {
      lock.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }
  async function publish(action: "attach" | "remove") {
    if (
      disabled ||
      lock.current ||
      (action === "attach" && (!candidate || !loaded)) ||
      (action === "remove" && !attached)
    )
      return;
    const target = {
      expectedManifestId: manifest.id,
      sceneId: entry.scene.id,
    };
    const input: IllustrationEditRequest =
      action === "attach" && candidate
        ? {
            ...target,
            action: "attach",
            assetId: candidate.id,
            sha256: candidate.sha256,
            ...(motion !== "static" ||
            (attached?.id === candidate.id &&
              entry.illustration?.motion !== undefined &&
              entry.illustration.motion !== "static")
              ? { motion }
              : {}),
          }
        : { ...target, action: "remove" };
    if (
      !window.confirm(
        action === "remove"
          ? "Remove this illustration and restore the original typography? Narration and subtitles stay unchanged."
          : "Publish this illustration and selected camera motion? Narration and subtitles stay unchanged.",
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    onEditingChange(true);
    setError("");
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardLink = (event: MouseEvent) => {
      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (link) {
        event.preventDefault();
        event.stopPropagation();
        window.alert("Illustration update is pending in Media.");
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLink, true);
    try {
      const result = await editIllustration(manifest.revisionId, input);
      const expected = replaceSceneIllustration(
        manifest,
        input,
        result.manifest.id,
        input.action === "attach" ? (candidate ?? undefined) : undefined,
      );
      if (JSON.stringify(expected) !== JSON.stringify(result.manifest))
        throw new Error("Unexpected illustration successor.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      // A failed response may follow a committed transaction. Always reload
      // authoritative state; never retry the mutation automatically.
      try {
        await onRefresh();
      } finally {
        window.removeEventListener("beforeunload", warn);
        document.removeEventListener("click", guardLink, true);
        lock.current = false;
        onEditingChange(false);
        if (!life.current?.signal.aborted) setBusy(false);
      }
    }
  }
  return (
    <fieldset className="editor-fieldset" disabled={disabled || busy}>
      <legend>Scene illustration</legend>
      <p className="muted small">
        {attached
          ? "Illustration attached. Remove it to restore typography."
          : "Original typography is used until a verified image is attached."}
      </p>
      <button
        type="button"
        className="button secondary"
        onClick={() => void discover()}
      >
        {available === null
          ? "Browse registered illustrations"
          : "Refresh illustrations"}
      </button>
      {available !== null && (
        <>
          {available.length ? (
            <label className="field">
              Select registered illustration
              <select
                value={
                  available.some((asset) => asset.id === assetId) ? assetId : ""
                }
                onChange={(event) => choose(event.target.value)}
              >
                <option value="">Choose an illustration</option>
                {available.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.kind === "image"
                      ? asset.width + " × " + asset.height
                      : ""}{" "}
                    · {asset.createdAt.slice(0, 10)} · {asset.id}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="muted small">
              No registered illustrations on this page.
            </p>
          )}
          {nextCursor && (
            <button
              type="button"
              className="button secondary"
              onClick={() => void discover(nextCursor)}
            >
              Next illustrations
            </button>
          )}
        </>
      )}
      <label className="field">
        Registered illustration asset ID
        <input
          value={assetId}
          maxLength={128}
          onChange={(event) => choose(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="button secondary"
        disabled={!IdSchema.safeParse(assetId).success}
        onClick={() => void lookup()}
      >
        Inspect illustration
      </button>
      {candidate && (
        <div className="scene-narration">
          <Image
            key={candidate.id + candidate.sha256}
            unoptimized
            alt="Candidate illustration"
            width={candidate.width}
            height={candidate.height}
            src={
              "/api/v1/assets/" +
              encodeURIComponent(candidate.id) +
              "/illustration/" +
              candidate.sha256
            }
            style={{
              maxWidth: "100%",
              width: "auto",
              height: "auto",
              maxHeight: 240,
              objectFit: "contain",
            }}
            onLoad={() => setLoaded(true)}
            onError={() => {
              setLoaded(false);
              setError("Illustration preview could not be verified.");
            }}
          />
          <p className="muted small wrap-text">
            {candidate.width} × {candidate.height} ·{" "}
            {candidate.provenance.license}
          </p>
          <p className="muted small wrap-text">SHA-256: {candidate.sha256}</p>
          <label className="field">
            Camera movement
            <select
              value={motion}
              onChange={(event) =>
                setMotion(IllustrationMotionSchema.parse(event.target.value))
              }
            >
              {ILLUSTRATION_MOTIONS.map((mode) => (
                <option key={mode} value={mode}>
                  {mode.replaceAll("-", " ")}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small">
            Camera movement crops the edges of the image. Preview the frozen
            scene after publication.
          </p>
          <button
            type="button"
            className="button primary"
            disabled={
              !loaded ||
              (attached?.id === candidate.id &&
                motion === (entry.illustration?.motion ?? "static"))
            }
            onClick={() => void publish("attach")}
          >
            {attached?.id === candidate.id
              ? "Update camera movement"
              : attached
                ? "Replace illustration"
                : "Attach illustration"}
          </button>
        </div>
      )}
      {attached && (
        <button
          type="button"
          className="button secondary"
          onClick={() => void publish("remove")}
        >
          Remove illustration
        </button>
      )}
      {busy && <p role="status">Checking or updating illustration…</p>}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <p className="muted small">
        Only registered generated illustrations are supported. Each change
        creates a new frozen snapshot. Existing audio and subtitles are
        retained.
      </p>
    </fieldset>
  );
}
