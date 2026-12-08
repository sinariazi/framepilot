import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChannelManager } from "./channel-manager";

export const metadata: Metadata = { title: "Channels" };
export const dynamic = "force-dynamic";

export default function ChannelsPage() {
  if (process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING !== "1") notFound();
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Channel identity</p>
          <h1>Channels</h1>
          <p className="muted">
            Manage immutable profiles and prepare channel-bound video drafts.
          </p>
        </div>
      </div>
      <p className="notice">
        Private authoring preview. Generation and rendering are not enabled for
        channel drafts.
      </p>
      <ChannelManager />
    </>
  );
}
