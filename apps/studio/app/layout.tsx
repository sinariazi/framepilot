import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StudioShell } from "./studio-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "FramePilot Studio", template: "%s | FramePilot" },
  description: "Local-first AI-assisted video production.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <StudioShell>{children}</StudioShell>
      </body>
    </html>
  );
}
