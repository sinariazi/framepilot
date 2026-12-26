import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@framepilot/ai",
    "@framepilot/media",
    "@framepilot/runtime",
    "@framepilot/schemas",
    "@framepilot/storage",
    "@framepilot/video",
    "@framepilot/timeline",
  ],
  serverExternalPackages: ["pg"],
};

export default nextConfig;
