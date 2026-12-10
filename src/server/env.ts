const need = (name: string) => {
  const v = process.env[name];
  if (!v && process.env.NODE_ENV === "production") throw new Error(`${name} must be set`);
  return v ?? `dev-${name.toLowerCase()}`;
};

export const env = {
  get sessionSecret() { return need("SESSION_SECRET"); },
  get linkSecret() { return need("LINK_SIGNING_SECRET"); },
  get apiToken() { return process.env.API_TOKEN ?? ""; },
  get passwordHash() { return process.env.APP_PASSWORD_HASH ?? ""; },
};
