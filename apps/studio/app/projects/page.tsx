import { ImportedVideos } from "../imported-videos";
import Link from "next/link";
import type { Metadata } from "next";
import { ProjectList } from "../project-list";
import { StudioIcon } from "../studio-shell";
export const metadata: Metadata = { title: "Projects" };
export default function ProjectsPage() {
  const creator = process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1";
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Workspace</p>
          <h1>{creator ? "Videos" : "Projects"}</h1>
          <p className="muted">
            Open a saved project or start a new creative brief.
          </p>
        </div>
        {!creator && <Link className="button primary" href="/projects/new">
          <StudioIcon name="plus" />
          {creator ? "New video" : "New project"}
        </Link>}
      </div>
      {creator && <nav aria-label="Video library views" className="form-actions"><Link href="/projects" aria-current="page" className="button primary">All videos</Link><Link href="/standalone" className="button secondary">Standalone videos</Link></nav>}
      <ImportedVideos />
      <ProjectList createHref={creator ? "/projects/new?choose=1" : "/projects/new"} />
    </>
  );
}
