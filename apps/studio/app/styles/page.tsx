import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Styles & themes" };
export const dynamic = "force-dynamic";

export default function StylesPage() {
  if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1") notFound();
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Shared creative library</p>
          <h1>Styles &amp; themes</h1>
          <p className="muted">
            Manage reusable production settings here. Each channel keeps its
            own editorial identity and exact theme selection in Channels.
          </p>
        </div>
      </div>
      <section className="panel">
        <h2>Production themes</h2>
        <p>Choose and version the renderer settings used by Fast and Manual videos.</p>
        <Link className="button primary" href="/channels/native-themes">Manage production themes</Link>
      </section>
      <section className="panel">
        <h2>Brand presets</h2>
        <p>Reusable palettes, caption presentation, transitions and legacy branded production.</p>
        <Link className="button secondary" href="/brand-presets">Manage brand presets</Link>
      </section>
      {process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING === "1" && (
        <section className="panel">
          <h2>Advanced · legacy theme profiles</h2>
          <p>Historical authoring-only profiles. These are not native production themes.</p>
          <Link className="button secondary" href="/channels/profiles">Manage legacy profiles</Link>
        </section>
      )}
    </>
  );
}
