"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ActiveChannelProfileSchema,
  ActiveVisualModelSchema,
  ChannelProfileV1Schema,
  VISUAL_MODEL_LABELS,
} from "@framepilot/schemas";
import tech from "../../../../examples/channel-systems-of-tomorrow.json";
import human from "../../../../examples/channel-the-human-paradox.json";
import {
  channelHistory,
  createChannelDraft,
  listChannels,
  saveChannel,
  type StoredChannel,
} from "../../lib/channel-client";
import { errorMessage } from "../../lib/studio-client";

export function ChannelManager() {
  const [profiles, setProfiles] = useState<StoredChannel[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [versions, setVersions] = useState<StoredChannel[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [selected, setSelected] = useState<StoredChannel | null>(null);
  const [editor, setEditor] = useState("");
  const [base, setBase] = useState<StoredChannel | null>(null);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState<"short" | "documentary">("documentary");
  const [portrait, setPortrait] = useState(false);
  const [busy, setBusy] = useState(true);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [projectId, setProjectId] = useState("");
  const lock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void listChannels(undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setProfiles(result.profiles);
        setCursor(result.nextCursor);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);

  async function perform(action: () => Promise<void>, write = false) {
    if (busy || lock.current || (write && uncertain)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(
        errorMessage(e) +
          (write ? " Reload and inspect saved state before retrying." : ""),
      );
      if (write) setUncertain(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function select(profile: StoredChannel) {
    const history = await channelHistory(profile.profile.theme.id);
    setVersions(history.versions);
    setBefore(history.nextBefore);
    setSelected(profile);
    setEditor("");
    setBase(null);
  }

  function edit(profile: StoredChannel) {
    setBase(profile);
    setEditor(
      JSON.stringify(
        {
          ...profile.profile,
          revision: profile.profile.revision + 1,
        },
        null,
        2,
      ),
    );
  }

  function seed(value: unknown) {
    setBase(null);
    const profile = ChannelProfileV1Schema.parse(value);
    profile.channel.preferredVisualModel = "qwen3:4b";
    setEditor(JSON.stringify(profile, null, 2));
  }

  let parsed: ReturnType<typeof ChannelProfileV1Schema.safeParse> | undefined;
  try {
    parsed = ChannelProfileV1Schema.safeParse(JSON.parse(editor));
  } catch {
    // Invalid JSON remains editable.
  }
  const valid =
    parsed?.success &&
    ActiveChannelProfileSchema.safeParse(parsed.data).success &&
    (base
      ? parsed.data.theme.id === base.profile.theme.id &&
        parsed.data.revision === base.profile.revision + 1
      : parsed.data.revision === 1);
  const activePreference =
    selected &&
    ActiveVisualModelSchema.safeParse(
      selected.profile.channel.preferredVisualModel,
    ).success;
  const duration =
    selected?.profile.channel[
      kind === "short" ? "shortDefaultSec" : "documentaryDefaultSec"
    ];

  return (
    <div className="brand-layout">
      <section className="panel">
        <h2>Channel library</h2>
        {profiles.map((item) => (
          <p key={item.profile.theme.id}>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => {
                if (
                  editor &&
                  !window.confirm("Discard unsaved profile changes?")
                )
                  return;
                void perform(() => select(item));
              }}
            >
              {item.profile.theme.name} · v{item.profile.revision}
            </button>
          </p>
        ))}
        {cursor && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                const next = await listChannels(cursor);
                setProfiles((old) => [...old, ...next.profiles]);
                setCursor(next.nextCursor);
              })
            }
          >
            More channels
          </button>
        )}
        <h3>Create from a starting profile</h3>
        <p className="muted">Review and edit the template before saving.</p>
        <p>
          <button
            className="button secondary"
            disabled={busy || uncertain}
            onClick={() => {
              if (!editor || window.confirm("Discard unsaved profile changes?"))
                seed(tech);
            }}
          >
            Systems of Tomorrow template
          </button>
        </p>
        <p>
          <button
            className="button secondary"
            disabled={busy || uncertain}
            onClick={() => {
              if (!editor || window.confirm("Discard unsaved profile changes?"))
                seed(human);
            }}
          >
            The Human Paradox template
          </button>
        </p>
        {selected && (
          <>
            <h3>Saved versions</h3>
            {versions.map((item) => (
              <p key={item.profile.revision}>
                <button
                  className="button secondary"
                  disabled={busy}
                  aria-pressed={selected.sha256 === item.sha256}
                  onClick={() => setSelected(item)}
                >
                  Version {item.profile.revision}
                </button>
              </p>
            ))}
            {before && (
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    const next = await channelHistory(
                      selected.profile.theme.id,
                      before,
                    );
                    setVersions((old) => [...old, ...next.versions]);
                    setBefore(next.nextBefore);
                  })
                }
              >
                Older versions
              </button>
            )}
            <button
              className="button secondary"
              disabled={busy || uncertain}
              onClick={() => {
                if (
                  !editor ||
                  window.confirm("Discard unsaved profile changes?")
                )
                  edit(selected);
              }}
            >
              Create successor of selected version
            </button>
          </>
        )}
      </section>
      <div>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="notice" role="status">
            {message}
          </p>
        )}
        {uncertain && (
          <p className="notice">Writes locked until page reload.</p>
        )}
        {busy && <p role="status">Loading or saving…</p>}
        {editor && (
          <section className="panel form-panel">
            <h2>{base ? "New immutable version" : "New channel profile"}</h2>
            <label className="field">
              Profile JSON
              <textarea
                rows={24}
                value={editor}
                disabled={busy || uncertain}
                onChange={(event) => setEditor(event.target.value)}
              />
            </label>
            {parsed?.success && (
              <label className="field">
                Preferred visual model
                <select
                  value={
                    ActiveVisualModelSchema.safeParse(
                      parsed.data.channel.preferredVisualModel,
                    ).success
                      ? parsed.data.channel.preferredVisualModel
                      : ""
                  }
                  disabled={busy || uncertain}
                  onChange={(event) => {
                    if (!parsed?.success) return;
                    const model = ActiveVisualModelSchema.safeParse(
                      event.target.value,
                    );
                    if (model.success)
                      setEditor(
                        JSON.stringify(
                          {
                            ...parsed.data,
                            channel: {
                              ...parsed.data.channel,
                              preferredVisualModel: model.data,
                            },
                          },
                          null,
                          2,
                        ),
                      );
                  }}
                >
                  <option value="" disabled>
                    Choose an active visual model
                  </option>
                  {ActiveVisualModelSchema.options.map((model) => (
                    <option key={model} value={model}>
                      {VISUAL_MODEL_LABELS[model]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!valid && (
              <p className="muted">
                Use a valid profile with the correct ID and revision, and choose
                an active visual model.
              </p>
            )}
            <button
              className="button primary"
              disabled={!valid || busy || uncertain}
              onClick={() =>
                void perform(async () => {
                  if (!parsed?.success || !valid) return;
                  const saved = await saveChannel(
                    parsed.data,
                    base?.profile.revision,
                  );
                  if (
                    JSON.stringify(saved.profile) !==
                    JSON.stringify(parsed.data)
                  )
                    throw Error("Unexpected saved profile");
                  setProfiles((old) => [
                    saved,
                    ...old.filter(
                      (item) =>
                        item.profile.theme.id !== saved.profile.theme.id,
                    ),
                  ]);
                  await select(saved);
                  setMessage(
                    "Saved immutable profile version " + saved.profile.revision,
                  );
                }, true)
              }
            >
              Save profile
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setEditor("");
                setBase(null);
              }}
            >
              Discard editor
            </button>
          </section>
        )}
        {selected && (
          <section className="panel form-panel">
            <h2>
              {selected.profile.theme.name} · v{selected.profile.revision}
            </h2>
            <div style={{ display: "flex", gap: 8 }}>
              {(["background", "foreground", "accent"] as const).map((key) => (
                <span
                  key={key}
                  title={key}
                  style={{
                    background: selected.profile.theme[key],
                    border: "1px solid currentColor",
                    width: 40,
                    height: 24,
                  }}
                />
              ))}
            </div>
            <p>{selected.profile.channel.audience}</p>
            <p>
              Tone: {selected.profile.channel.tone} · Voice:{" "}
              {selected.profile.channel.narration.voiceId}
            </p>
            <p>
              Assets: {selected.profile.channel.visual.allowedAssets.join(", ")}
            </p>
            {selected.profile.channel.visual.editorialPack && (
              <p>
                Editorial pack v
                {selected.profile.channel.visual.editorialPack.version}:{" "}
                {selected.profile.channel.visual.editorialPack.allowedAssets.join(
                  ", ",
                )}
              </p>
            )}
            {selected.profile.channel.visual.editorialPack?.allowedWorlds && (
              <p>
                Scene worlds:{" "}
                {selected.profile.channel.visual.editorialPack.allowedWorlds.join(
                  ", ",
                )}
              </p>
            )}
            <p>
              Preferred model: {selected.profile.channel.preferredVisualModel}{" "}
              {activePreference
                ? "(not authorization)"
                : "(historical; choose an active model in a new revision)"}
            </p>
            <details>
              <summary>Reviewed fingerprint</summary>
              <p style={{ overflowWrap: "anywhere" }}>
                <code>{selected.sha256}</code>
              </p>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {JSON.stringify(selected.profile, null, 2)}
              </pre>
            </details>
            <h3>Create video draft</h3>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!activePreference) return;
                void perform(async () => {
                  const result = await createChannelDraft({
                    title,
                    request: {
                      profile: {
                        presetId: selected.profile.theme.id,
                        presetVersion: selected.profile.revision,
                      },
                      topic,
                      kind,
                      format: portrait
                        ? { width: 1080, height: 1920, fps: 30 }
                        : { width: 1920, height: 1080, fps: 30 },
                    },
                    expectedSha256: selected.sha256,
                  });
                  if (result.binding.sha256 !== selected.sha256)
                    throw Error("Unexpected channel binding");
                  setProjectId(result.projectId);
                  setMessage(
                    "Channel-bound draft saved. No generation submitted.",
                  );
                  setTitle("");
                  setTopic("");
                }, true);
              }}
            >
              <fieldset disabled={busy || uncertain || !activePreference}>
                <label className="field">
                  Project title
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    required
                    maxLength={160}
                  />
                </label>
                <label className="field">
                  Video topic
                  <textarea
                    value={topic}
                    onChange={(event) => setTopic(event.target.value)}
                    required
                    maxLength={500}
                  />
                </label>
                <label className="field">
                  Video kind
                  <select
                    value={kind}
                    onChange={(event) =>
                      setKind(
                        event.target.value === "short"
                          ? "short"
                          : "documentary",
                      )
                    }
                  >
                    <option value="short">Short</option>
                    <option value="documentary">Documentary</option>
                  </select>
                </label>
                <label className="field">
                  Format
                  <select
                    value={portrait ? "portrait" : "landscape"}
                    onChange={(event) =>
                      setPortrait(event.target.value === "portrait")
                    }
                  >
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                  </select>
                </label>
                <p>
                  Inherited duration: {duration} seconds. No inference or
                  rendering.
                </p>
                <button
                  className="button primary"
                  disabled={!title.trim() || !topic.trim()}
                  type="submit"
                >
                  Create locked draft
                </button>
              </fieldset>
            </form>
            {projectId && (
              <p>
                <Link
                  className="button secondary"
                  href={"/projects/" + projectId}
                >
                  Open saved draft
                </Link>
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
