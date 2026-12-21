import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    agentRules: false,
    // The demo build (src/demo/data.ts) is served inside the portfolio site at /budgie.
    basePath: process.env.NEXT_PUBLIC_DEMO === "1" ? "/budgie" : undefined,
};

export default nextConfig;
