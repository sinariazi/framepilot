import type { Metadata } from "next";
import Link from "next/link";
import { IdSchema } from "@framepilot/schemas";
import { loadRuntimeConfig } from "@framepilot/runtime";
import { ProjectDetail } from "./project-detail";
import { ChannelProjectBoundary } from "../../channels/channel-project-boundary";
export const metadata: Metadata = { title: "Project" };
export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = IdSchema.safeParse((await params).id);
  let localModel: string | null = null;
  try {
    localModel = loadRuntimeConfig().ollamaModel;
  } catch {
    // Diagnostics owns sanitized configuration errors. Never expose the env.
  }
  return (
    <>
      <Link className="back-link" href="/projects">
        ← Projects
      </Link>
      {id.success ? (
        <ChannelProjectBoundary
          projectId={id.data}
          enabled={process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING === "1"}
        >
          <ProjectDetail
            key={id.data}
            projectId={id.data}
            localModel={localModel}
            hostedEnabled={
              process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION === "1"
            }
            modularEnabled={
              process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY === "1" &&
              process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION === "1" &&
              process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING === "1"
            }
          />
        </ChannelProjectBoundary>
      ) : (
        <div className="notice error" role="alert">
          Invalid project identifier.
        </div>
      )}
    </>
  );
}
