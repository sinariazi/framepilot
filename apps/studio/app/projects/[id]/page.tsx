import type { Metadata } from "next";
import Link from "next/link";
import { IdSchema } from "@framepilot/schemas";
import { ProjectDetail } from "./project-detail";
export const metadata: Metadata = { title: "Project" };
export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = IdSchema.safeParse((await params).id);
  return (
    <>
      <Link className="back-link" href="/projects">
        ← Projects
      </Link>
      {id.success ? (
        <ProjectDetail
          key={id.data}
          projectId={id.data}
          modularEnabled={
            process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY === "1" &&
            process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION === "1" &&
            process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING === "1"
          }
        />
      ) : (
        <div className="notice error" role="alert">
          Invalid project identifier.
        </div>
      )}
    </>
  );
}
