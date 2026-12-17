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
  }>;
}) {
  const params = await searchParams;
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
          <p className="eyebrow">New project</p>
          <h1>Define your video</h1>
          <p className="muted">
            Choose your topic, production mode, visual theme and visual sources.
            Create a private automatic video or continue in the detailed editing
            workflow.
          </p>
        </div>
      </div>
      {process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1" && <section className="panel" aria-label="Video destination"><h2>Choose where this video belongs</h2><p className="muted">This form creates a standalone video with a new visual setup. For an existing channel, choose it first so its exact saved theme is retained.</p><div className="form-actions"><Link href="/channels" className="button secondary">Create in a channel</Link><Link href="/projects/new?savedTheme=1" className="button secondary">Standalone with saved theme</Link></div></section>}
      <NewProjectForm />
    </>
  );
}
