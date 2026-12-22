import { DEMO } from "@/demo/flag";

const need = (name: string) => {
  const v = process.env[name];
  if (!v && process.env.NODE_ENV === "production" && !DEMO) throw new Error(`${name} must be set`);
  return v ?? `dev-${name.toLowerCase()}`;
};

export const env = {
  get linkSecret() { return need("LINK_SIGNING_SECRET"); },
};
