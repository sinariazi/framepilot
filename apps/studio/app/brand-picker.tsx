"use client";

import { useEffect, useRef, useState } from "react";
import {
  brandHistory,
  listBrands,
  type StoredBrand,
} from "../lib/brand-client";
import { errorMessage } from "../lib/studio-client";

export function BrandPicker({
  disabled = false,
  onSelect,
}: {
  disabled?: boolean;
  onSelect: (value: StoredBrand | null) => void;
}) {
  const [brands, setBrands] = useState<StoredBrand[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [id, setId] = useState("");
  const [versions, setVersions] = useState<StoredBrand[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void listBrands(undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setBrands(result.presets);
        setCursor(result.nextCursor);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => request.current?.abort();
  }, []);
  async function load(nextId: string, older?: number) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    if (!older) {
      setId(nextId);
      setSelected("");
      setVersions([]);
      setBefore(null);
      onSelect(null);
    }
    try {
      if (!nextId) return;
      const result = await brandHistory(nextId, older, controller.signal);
      if (controller.signal.aborted) return;
      if (result.versions.some((v) => v.preset.theme.id !== nextId))
        throw Error("Unexpected preset history");
      setVersions((current) =>
        older ? [...current, ...result.versions] : result.versions,
      );
      setBefore(result.nextBefore);
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function more() {
    if (!cursor || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await listBrands(cursor, controller.signal);
      if (controller.signal.aborted) return;
      setBrands((current) => [...current, ...result.presets]);
      setCursor(result.nextCursor);
    } catch (e) {
      if (!controller.signal.aborted) setError(errorMessage(e));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <fieldset className="brand-fields" disabled={disabled || busy}>
      <legend>Choose saved preset and version</legend>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {busy && <p role="status">Loading presets…</p>}
      <label className="field">
        Saved preset
        <select value={id} onChange={(e) => void load(e.target.value)}>
          <option value="">Select a preset</option>
          {brands.map(({ preset }) => (
            <option key={preset.theme.id} value={preset.theme.id}>
              {preset.theme.name} ({preset.theme.id})
            </option>
          ))}
        </select>
      </label>
      {cursor && (
        <button
          type="button"
          className="button secondary"
          onClick={() => void more()}
        >
          Load more presets
        </button>
      )}
      <label className="field">
        Exact preset version
        <select
          value={selected}
          disabled={!versions.length}
          onChange={(e) => {
            const value = e.target.value;
            setSelected(value);
            onSelect(
              versions.find((v) => String(v.preset.revision) === value) ?? null,
            );
          }}
        >
          <option value="">Select a version</option>
          {versions.map(({ preset }) => (
            <option key={preset.revision} value={preset.revision}>
              Version {preset.revision}
            </option>
          ))}
        </select>
      </label>
      {before && (
        <button
          type="button"
          className="button secondary"
          onClick={() => void load(id, before)}
        >
          Load older versions
        </button>
      )}
      {!busy && !brands.length && !error && <p>No saved presets yet.</p>}
    </fieldset>
  );
}
