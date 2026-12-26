import type { Metadata } from "next";
import Link from "next/link";
import { NewProjectForm } from "./new-project-form";
import { CreatorDraftForm } from "./creator-draft-form";
import { IdSchema } from "@framepilot/schemas";
import { notFound } from "next/navigation";
export const metadata: Metadata = { title: "New project" };
export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{
    channel?: string | string[];
    savedTheme?: string | string[];
    choose?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const creator = process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1";
  const editorial = creator;
  if (params.choose !== undefined) {
    if (!creator || params.choose !== "1" || params.channel !== undefined || params.savedTheme !== undefined) notFound();
    return (
      <>
        <Link className="back-link" href="/projects">← Videos</Link>
        <div className="page-heading"><div><h1>New video</h1><p className="muted">Choose where this video belongs before choosing its production settings.</p></div></div>
        {editorial && <p><Link className="button secondary" href="/projects/new/editorial">Review authored illustrated draft</Link></p>}
        <section className="panel"><h2>Channel video</h2><p>Use an existing channel and its assigned themes. The video belongs to that channel.</p><Link className="button primary" href="/channels">Choose channel</Link></section>
        <section className="panel"><h2>Standalone video</h2><p>Create an independent video without changing any channel.</p><div className="form-actions"><Link className="button secondary" href="/projects/new">Use a new visual setup</Link><Link className="button secondary" href="/projects/new?savedTheme=1">Reuse a saved theme</Link></div></section>
      </>
    );
  }
  if (params.channel !== undefined || params.savedTheme !== undefined) {
    if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1") notFound();
    const channel =
      params.channel === undefined
        ? undefined
        : IdSchema.safeParse(params.channel);
    if (
      (channel && !channel.success) ||
      (channel && params.savedTheme !== undefined) ||
      (!channel && params.savedTheme !== "1")
    )
      notFound();
    return (
      <>
        <Link
          className="back-link"
          href={channel?.success ? "/channels" : "/standalone"}
        >
          ← Video library
        </Link>
        <div className="page-heading">
          <div>
            <p className="eyebrow">Saved theme</p>
            <h1>Define your video</h1>
            <p className="muted">
              Choose an exact saved theme and production workflow.
            </p>
          </div>
        </div>
        {editorial && <p><Link className="button secondary" href="/projects/new/editorial">Review authored illustrated draft</Link></p>}
        <CreatorDraftForm
          key={channel?.success ? channel.data : "standalone"}
          channelId={channel?.success ? channel.data : null}
          authoring={process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING === "1"}
        />
      </>
    );
  }
  return (
    <>
      <Link className="back-link" href="/projects">
        ← Projects
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">{creator ? "Standalone video" : "New project"}</p>
          <h1>Define your video</h1>
          <p className="muted">
            Choose your topic, production mode, visual theme and visual sources.
            Create a private automatic video or continue in the detailed editing
            workflow.
          </p>
        </div>
      </div>
      {creator && <p className="muted small">Independent video · <Link href="/projects/new?choose=1">Change destination</Link></p>}
      {editorial && <p><Link className="button secondary" href="/projects/new/editorial">Review authored illustrated draft</Link></p>}
      <NewProjectForm />
    </>
  );
}
