import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectList } from "../project-list";

export const metadata: Metadata = { title: "Standalone videos" };
export const dynamic = "force-dynamic";
export default function StandalonePage() {
  if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1") notFound();
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Video library</p>
          <h1>Standalone videos</h1>
          <p className="muted">
            Independent projects, including videos that reuse a channel theme
            without joining that channel.
          </p>
        </div>
        <Link className="button primary" href="/projects/new">
          New standalone video
        </Link>
      </div>
      <nav aria-label="Video library views" className="form-actions"><Link href="/projects" className="button secondary">All videos</Link><Link href="/standalone" aria-current="page" className="button primary">Standalone videos</Link></nav>
      <p>
        <Link className="button secondary" href="/projects/new?savedTheme=1">
          Reuse a saved theme
        </Link>
      </p>
      <ProjectList channelId={null} />
    </>
  );
}
