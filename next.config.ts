import type { NextConfig } from "next";
import { BASE_PATH } from "./src/demo/flag";

const nextConfig: NextConfig = {
    agentRules: false,
    // The demo build (src/demo) is served inside the portfolio site at /budgie.
    basePath: BASE_PATH || undefined,
    // The demo's in-memory Postgres loads its WebAssembly from node_modules.
    serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector", "@electric-sql/pglite-socket"],
};

export default nextConfig;
