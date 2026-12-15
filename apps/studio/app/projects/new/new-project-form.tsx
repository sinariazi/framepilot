"use client";

import { useState, useRef, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createNativeVideo } from "../../../lib/native-theme-client";
import Link from "next/link";
import {
  softwareArchitectureTopic,
  isDocumentaryDuration,
  recommendedVisualSources,
  type StoredNativeThemeV1,
} from "@framepilot/schemas";
import {
  buildProjectRequest,
  initialProjectForm,
  defaultTheme,
  themes,
  visualSourceOptions,
  type ProjectFormValues,
} from "../../../lib/project-form";
import {
  createProject,
  errorMessage,
  StudioApiError,
} from "../../../lib/studio-client";

export function NewProjectForm({
  nativeTheme,
  channelId,
  onChangeTheme,
}: {
  nativeTheme?: StoredNativeThemeV1;
  channelId?: string;
  onChangeTheme?: () => void;
} = {}) {
  const [values, setValues] = useState(() =>
    nativeTheme
      ? { ...initialProjectForm, themeId: nativeTheme.preset.theme.id }
      : initialProjectForm,
  );
  const [automatic, setAutomatic] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const locked = useRef(false);
  const router = useRouter();
  const theme =
    nativeTheme?.preset.theme ??
    themes.find((item) => item.id === values.themeId) ??
    defaultTheme;
  const cartoon = theme.visualStyle === "psychology-cartoon-v1";
  const short = Number(values.duration) <= 120;
  const technicalDocumentary =
    isDocumentaryDuration(Number(values.duration)) &&
    !cartoon &&
    !theme.brandPresentation &&
    !automatic &&
    values.technicalDocumentary === true;
  const technicalTopic = short && softwareArchitectureTopic(values.topic);
  const recommended = cartoon
    ? ["illustrated-storytelling" as const]
    : recommendedVisualSources(values.topic);
  const manual = values.visualSources !== undefined;
  const selectedSources = technicalTopic
    ? recommended
    : (values.visualSources ?? recommended);
  const mandatoryArtwork =
    short &&
    (technicalTopic ||
      (selectedSources.length === 1 &&
        selectedSources[0] === "technical-artwork"));
  function update<K extends keyof ProjectFormValues>(
    key: K,
    value: ProjectFormValues[K],
  ) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const requestValues = { ...values, technicalDocumentary };
    const result = buildProjectRequest(
      automatic
        ? {
            ...requestValues,
            ...(technicalTopic ? { visualSources: recommended } : {}),
            title: values.title.trim() || values.topic.trim().slice(0, 160),
            audience: values.audience.trim() || "Curious adult learners",
          }
        : technicalTopic
          ? { ...requestValues, visualSources: recommended }
          : requestValues,
      nativeTheme?.preset.theme,
    );
    if (
      automatic &&
      (Number(values.duration) < 30 || Number(values.duration) > 90)
    ) {
      setError("Automatic private videos support 30–90 seconds.");
      return;
    }
    if (
      manual &&
      ((!technicalTopic && selectedSources.length === 0) || !short)
    ) {
      setError(
        selectedSources.length === 0
          ? "Select at least one visual source, or let AI choose."
          : "Explicit visual source selection currently supports short videos up to 120 seconds. Choose automatic visual selection for documentaries.",
      );
      return;
    }
    if (theme.brandPresentation && !short) {
      setError(
        "Native brand presentation currently supports short videos only (5–120 seconds).",
      );
      return;
    }
    if (cartoon && (!short || technicalTopic)) {
      setError(
        "Psychology cartoon v1 supports non-architecture topics and videos up to 120 seconds.",
      );
      return;
    }
    if (!result.success) {
      setError(
        "Enter a valid title, topic, audience, theme and whole-number duration of 5–120 or 900–1200 seconds.",
      );
      return;
    }
    locked.current = true;
    setPending(true);
    setError("");
    setUncertain(false);
    try {
      if (nativeTheme) {
        const created = await createNativeVideo({
          title: result.data.title,
          brief: result.data.brief,
          reference: {
            presetId: nativeTheme.preset.theme.id,
            presetVersion: nativeTheme.preset.revision,
            sha256: nativeTheme.sha256,
          },
          ...(channelId === undefined ? {} : { channelId }),
          ...(automatic ? { automaticPrivateExport: true as const } : {}),
        });
        if (created.binding.sha256 !== nativeTheme.sha256)
          throw Error("Unexpected saved native theme.");
        router.push("/projects/" + encodeURIComponent(created.projectId));
      } else {
        const created = await createProject({
          ...result.data,
          ...(automatic ? { automaticPrivateExport: true as const } : {}),
        });
        router.push("/projects/" + encodeURIComponent(created.projectId));
      }
    } catch (e) {
      setError(errorMessage(e));
      const unknown = !(e instanceof StudioApiError) || e.status >= 500;
      setUncertain(unknown);
      // An interrupted POST may have committed. Never automatically repeat it.
      locked.current = unknown;
      setPending(false);
    }
  }
  return (
    <form className="creation-layout" onSubmit={submit}>
      <section className="panel form-panel" aria-labelledby="brief-title">
        <h2 id="brief-title">Project details</h2>
        <p className="muted">
          The initial brief is stored with this draft. Review it before creating
          the project.
        </p>
        {theme.brandPresentation && (
          <p className="notice small">
            Brand presentation: {theme.brandPresentation.source.presetId} · v
            {theme.brandPresentation.source.presetVersion}. Captions and
            transitions are fixed by the saved theme; short videos only.
          </p>
        )}
        <fieldset disabled={pending || uncertain}>
          <label>
            <input
              type="checkbox"
              checked={automatic}
              onChange={(e) => {
                const enabled = e.target.checked;
                setAutomatic(enabled);
                if (
                  enabled &&
                  (Number(values.duration) < 30 || Number(values.duration) > 90)
                )
                  update("duration", "60");
              }}
            />
            Create a private video automatically (local AI)
          </label>
          {automatic && (
            <p className="notice small">
              Enter a topic; the project name and audience have defaults.
              Authorize the generated snapshot for private rendering without a
              manual approval step. The worker stops at validation or
              quality-screen failures. No paid inference or external publishing.
              Final editorial review is still required.
            </p>
          )}
          <label className="field">
            Project name
            <input
              name="title"
              required={!automatic}
              maxLength={160}
              value={values.title}
              onChange={(e) => update("title", e.target.value)}
              placeholder="e.g. How small habits compound"
            />
          </label>
          <label className="field">
            Video topic
            <textarea
              name="topic"
              required
              maxLength={500}
              rows={3}
              value={values.topic}
              onChange={(e) => update("topic", e.target.value)}
              placeholder="What should your video explain?"
            />
          </label>
          <label className="field">
            Target audience
            <input
              name="audience"
              required={!automatic}
              maxLength={200}
              value={values.audience}
              onChange={(e) => update("audience", e.target.value)}
              placeholder="e.g. Beginners learning personal finance"
            />
          </label>
          <div className="form-grid">
            <label className="field">
              Tone
              <select
                value={values.tone}
                onChange={(e) =>
                  update("tone", e.target.value as ProjectFormValues["tone"])
                }
              >
                {[
                  "educational",
                  "conversational",
                  "professional",
                  "reflective",
                  "motivational",
                ].map((tone) => (
                  <option key={tone} value={tone}>
                    {tone[0]?.toUpperCase() + tone.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Target duration (seconds)
              <input
                type="number"
                name="duration"
                min={automatic ? 30 : 5}
                max={automatic ? 90 : theme.brandPresentation ? 120 : 1200}
                step={1}
                required
                value={values.duration}
                onChange={(e) => update("duration", e.target.value)}
              />
              <span className="muted small">
                {automatic
                  ? "Automatic private videos: 30–90 seconds."
                  : "Short videos: 5–120 seconds. Documentaries: 900–1200 seconds."}
              </span>
            </label>
          </div>
          <label className="field">
            Aspect ratio
            <select
              value={values.orientation}
              onChange={(e) =>
                update(
                  "orientation",
                  e.target.value as ProjectFormValues["orientation"],
                )
              }
            >
              <option value="landscape">Landscape · 16:9</option>
              <option value="portrait">Portrait · 9:16</option>
            </select>
          </label>
          <div className="form-grid">
            <label className="field">
              Language
              <select
                value={values.language}
                onChange={(e) =>
                  update(
                    "language",
                    e.target.value as ProjectFormValues["language"],
                  )
                }
              >
                <option value="en">English</option>
                <option value="en-US">English (US)</option>
              </select>
            </label>
            <label className="field">
              Visual theme
              <select
                value={values.themeId}
                disabled={!!nativeTheme}
                onChange={(e) => update("themeId", e.target.value)}
              >
                {(nativeTheme ? [nativeTheme.preset.theme] : themes).map(
                  (item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>
          <fieldset>
            <legend>Visual sources</legend>
            {cartoon && (
              <p className="notice small">
                The saved psychology cartoon style fixes the visual family to
                illustrated character stories. Other families are unavailable in
                this theme.
              </p>
            )}
            {mandatoryArtwork && (
              <p className="notice small">
                Standard technical artwork is mandatory for this technical
                video. Other visual families cannot replace architecture
                components. Unsupported roles stop instead of using
                placeholders.
              </p>
            )}
            <p className="muted small">
              For ordinary themes, choose visual families independently of
              production mode. The selection is saved with the brief and
              constrains generation.
            </p>
            <label>
              <input
                type="radio"
                name="visual-source-mode"
                checked={!manual}
                disabled={cartoon}
                onChange={() => update("visualSources", undefined)}
              />
              Let AI choose appropriate visuals
            </label>
            <label>
              <input
                type="radio"
                name="visual-source-mode"
                checked={manual}
                disabled={cartoon || Number(values.duration) > 120}
                onChange={() =>
                  update(
                    "visualSources",
                    technicalTopic
                      ? recommended
                      : visualSourceOptions.map((item) => item.id),
                  )
                }
              />
              Choose visual sources manually
            </label>
            {Number(values.duration) > 120 && (
              <>
                <p className="notice small">
                  Ordinary documentaries use automatic visual selection.
                  Technical documentaries can opt into the existing standard
                  artwork and execution policy.
                </p>
                {isDocumentaryDuration(Number(values.duration)) &&
                  !cartoon &&
                  !theme.brandPresentation &&
                  !automatic && (
                    <label>
                      <input
                        type="checkbox"
                        checked={technicalDocumentary}
                        onChange={(event) => {
                          update("technicalDocumentary", event.target.checked);
                          if (event.target.checked)
                            update("visualSources", undefined);
                        }}
                      />{" "}
                      Technical documentary (local, calibrated, standard
                      architecture artwork)
                    </label>
                  )}
              </>
            )}
            {short && !manual && (
              <p className="muted small" aria-live="polite">
                AI will choose from:{" "}
                {visualSourceOptions
                  .filter((item) => recommended.includes(item.id))
                  .map((item) => item.label)
                  .join(", ")}
                .
              </p>
            )}
            {manual && (
              <>
                <p className="muted small">
                  Select one or more families. Every generated scene must use an
                  allowed family, but not every selected family must appear.
                  Captions are independent. In the detailed workflow you can
                  still edit individual scenes afterward.
                </p>
                {visualSourceOptions.map((source) => (
                  <div key={source.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selectedSources.includes(source.id)}
                        disabled={!short || technicalTopic}
                        onChange={(e) => {
                          const selected = selectedSources;
                          update(
                            "visualSources",
                            e.target.checked
                              ? [...selected, source.id]
                              : selected.filter((id) => id !== source.id),
                          );
                        }}
                      />
                      {source.label}
                    </label>
                    <p className="muted small">{source.description}</p>
                  </div>
                ))}
                {automatic && selectedSources.includes("charts") && (
                  <p className="notice small">
                    If charts are generated, automatic production stops for
                    human review of values. Selecting charts does not waive that
                    gate.
                  </p>
                )}
                {automatic &&
                  selectedSources.length === 1 &&
                  selectedSources[0] === "typography" && (
                    <p className="notice small">
                      Text-only storyboards require review before automatic
                      export.
                    </p>
                  )}
              </>
            )}
            <p className="muted small">
              Additional visual sources — not yet available in this workflow
            </p>
            <label>
              <input type="checkbox" disabled checked={false} readOnly />
              AI-generated illustrations (experimental, integration pending)
            </label>
          </fieldset>
          <label className="field">
            Additional instructions <span className="optional">(optional)</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={values.instructions}
              onChange={(e) => update("instructions", e.target.value)}
              placeholder="Examples, constraints or things to avoid"
            />
          </label>
        </fieldset>
        {error && (
          <div className="notice error" role="alert">
            {error}
            {uncertain && (
              <p>
                Creation may have succeeded. Check the{" "}
                <Link href="/projects">project library</Link> before attempting
                another project.
              </p>
            )}
          </div>
        )}
        <div className="form-actions">
          <Link
            className="button secondary"
            href={
              nativeTheme
                ? channelId
                  ? "/channels"
                  : "/standalone"
                : "/projects"
            }
          >
            Back to projects
          </Link>
          {onChangeTheme && (
            <button
              className="button secondary"
              type="button"
              disabled={pending || uncertain}
              onClick={onChangeTheme}
            >
              Change saved theme
            </button>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={pending || uncertain}
          >
            {pending
              ? "Creating…"
              : automatic
                ? "Create video"
                : "Create project"}
          </button>
        </div>
        {pending && (
          <p role="status" className="muted">
            Saving the project and initial revision…
          </p>
        )}
      </section>
      <aside className="panel form-preview" aria-label="Production settings">
        <p className="eyebrow">Production settings</p>
        <h2>
          {theme.name}
          {nativeTheme ? " · v" + nativeTheme.preset.revision : ""}
        </h2>
        {nativeTheme && (
          <details>
            <summary>Saved theme fingerprint</summary>
            <code style={{ overflowWrap: "anywhere" }}>
              {nativeTheme.sha256}
            </code>
          </details>
        )}
        <div
          className={"theme-preview " + values.orientation}
          style={{
            backgroundColor: theme.background,
            color: theme.foreground,
            fontFamily: theme.font === "serif" ? "Georgia, serif" : undefined,
          }}
        >
          <span className="theme-kicker" style={{ color: theme.accent }}>
            FRAMEPILOT
          </span>
          <strong>
            Story in
            <br />
            motion.
          </strong>
          <span
            className="theme-rule"
            style={{ backgroundColor: theme.accent }}
          />
        </div>
        <div className="theme-swatches">
          {[theme.background, theme.foreground, theme.accent].map((color) => (
            <span
              key={color}
              style={{ backgroundColor: color }}
              title={color}
            />
          ))}
        </div>
        <dl className="detail-list">
          <div>
            <dt>Language</dt>
            <dd>{values.language === "en-US" ? "English (US)" : "English"}</dd>
          </div>
          <div>
            <dt>Resolution</dt>
            <dd>
              {values.orientation === "portrait"
                ? "1080 × 1920"
                : "1920 × 1080"}
            </dd>
          </div>
          <div>
            <dt>Frame rate</dt>
            <dd>30 fps</dd>
          </div>
          <div>
            <dt>Visual sources</dt>
            <dd>
              {!short
                ? technicalDocumentary
                  ? "Technical documentary: mandatory standard artwork"
                  : "Documentary visual selection"
                : mandatoryArtwork
                  ? "Mandatory standard technical artwork"
                  : selectedSources.length
                    ? (manual ? "" : "AI selection: ") +
                      visualSourceOptions
                        .filter((item) => selectedSources.includes(item.id))
                        .map((item) => item.label)
                        .join(", ")
                    : "No sources selected"}
            </dd>
          </div>
          <div>
            <dt>Storage</dt>
            <dd>Local</dd>
          </div>
        </dl>
        <p className="muted small">
          This is a theme sample, not a rendered preview. The local workflow
          currently supports English. Additional themes are visual presets;
          rendering quality is reviewed later.
        </p>
      </aside>
    </form>
  );
}
