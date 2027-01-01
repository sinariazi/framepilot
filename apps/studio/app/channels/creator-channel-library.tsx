"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  CreatorChannelV1Schema,
  type CreatorThemeReferenceV1,
  type StoredCreatorChannelV1,
} from "@framepilot/schemas";
import {
  listCreatorChannels,
  saveCreatorChannel,
} from "../../lib/creator-client";
import {
  readCreatorThemeCatalog,
  themeReferenceKey,
  type CreatorThemeOption,
} from "../../lib/creator-theme-library";
import { errorMessage, StudioApiError } from "../../lib/studio-client";
import { ProjectList } from "../project-list";
import { ChannelEditorialStyle } from "./channel-editorial-style";

export function CreatorChannelLibrary({ authoring, imports = [] }: { authoring: boolean; imports?: {channelId:string;card:import("react").ReactNode}[] }) {
  const [channels, setChannels] = useState<StoredCreatorChannelV1[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CreatorThemeOption[]>([]);
  const [selected, setSelected] = useState<StoredCreatorChannelV1 | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [channelId, setChannelId] = useState("");
  const [refs, setRefs] = useState<CreatorThemeReferenceV1[]>([]);
  const [defaultId, setDefaultId] = useState("");
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      listCreatorChannels(undefined, controller.signal),
      readCreatorThemeCatalog(authoring, controller.signal),
    ])
      .then(([page, themes]) => {
        if (controller.signal.aborted) return;
        setChannels(page.channels);
        setCursor(page.nextCursor);
        setCatalog(themes);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [authoring]);
  function edit(saved: StoredCreatorChannelV1 | null) {
    setSelected(saved);
    setEditing(true);
    setName(saved?.channel.name ?? "");
    setChannelId(saved?.channel.id ?? "");
    setRefs(saved?.channel.themes ?? []);
    setDefaultId(saved?.channel.defaultPresetId ?? "");
    setChoice("");
    setMessage("");
    setError("");
  }
  async function more() {
    if (!cursor || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await listCreatorChannels(cursor);
      setChannels((old) => [
        ...new Map(
          [...old, ...result.channels].map((c) => [c.channel.id, c]),
        ).values(),
      ]);
      setCursor(result.nextCursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function addTheme() {
    const option = catalog.find(
      (item) => themeReferenceKey(item.reference) === choice,
    );
    if (!option) return;
    const updated = [
      ...refs.filter((r) => r.presetId !== option.reference.presetId),
      option.reference,
    ];
    setRefs(updated);
    if (!defaultId) setDefaultId(option.reference.presetId);
    setChoice("");
  }
  const parsed = CreatorChannelV1Schema.safeParse({
    schemaVersion: 1,
    id: channelId,
    name,
    themes: refs,
    defaultPresetId: defaultId,
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed.success || lock.current || busy || uncertain) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await saveCreatorChannel(
        parsed.data,
        selected?.editVersion,
      );
      setChannels((old) =>
        [...old.filter((c) => c.channel.id !== saved.channel.id), saved].sort(
          (a, b) => a.channel.id.localeCompare(b.channel.id),
        ),
      );
      setSelected(saved);
      setEditing(false);
      setMessage("Channel saved.");
    } catch (e) {
      setError(
        errorMessage(e) +
          " Reload to inspect the saved channel before retrying.",
      );
      setUncertain(
        !(e instanceof StudioApiError) || e.status >= 500 || e.status === 409,
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const selectedHref = selected
    ? "/projects/new?channel=" + encodeURIComponent(selected.channel.id)
    : null;
  return (
    <>
      <div className="brand-layout">
        <section className="panel" aria-label="Channel library">
          <h2>Channel library</h2>
          {busy && channels.length === 0 && (
            <p role="status">Loading channels…</p>
          )}
          {!busy && !channels.length && !error && (
            <p className="muted">
              No channels yet. Create one from saved themes.
            </p>
          )}
          {channels.map((saved) => (
            <p key={saved.channel.id}>
              <button
                type="button"
                className="button secondary"
                aria-pressed={selected?.channel.id === saved.channel.id}
                disabled={busy || uncertain}
                onClick={() => {
                  setSelected(saved);
                  setEditing(false);
                  setError("");
                  setMessage("");
                }}
              >
                {saved.channel.name}
              </button>
              <span className="muted small">
                {" "}
                · {saved.channel.themes.length} theme(s)
              </span>
            </p>
          ))}
          {cursor && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void more()}
            >
              More channels
            </button>
          )}
          <p>
            <button
              type="button"
              className="button primary"
              disabled={busy || uncertain}
              onClick={() => edit(null)}
            >
              New channel
            </button>
          </p>
          <p className="muted small">Shared presets and themes are managed in <Link href="/styles">Styles &amp; themes</Link>.</p>
        </section>
        <section className="panel" aria-label="Channel workspace">
          {editing ? (
            <form onSubmit={submit}>
              <h2>{selected ? "Edit channel" : "Create channel"}</h2>
              <fieldset disabled={busy || uncertain}>
                <label className="field">
                  Channel name
                  <input
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="field">
                  Channel ID
                  <input
                    required
                    maxLength={64}
                    pattern="[A-Za-z0-9][A-Za-z0-9_-]*"
                    readOnly={!!selected}
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                  />
                </label>
                <h3>Selected theme versions</h3>
                {refs.map((ref) => (
                  <p key={ref.presetId}>
                    <strong>
                      {ref.presetId} · v{ref.presetVersion}
                    </strong>{" "}
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        setRefs((old) =>
                          old.filter((r) => r.presetId !== ref.presetId),
                        );
                        if (defaultId === ref.presetId) setDefaultId("");
                      }}
                    >
                      Remove {ref.presetId}
                    </button>
                  </p>
                ))}
                <label className="field">
                  Available saved themes
                  <select
                    value={choice}
                    onChange={(e) => setChoice(e.target.value)}
                  >
                    <option value="">Select a saved theme</option>
                    {catalog.map((item) => (
                      <option
                        key={themeReferenceKey(item.reference)}
                        value={themeReferenceKey(item.reference)}
                      >
                        {item.label} · v{item.reference.presetVersion}
                        {item.kind === "brand"
                          ? " (brand preset)"
                          : item.kind === "native"
                            ? " (production)"
                            : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="button secondary"
                  disabled={!choice}
                  onClick={addTheme}
                >
                  Add or update theme
                </button>
                <p className="muted small">
                  Adding a successor changes only this channel’s future
                  selection, not existing videos. Existing references remain
                  pinned until explicitly replaced.
                </p>
                <label className="field">
                  Default theme
                  <select
                    required
                    value={defaultId}
                    onChange={(e) => setDefaultId(e.target.value)}
                  >
                    <option value="">Choose default</option>
                    {refs.map((r) => (
                      <option key={r.presetId} value={r.presetId}>
                        {r.presetId} · v{r.presetVersion}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <div className="form-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || uncertain}
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button primary"
                  disabled={!parsed.success || busy || uncertain}
                >
                  Save channel
                </button>
              </div>
            </form>
          ) : selected ? (
            <>
              <h2>{selected.channel.name}</h2>
              <p className="muted">
                Channel ID: {selected.channel.id} · edit {selected.editVersion}
              </p>
              {selected.channel.themes.map((ref) => (
                <p key={ref.presetId}>
                  {ref.presetId} · v{ref.presetVersion}
                  {ref.presetId === selected.channel.defaultPresetId
                    ? " · Default"
                    : ""}
                </p>
              ))}
              <details>
                <summary>Exact theme fingerprints</summary>
                {selected.channel.themes.map((ref) => (
                  <p key={ref.presetId}>
                    <strong>{ref.presetId}</strong>
                    <br />
                    <code style={{ overflowWrap: "anywhere" }}>
                      {ref.sha256}
                    </code>
                  </p>
                ))}
              </details>
              <div className="form-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || uncertain}
                  onClick={() => edit(selected)}
                >
                  Edit channel
                </button>
                {selectedHref && (
                  <Link className="button primary" href={selectedHref}>
                    Create video draft
                  </Link>
                )}
              </div>
              <ChannelEditorialStyle key={selected.channel.id + ":" + selected.editVersion} channelId={selected.channel.id} />
              <p className="muted small">
                Native themes use the existing production engine. Older saved
                profiles remain authoring-only.
              </p>
            </>
          ) : (
            <p className="muted">Select a channel or create a new one.</p>
          )}
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
          {message && <p role="status">{message}</p>}
        </section>
      </div>
      {selected && !editing && (
        <ProjectList
          key={selected.channel.id}
          channelId={selected.channel.id}
          importedCards={imports.filter(item=>item.channelId===selected.channel.id).map(item=>item.card)}
          createHref={null}
        />
      )}
    </>
  );
}
