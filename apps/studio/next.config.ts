import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@framepilot/media",
    "@framepilot/runtime",
    "@framepilot/schemas",
    "@framepilot/storage",
  ],
  serverExternalPackages: ["pg"],
};

export default nextConfig;
