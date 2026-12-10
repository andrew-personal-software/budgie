import { defineConfig } from "tsup";
import pkg from "./package.json" with { type: "json" };

export default defineConfig({
  entry: { migrate: "src/cli/migrate.ts", jobs: "src/cli/jobs.ts" },
  format: "cjs",
  target: "node22",
  removeNodeProtocol: false,
  banner: { js: "#!/usr/bin/env node" },
  external: Object.keys(pkg.dependencies ?? {}),
});
