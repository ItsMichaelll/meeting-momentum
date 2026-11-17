import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: "security",
  },
  devIndicators: false,
  output: "export",
  trailingSlash: true,
};

export default nextConfig;
