import type { Metadata } from "next";
import Link from "next/link";
import { NewProjectForm } from "./new-project-form";
export const metadata: Metadata = { title: "New project" };
export default function NewProjectPage() {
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
      <NewProjectForm />
    </>
  );
}
