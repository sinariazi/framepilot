import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ChannelManager } from "../channel-manager";

export const metadata: Metadata = { title: "Theme profiles" };
export const dynamic = "force-dynamic";
export default function ThemeProfilesPage() {
  if (process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING !== "1") notFound();
  return (
    <>
      <Link className="back-link" href={process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1" ? "/styles" : "/channels"}>
        ← Style library
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Versioned visual identity</p>
          <h1>Theme profiles</h1>
          <p className="muted">
            Reuse the existing immutable profile editor. Saving a successor does
            not change any channel or project selection.
          </p>
        </div>
      </div>
      <ChannelManager />
    </>
  );
}
