import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { NativeThemeManager } from "./native-theme-manager";
export const metadata: Metadata = { title: "Production themes" };
export const dynamic = "force-dynamic";
export default function ProductionThemesPage() {
  if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1") notFound();
  return (
    <>
      <Link className="back-link" href="/styles">
        ← Styles & themes
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Saved native themes</p>
          <h1>Production themes</h1>
          <p className="muted">
            Version the existing Studio visual theme for Fast and Manual videos.
            No change to existing projects.
          </p>
        </div>
      </div>
      <NativeThemeManager />
    </>
  );
}
