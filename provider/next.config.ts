import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = { experimental: { globalNotFound: true },
  turbopack: { root: path.join(__dirname, "..") },
  devIndicators: false };
export default nextConfig;
