import type { NextConfig } from "next";

const config: NextConfig = {
  // The scanner reads .ipa/.apk files with Node APIs; keep its parsers on the server.
  serverExternalPackages: ["@shipcheck/core"],
  poweredByHeader: false,
  // Store declaration uploads (Play Data safety CSV, App Store label JSON) are capped at 2 MB in code.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
};

export default config;
