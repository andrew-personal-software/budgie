import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    agentRules: false,
    // The portfolio site serves this project at /budgie, where the old demo lived.
    redirects: async () => [
        { source: "/budgie/:path*", destination: "https://budgie.andrewminghanjiang.com/:path*", permanent: false },
    ],
};

export default nextConfig;
