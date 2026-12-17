import Link from "next/link";
import { HealthPanel } from "./health-panel";
import { ProjectList } from "./project-list";
import { StudioIcon } from "./studio-shell";

export default function Home() {
  const creator = process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1";
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Creator workspace</p>
          <h1>Overview</h1>
          <p className="muted">
            Manage your projects and check the local production environment.
          </p>
        </div>
        {!creator && <Link href="/projects/new" className="button primary">
          <StudioIcon name="plus" />
          New project
        </Link>}
      </div>
      <section className="hero-panel">
        <div>
          <p className="eyebrow">From idea to motion</p>
          <h2>Start your next video.</h2>
          <p>
            Define a creative brief, keep your work on your machine, and build
            toward a reviewed, narrated animation.
          </p>
          <Link className="button primary" href={creator ? "/projects/new?choose=1" : "/projects/new"}>
            {creator ? "Create a video" : "Create a project"} <StudioIcon name="arrow" />
          </Link>
        </div>
        <div className="hero-graphic" aria-hidden="true">
          <div className="hero-frame">
            <span className="hero-mini">FRAMEPILOT</span>
            <span className="hero-play">▶</span>
            <span className="hero-bars">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="hero-timeline">
            <i />
            <i />
            <i />
          </div>
        </div>
      </section>
      <ProjectList compact createHref={creator ? "/projects/new?choose=1" : "/projects/new"} />
      <HealthPanel />
    </>
  );
}
