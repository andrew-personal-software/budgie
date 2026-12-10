import type { Adapter } from "@/core/ingest/base";
import { PoliteClient } from "@/core/ingest/http";
import { defaultAdapters } from "@/core/ingest/sources";

const g = globalThis as { budgieAdapters?: Adapter[] };

/** The adapters the source routes discover with. Tests swap in fakes. */
export const adapters = () => (g.budgieAdapters ??= defaultAdapters());
export const setAdapters = (a: Adapter[]) => { g.budgieAdapters = a; };
export const client = () => new PoliteClient();
