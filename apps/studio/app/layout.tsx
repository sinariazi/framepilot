import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StudioShell } from "./studio-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "FramePilot Studio", template: "%s | FramePilot" },
  description: "Local-first AI-assisted video production.",
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <StudioShell
          creatorWorkflow={
            process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1"
          }
          channelAuthoring={
            process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING === "1"
          }
        >
          {children}
        </StudioShell>
      </body>
    </html>
  );
}
