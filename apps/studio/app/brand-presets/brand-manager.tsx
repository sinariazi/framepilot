"use client";

import { useEffect, useRef, useState } from "react";
import { BrandPresetSchema, type BrandPreset } from "@framepilot/schemas";
import { BrandPicker } from "../brand-picker";
import {
  appendBrand,
  createBrand,
  type StoredBrand,
} from "../../lib/brand-client";
import { errorMessage } from "../../lib/studio-client";

const fresh = (): BrandPreset => ({
  schemaVersion: 1,
  revision: 1,
  theme: {
    schemaVersion: 1,
    id: "",
    name: "",
    background: "#101820",
    foreground: "#F5F2EA",
    accent: "#75C6D9",
    font: "sans",
  },
  character: "preserve",
  transition: { type: "cut" },
  captions: {
    background: "#191919",
    foreground: "#FFFFFF",
    font: "sans",
    size: "standard",
  },
});

export function BrandManager() {
  const [source, setSource] = useState<StoredBrand | null>(null);
  const [draft, setDraft] = useState(fresh);
  const [pickerKey, setPickerKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const baseline = source
    ? { ...source.preset, revision: source.preset.revision + 1 }
    : fresh();
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const valid = BrandPresetSchema.safeParse(draft);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const leave = (event: MouseEvent) => {
      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        link &&
        (busy || !window.confirm("Discard unsaved preset changes?"))
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty, busy]);
  function choose(value: StoredBrand | null) {
    setSource(value);
    setDraft(
      value
        ? {
            ...structuredClone(value.preset),
            revision: value.preset.revision + 1,
          }
        : fresh(),
    );
    setError("");
    setMessage("");
    setUncertain(false);
  }
  function changeTheme(patch: Partial<BrandPreset["theme"]>) {
    setDraft((current) => ({
      ...current,
      theme: { ...current.theme, ...patch },
    }));
  }
  function changeCaptions(patch: Partial<BrandPreset["captions"]>) {
    setDraft((current) => ({
      ...current,
      captions: { ...current.captions, ...patch },
    }));
  }
  async function save() {
    if (!valid.success || !dirty || lock.current || uncertain) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = source
        ? await appendBrand(valid.data, source.preset.revision)
        : await createBrand(valid.data);
      if (JSON.stringify(result.preset) !== JSON.stringify(valid.data))
        throw Error("Unexpected saved preset");
      choose(result);
      setPickerKey((key) => key + 1);
      setMessage(
        "Saved " +
          result.preset.theme.name +
          " · version " +
          result.preset.revision +
          ".",
      );
    } catch (e) {
      setError(errorMessage(e) + " Reload the saved versions before retrying.");
      setUncertain(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="brand-layout">
      <section className="panel">
        <h2>Preset library</h2>
        <p className="muted">
          Select an exact saved version to inspect it or create its successor.
          Only the current latest version can be extended.
        </p>
        {dirty ? (
          <p className="notice">
            Save or discard your draft before selecting another preset.
          </p>
        ) : null}
        <BrandPicker
          key={pickerKey}
          disabled={busy || dirty}
          onSelect={choose}
        />
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => {
            if (dirty && !window.confirm("Discard unsaved preset changes?"))
              return;
            choose(null);
            setPickerKey((key) => key + 1);
          }}
        >
          New preset
        </button>
      </section>
      <section className="panel form-panel" aria-label="Brand preset editor">
        <h2>{source ? "New version " + draft.revision : "Create preset"}</h2>
        {source && (
          <p className="muted">
            Based on saved version {source.preset.revision}. Saving creates a
            new immutable version.
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy || uncertain}>
            <div className="form-grid">
              <label className="field">
                Preset ID
                <input
                  value={draft.theme.id}
                  disabled={!!source}
                  maxLength={64}
                  onChange={(e) => changeTheme({ id: e.target.value })}
                />
              </label>
              <label className="field">
                Preset name
                <input
                  value={draft.theme.name}
                  maxLength={80}
                  onChange={(e) => changeTheme({ name: e.target.value })}
                />
              </label>
              {(["background", "foreground", "accent"] as const).map(
                (field) => (
                  <label key={field} className="field">
                    Theme {field}
                    <input
                      type="color"
                      value={draft.theme[field]}
                      onChange={(e) => changeTheme({ [field]: e.target.value })}
                    />
                  </label>
                ),
              )}
              <label className="field">
                Theme font
                <select
                  value={draft.theme.font}
                  onChange={(e) =>
                    changeTheme({
                      font: e.target.value as BrandPreset["theme"]["font"],
                    })
                  }
                >
                  <option value="sans">Sans</option>
                  <option value="serif">Serif</option>
                  <option value="mono">Mono</option>
                </select>
              </label>
              <label className="field">
                Character
                <select
                  value={draft.character}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      character: e.target.value as BrandPreset["character"],
                    })
                  }
                >
                  <option value="preserve">Preserve scene character</option>
                  <option value="person">Person</option>
                  <option value="guide">Guide</option>
                </select>
              </label>
              <label className="field">
                Transition
                <select
                  value={draft.transition.type}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      transition:
                        e.target.value === "fade"
                          ? { type: "fade", durationMs: 400 }
                          : { type: "cut" },
                    })
                  }
                >
                  <option value="cut">Cut</option>
                  <option value="fade">Fade</option>
                </select>
              </label>
              {draft.transition.type === "fade" && (
                <label className="field">
                  Fade duration (ms)
                  <input
                    type="number"
                    min={100}
                    max={1000}
                    step={1}
                    value={draft.transition.durationMs}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        transition: {
                          type: "fade",
                          durationMs: Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
              )}
              {(["background", "foreground"] as const).map((field) => (
                <label className="field" key={field}>
                  Caption {field}
                  <input
                    type="color"
                    value={draft.captions[field]}
                    onChange={(e) =>
                      changeCaptions({ [field]: e.target.value })
                    }
                  />
                </label>
              ))}
              <label className="field">
                Caption font
                <select
                  value={draft.captions.font}
                  onChange={(e) =>
                    changeCaptions({
                      font: e.target.value as BrandPreset["captions"]["font"],
                    })
                  }
                >
                  <option value="sans">Sans</option>
                  <option value="serif">Serif</option>
                  <option value="mono">Mono</option>
                </select>
              </label>
              <label className="field">
                Caption size
                <select
                  value={draft.captions.size}
                  onChange={(e) =>
                    changeCaptions({
                      size: e.target.value as BrandPreset["captions"]["size"],
                    })
                  }
                >
                  <option value="compact">Compact</option>
                  <option value="standard">Standard</option>
                  <option value="large">Large</option>
                </select>
              </label>
            </div>
            {(["intro", "outro"] as const).map((card) => (
              <div key={card} className="brand-fields">
                <label>
                  <input
                    type="checkbox"
                    checked={!!draft[card]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        [card]: e.target.checked ? { headline: "" } : undefined,
                      })
                    }
                  />{" "}
                  Enable {card}
                </label>
                {draft[card] && (
                  <>
                    <label className="field">
                      {card} headline
                      <input
                        value={draft[card].headline}
                        maxLength={140}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            [card]: {
                              ...draft[card],
                              headline: e.target.value,
                            },
                          })
                        }
                      />
                    </label>
                    <label className="field">
                      {card} subheadline (optional)
                      <input
                        value={draft[card].subheadline ?? ""}
                        maxLength={200}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            [card]: {
                              ...draft[card]!,
                              subheadline: e.target.value || undefined,
                            },
                          })
                        }
                      />
                    </label>
                  </>
                )}
              </div>
            ))}
          </fieldset>
          <div
            className="theme-preview"
            style={{
              background: draft.theme.background,
              color: draft.theme.foreground,
            }}
          >
            <span style={{ color: draft.theme.accent }}>STYLE SAMPLE</span>
            <strong>
              {draft.intro?.headline || draft.theme.name || "Your brand"}
            </strong>
            <span
              style={{
                background: draft.captions.background,
                color: draft.captions.foreground,
                padding: 8,
              }}
            >
              Caption sample
            </span>
          </div>
          <p className="muted small">
            Style sample only; not a rendered video or contrast certification.
          </p>
          {!valid.success && (
            <p className="muted small">
              Complete valid preset fields before saving.
            </p>
          )}
          {message && <p role="status">{message}</p>}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => {
                choose(source);
                setPickerKey((key) => key + 1);
              }}
            >
              Discard changes / reload
            </button>
            <button
              className="button primary"
              disabled={!valid.success || !dirty || busy || uncertain}
              type="submit"
            >
              {busy ? "Saving…" : source ? "Save new version" : "Create preset"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
