import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChannelManager } from "./channel-manager";
import { CreatorChannelLibrary } from "./creator-channel-library";
import Link from "next/link";

export const metadata: Metadata = { title: "Channels" };
export const dynamic = "force-dynamic";

export default function ChannelsPage() {
  const authoring = process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING === "1";
  if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1")
    return (
      <>
        <div className="page-heading">
          <div>
            <p className="eyebrow">Creator workspace</p>
            <h1>Channels</h1>
            <p className="muted">
              Organize videos and choose exact theme versions for each channel.
            </p>
          </div>
          {authoring && (
            <Link className="button secondary" href="/channels/profiles">
              Manage theme profiles
            </Link>
          )}
        </div>
        <CreatorChannelLibrary authoring={authoring} />
      </>
    );
  if (!authoring) notFound();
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
