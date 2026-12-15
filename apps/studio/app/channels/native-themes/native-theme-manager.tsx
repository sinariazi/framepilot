"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  NativeThemeV1Schema,
  nativeBrandPresentationFromPreset,
  type NativeThemeV1,
  type StoredNativeThemeV1,
} from "@framepilot/schemas";
import { BrandPicker } from "../../brand-picker";
import type { StoredBrand } from "../../../lib/brand-client";
import { themes, defaultTheme } from "../../../lib/project-form";
import {
  listNativeThemes,
  saveNativeTheme,
} from "../../../lib/native-theme-client";
import { errorMessage, StudioApiError } from "../../../lib/studio-client";

export function NativeThemeManager() {
  const [saved, setSaved] = useState<StoredNativeThemeV1[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [base, setBase] = useState<StoredNativeThemeV1 | null>(null);
  const [preset, setPreset] = useState<NativeThemeV1>({
    schemaVersion: 1,
    nativeWorkflow: 1,
    revision: 1,
    theme: { ...defaultTheme, id: "", name: "" },
  });
  const [brandChoice, setBrandChoice] = useState<StoredBrand | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void listNativeThemes(undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setSaved(result.presets);
          setCursor(result.nextCursor);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);
  const parsed = NativeThemeV1Schema.safeParse(preset);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed.success || busy || lock.current || uncertain) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const stored = await saveNativeTheme(parsed.data, base?.preset.revision);
      setSaved((old) => [
        ...old.filter((x) => x.preset.theme.id !== stored.preset.theme.id),
        stored,
      ]);
      setBase(stored);
      setPreset({ ...stored.preset, revision: stored.preset.revision + 1 });
      setMessage(
        "Saved production theme version " + stored.preset.revision + ".",
      );
    } catch (e) {
      setError(errorMessage(e));
      setUncertain(
        !(e instanceof StudioApiError) || e.status >= 500 || e.status === 409,
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="brand-layout">
      <section className="panel">
        <h2>Saved production themes</h2>
        {busy && !saved.length && <p role="status">Loading…</p>}
        {saved.map((item) => (
          <p key={item.preset.theme.id}>
            <button
              className="button secondary"
              type="button"
              disabled={busy || uncertain}
              onClick={() => {
                setBase(item);
                setPreset({
                  ...item.preset,
                  revision: item.preset.revision + 1,
                });
                setError("");
                setMessage("");
              }}
            >
              {item.preset.theme.name} · v{item.preset.revision}
            </button>
          </p>
        ))}
        {cursor && (
          <button
            className="button secondary"
            type="button"
            disabled={busy || uncertain}
            onClick={async () => {
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              try {
                const result = await listNativeThemes(cursor);
                setSaved((old) => [
                  ...new Map(
                    [...old, ...result.presets].map((item) => [
                      item.preset.theme.id,
                      item,
                    ]),
                  ).values(),
                ]);
                setCursor(result.nextCursor);
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            More themes
          </button>
        )}
        <h3>New from an existing Studio style</h3>
        <p>
          <button
            className="button secondary"
            type="button"
            disabled={busy || uncertain}
            onClick={() => {
              setBase(null);
              setPreset({
                schemaVersion: 1,
                nativeWorkflow: 1,
                revision: 1,
                theme: {
                  schemaVersion: 1,
                  id: "human-paradox-cartoon",
                  name: "The Human Paradox — Cartoon",
                  background: "#F7EFE3",
                  foreground: "#302D2A",
                  accent: "#477D70",
                  font: "sans",
                  visualStyle: "psychology-cartoon-v1",
                },
              });
              setError("");
              setMessage("");
            }}
          >
            Use psychology cartoon v1
          </button>
        </p>
        {themes.map((theme) => (
          <p key={theme.id}>
            <button
              className="button secondary"
              type="button"
              disabled={busy || uncertain}
              onClick={() => {
                setBase(null);
                setPreset({
                  schemaVersion: 1,
                  nativeWorkflow: 1,
                  revision: 1,
                  theme: { ...theme, id: theme.id + "-production" },
                });
                setError("");
                setMessage("");
              }}
            >
              Use {theme.name}
            </button>
          </p>
        ))}
      </section>
      <form className="panel" onSubmit={submit}>
        <h2>{base ? "Create successor" : "New production theme"}</h2>
        <p className="muted">
          Version {preset.revision}.{" "}
          {preset.theme.visualStyle === "psychology-cartoon-v1"
            ? "Psychology cartoon v1: original character-story stages, short videos only."
            : "Ordinary Studio color/font theme."}
        </p>
        <fieldset disabled={busy || uncertain}>
          <label className="field">
            Theme ID
            <input
              value={preset.theme.id}
              readOnly={!!base}
              required
              maxLength={64}
              onChange={(e) =>
                setPreset((old) => ({
                  ...old,
                  theme: { ...old.theme, id: e.target.value },
                }))
              }
            />
          </label>
          <label className="field">
            Theme name
            <input
              value={preset.theme.name}
              required
              maxLength={80}
              onChange={(e) =>
                setPreset((old) => ({
                  ...old,
                  theme: { ...old.theme, name: e.target.value },
                }))
              }
            />
          </label>
          {(["background", "foreground", "accent"] as const).map((field) => (
            <label key={field} className="field">
              {field}
              <input
                type="color"
                value={preset.theme[field]}
                onChange={(e) =>
                  setPreset((old) => ({
                    ...old,
                    theme: {
                      ...old.theme,
                      [field]: e.target.value.toUpperCase(),
                    },
                  }))
                }
              />
            </label>
          ))}
          <label className="field">
            Font
            <select
              value={preset.theme.font}
              onChange={(e) =>
                setPreset((old) => ({
                  ...old,
                  theme: {
                    ...old.theme,
                    font: e.target.value as NativeThemeV1["theme"]["font"],
                  },
                }))
              }
            >
              <option value="sans">Sans</option>
              <option value="serif">Serif</option>
              <option value="mono">Mono</option>
            </select>
          </label>
        </fieldset>
        <section
          className="brand-fields"
          aria-label="Production theme brand presentation"
        >
          <h3>Brand presentation</h3>
          <p className="muted small">
            Reuse an exact Brand Preset version for caption styling and cut/fade
            transitions in short Fast and Manual videos. You can also copy its
            palette. Intro/outro and character replacement are not imported;
            those remain available in the legacy branded workflow.
          </p>
          {preset.theme.brandPresentation && (
            <p role="status">
              Attached: {preset.theme.brandPresentation.source.presetId} · v
              {preset.theme.brandPresentation.source.presetVersion} —{" "}
              {preset.theme.brandPresentation.transition.type} ·{" "}
              {preset.theme.brandPresentation.captions.size} captions.
            </p>
          )}
          <BrandPicker disabled={busy || uncertain} onSelect={setBrandChoice} />
          <button
            type="button"
            className="button secondary"
            disabled={!brandChoice || busy || uncertain}
            onClick={() => {
              if (!brandChoice) return;
              const brandPresentation = nativeBrandPresentationFromPreset(
                brandChoice.preset,
                brandChoice.sha256,
              );
              setPreset((old) => ({
                ...old,
                theme: { ...old.theme, brandPresentation },
              }));
              setMessage("");
              setError("");
            }}
          >
            Attach caption and transition style
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={!brandChoice || busy || uncertain}
            onClick={() => {
              if (!brandChoice) return;
              const { background, foreground, accent, font } =
                brandChoice.preset.theme;
              setPreset((old) => ({
                ...old,
                theme: { ...old.theme, background, foreground, accent, font },
              }));
            }}
          >
            Copy selected brand palette
          </button>
          {preset.theme.brandPresentation && (
            <button
              type="button"
              className="button secondary"
              disabled={busy || uncertain}
              onClick={() =>
                setPreset((old) => {
                  const theme = { ...old.theme };
                  delete theme.brandPresentation;
                  return { ...old, theme };
                })
              }
            >
              Detach presentation in next version
            </button>
          )}
        </section>
        <div
          className="theme-preview landscape"
          style={{
            backgroundColor: preset.theme.background,
            color: preset.theme.foreground,
          }}
        >
          <strong>{preset.theme.name || "Theme preview"}</strong>
          {preset.theme.brandPresentation && (
            <span
              style={{
                background: preset.theme.brandPresentation.captions.background,
                color: preset.theme.brandPresentation.captions.foreground,
                padding: 8,
              }}
            >
              Caption style sample
            </span>
          )}
          <span
            className="theme-rule"
            style={{ backgroundColor: preset.theme.accent }}
          />
        </div>
        {error && (
          <p role="alert" className="notice error">
            {error}
            {uncertain
              ? " Reload and inspect saved state before retrying."
              : ""}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <div className="form-actions">
          <button
            type="submit"
            className="button primary"
            disabled={!parsed.success || busy || uncertain}
          >
            Save production theme
          </button>
        </div>
      </form>
    </div>
  );
}
