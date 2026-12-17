import type { Metadata } from "next";
import Link from "next/link";
import { BrandManager } from "./brand-manager";

export const metadata: Metadata = { title: "Brand presets" };

export default function BrandPresetsPage() {
  return (
    <>
      {process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW === "1" && <Link className="back-link" href="/styles">← Styles &amp; themes</Link>}
      <div className="page-heading">
        <div>
          <p className="eyebrow">Creative identity</p>
          <h1>Brand presets</h1>
          <p className="muted">
            Manage reusable visual styles. Saved versions are immutable.
          </p>
        </div>
      </div>
      <BrandManager />
    </>
  );
}
