"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { RevisionDetailResponse } from "@framepilot/schemas";
import { applyBrand, type StoredBrand } from "../../../lib/brand-client";
import { errorMessage } from "../../../lib/studio-client";
import { BrandPicker } from "../../brand-picker";

export function BrandBinding({
  state,
  binding,
  disabled,
  onBusy,
  onApplied,
}: {
  state: RevisionDetailResponse;
  binding: StoredBrand | null;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onApplied: (binding: StoredBrand, state: RevisionDetailResponse) => void;
}) {
  const [choice, setChoice] = useState<StoredBrand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const editable =
    state.revision.status === "draft" &&
    !!state.revision.storyboard &&
    (state.generation?.status === "completed" || !!state.sourceRevisionId);
  async function apply() {
    if (!choice || disabled || busy || uncertain || !editable || lock.current)
      return;
    if (
      !window.confirm(
        "Apply this exact preset version to the saved storyboard? Compatible character styles and theme will change.",
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const result = await applyBrand(
        state.revision.id,
        state.editVersion,
        choice,
      );
      if (
        result.revision.id !== state.revision.id ||
        result.revision.projectId !== state.revision.projectId ||
        result.editVersion !== state.editVersion + 1 ||
        result.binding.sha256 !== choice.sha256 ||
        result.binding.preset.theme.id !== choice.preset.theme.id ||
        result.binding.preset.revision !== choice.preset.revision
      )
        throw Error("Unexpected binding response");
      onApplied(result.binding, {
        ...state,
        revision: result.revision,
        editVersion: result.editVersion,
        theme: result.binding.preset.theme,
      });
    } catch (e) {
      setError(errorMessage(e) + " Refresh the project before retrying.");
      setUncertain(true);
    } finally {
      lock.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <section className="panel" aria-label="Revision brand preset">
      <h2>Brand preset</h2>
      <p className="muted">
        {binding
          ? binding.preset.theme.name + " · version " + binding.preset.revision
          : "No brand preset bound (legacy workflow)."}
      </p>
      {editable ? (
        <>
          <p className="muted">
            Save storyboard edits before binding. Approval locks the exact
            selected version.
          </p>
          <BrandPicker
            disabled={disabled || busy || uncertain}
            onSelect={setChoice}
          />
          <button
            type="button"
            className="button primary"
            disabled={!choice || disabled || busy || uncertain}
            onClick={() => void apply()}
          >
            {busy ? "Applying…" : "Apply selected version"}
          </button>
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
        </>
      ) : (
        <p className="muted">
          {state.revision.status === "approved"
            ? "Approved revision · read-only binding."
            : "Generate a storyboard before binding a preset."}
        </p>
      )}
      <p>
        <Link href="/brand-presets">Manage brand presets</Link>
      </p>
    </section>
  );
}
