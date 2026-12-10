import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Runs the Python CLI (`newsletter <args> --json`) and parses its stdout. Phase 1 only: discovery is still Python. */
export async function runPython(args: string[]): Promise<unknown> {
  const bin = process.env.BUDGIE_PYTHON ?? "/app/.venv/bin/newsletter";
  const { stdout } = await run(bin, [...args, "--json"], { timeout: 120_000, maxBuffer: 4 << 20 });
  return JSON.parse(stdout);
}
