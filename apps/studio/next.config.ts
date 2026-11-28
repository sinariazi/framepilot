import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@framepilot/runtime"],
  serverExternalPackages: ["pg"],
};

export default nextConfig;
