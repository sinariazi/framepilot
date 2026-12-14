"use client";

import { useEffect, useState, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CreateChannelDraftRequestSchema,
  type StoredNativeThemeV1,
  type StoredCreatorChannelV1,
} from "@framepilot/schemas";
import {
  getCreatorChannel,
  createGroupedChannelDraft,
} from "../../../lib/creator-client";
import {
  getChannelProfileVersion,
  createChannelDraft,
  type StoredChannel,
} from "../../../lib/channel-client";
import {
  readCreatorThemeCatalog,
  themeReferenceKey,
  type CreatorThemeOption,
} from "../../../lib/creator-theme-library";
import { errorMessage, StudioApiError } from "../../../lib/studio-client";
import { getNativeTheme } from "../../../lib/native-theme-client";
import { NewProjectForm } from "./new-project-form";

export function CreatorDraftForm({
  channelId,
  authoring,
}: {
  channelId: string | null;
  authoring: boolean;
}) {
  const router = useRouter();
  const [channel, setChannel] = useState<StoredCreatorChannelV1 | null>(null);
  const [options, setOptions] = useState<CreatorThemeOption[]>([]);
  const [selection, setSelection] = useState("");
  const [profile, setProfile] = useState<StoredChannel | null>(null);
  const [native, setNative] = useState<StoredNativeThemeV1 | null>(null);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [orientation, setOrientation] = useState("landscape");
  const [duration, setDuration] = useState("60");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const catalog = await readCreatorThemeCatalog(
          authoring,
          controller.signal,
        );
        const profiles = catalog.filter(
          (t) => t.kind === "profile" || t.kind === "native",
        );
        const saved =
          channelId === null
            ? null
            : await getCreatorChannel(channelId, controller.signal);
        const choices = saved
          ? saved.channel.themes.flatMap((reference) => {
              const option = profiles.find(
                (p) =>
                  themeReferenceKey(p.reference) ===
                  themeReferenceKey(reference),
              );
              return option ? [option] : [];
            })
          : profiles;
        if (controller.signal.aborted) return;
        setChannel(saved);
        setOptions(choices);
        const preferred = choices.find(
          (t) => t.reference.presetId === saved?.channel.defaultPresetId,
        );
        // Never silently substitute for a default that is not yet a compatible profile.
        setSelection(preferred ? themeReferenceKey(preferred.reference) : "");
      } catch (e) {
        if (!controller.signal.aborted) setError(errorMessage(e));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [channelId, authoring]);
  const selected = options.find(
    (t) => themeReferenceKey(t.reference) === selection,
  );
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    if (selected.kind === "native") {
      void getNativeTheme(
        selected.reference.presetId,
        selected.reference.presetVersion,
        controller.signal,
      )
        .then((stored) => {
          if (controller.signal.aborted) return;
          if (
            stored.sha256 !== selected.reference.sha256 ||
            stored.preset.theme.id !== selected.reference.presetId ||
            stored.preset.revision !== selected.reference.presetVersion
          )
            throw Error("Saved native theme fingerprint mismatch.");
          setNative(stored);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(errorMessage(e));
        });
      return () => controller.abort();
    }
    void getChannelProfileVersion(
      selected.reference.presetId,
      selected.reference.presetVersion,
      controller.signal,
    )
      .then((stored) => {
        if (controller.signal.aborted) return;
        if (
          stored.sha256 !== selected.reference.sha256 ||
          stored.profile.theme.id !== selected.reference.presetId ||
          stored.profile.revision !== selected.reference.presetVersion
        )
          throw Error("Saved theme fingerprint mismatch.");
        setProfile(stored);
        setDuration(String(stored.profile.channel.shortDefaultSec));
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [selected]);
  const exact =
    profile &&
    selected &&
    profile.sha256 === selected.reference.sha256 &&
    profile.profile.theme.id === selected.reference.presetId &&
    profile.profile.revision === selected.reference.presetVersion;
  const seconds = Number(duration);
  const validDuration =
    Number.isInteger(seconds) &&
    ((seconds >= 5 && seconds <= 120) || (seconds >= 900 && seconds <= 1200));
  const parsed =
    exact && validDuration && topic.trim()
      ? CreateChannelDraftRequestSchema.safeParse({
          title,
          request: {
            profile: {
              presetId: selected.reference.presetId,
              presetVersion: selected.reference.presetVersion,
            },
            topic,
            kind: seconds <= 120 ? "short" : "documentary",
            targetDurationSec: seconds,
            format:
              orientation === "portrait"
                ? { width: 1080, height: 1920, fps: 30 }
                : { width: 1920, height: 1080, fps: 30 },
          },
          expectedSha256: selected.reference.sha256,
        })
      : null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed?.success || lock.current || pending || uncertain) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      const created =
        channelId === null
          ? await createChannelDraft(parsed.data)
          : await createGroupedChannelDraft(channelId, parsed.data);
      if (created.binding.sha256 !== parsed.data.expectedSha256)
        throw Error("Unexpected saved profile.");
      router.push("/projects/" + encodeURIComponent(created.projectId));
    } catch (e) {
      const unknown = !(e instanceof StudioApiError) || e.status >= 500;
      setUncertain(unknown);
      lock.current = unknown;
      setPending(false);
      setError(errorMessage(e));
    }
  }
  if (
    native &&
    selected?.kind === "native" &&
    native.sha256 === selected.reference.sha256 &&
    native.preset.theme.id === selected.reference.presetId &&
    native.preset.revision === selected.reference.presetVersion
  )
    return (
      <>
        <section className="panel">
          <h2>{channel?.channel.name ?? "Standalone video"}</h2>
          <p>
            Native production theme: {native.preset.theme.name} · v
            {native.preset.revision}
          </p>
          <p className="muted small">
            Fast uses the existing local automatic workflow; Manual uses the
            detailed editing workflow. The exact theme remains pinned to this
            project.
          </p>
        </section>
        <NewProjectForm
          key={native.sha256}
          nativeTheme={native}
          channelId={channelId ?? undefined}
          onChangeTheme={() => {
            setNative(null);
            setSelection("");
            setError("");
          }}
        />
      </>
    );
  return (
    <form className="creation-layout" onSubmit={submit}>
      <section className="panel form-panel">
        <h2>
          {channel?.channel.name ??
            (channelId === null ? "Standalone video" : "Channel video")}
        </h2>
        <p className="notice">
          Choose a native production theme for Fast or Manual, or an older saved
          profile for an authoring-only draft. Locked profiles cannot submit AI
          jobs.
        </p>
        {loading && <p role="status">Loading saved themes…</p>}
        {!loading && !options.length && (
          <p className="notice">
            No compatible saved theme.{" "}
            <Link href="/channels/native-themes">Manage production themes</Link>
            . Brand-only presets remain library references.
          </p>
        )}
        <fieldset disabled={loading || pending || uncertain}>
          <label className="field">
            Saved theme
            <select
              required
              value={selection}
              onChange={(e) => {
                setProfile(null);
                setNative(null);
                setError("");
                setSelection(e.target.value);
              }}
            >
              <option value="">Choose a theme</option>
              {options.map((t) => (
                <option
                  key={themeReferenceKey(t.reference)}
                  value={themeReferenceKey(t.reference)}
                >
                  {t.label} · v{t.reference.presetVersion}
                  {t.kind === "native" ? " (production)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Project name
            <input
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="field">
            Video topic
            <textarea
              required
              maxLength={500}
              rows={3}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label className="field">
            Target duration (seconds)
            <input
              required
              type="number"
              min={5}
              max={1200}
              step={1}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
            <span className="muted small">5–120 or 900–1200 seconds.</span>
          </label>
          <label className="field">
            Aspect ratio
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value)}
            >
              <option value="landscape">Landscape · 16:9</option>
              <option value="portrait">Portrait · 9:16</option>
            </select>
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="notice error">
            {error}
            {uncertain
              ? " Creation may have succeeded. Check the library before retrying."
              : ""}
          </p>
        )}
        <div className="form-actions">
          <Link
            className="button secondary"
            href={channelId === null ? "/standalone" : "/channels"}
          >
            Back to library
          </Link>
          <button
            className="button primary"
            type="submit"
            disabled={!parsed?.success || pending || uncertain || loading}
          >
            {pending ? "Creating…" : "Create locked draft"}
          </button>
        </div>
      </section>
      <aside className="panel form-preview">
        <h2>Exact theme snapshot</h2>
        {exact && profile ? (
          <>
            <h3>
              {profile.profile.theme.name} · v{profile.profile.revision}
            </h3>
            <div
              className={"theme-preview " + orientation}
              style={{
                backgroundColor: profile.profile.theme.background,
                color: profile.profile.theme.foreground,
              }}
            >
              <strong>{profile.profile.theme.name}</strong>
            </div>
            <p>{profile.profile.channel.audience}</p>
            <p>
              Voice: {profile.profile.channel.narration.voiceId} ·{" "}
              {profile.profile.channel.tone}
            </p>
            <details>
              <summary>Theme fingerprint</summary>
              <code style={{ overflowWrap: "anywhere" }}>{profile.sha256}</code>
            </details>
          </>
        ) : (
          <p className="muted">
            Select a saved theme to load its exact version.
          </p>
        )}
      </aside>
    </form>
  );
}
