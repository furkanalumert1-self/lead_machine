/**
 * Server-only environment access. Never import this file from a client component.
 * Each integration reports "not connected" when its key is absent — we never fake data.
 */
// NOTE: also used by the standalone worker (plain Node), so no "server-only" import here.

function opt(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export const env = {
  supabaseUrl: opt("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: opt("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceRoleKey: opt("SUPABASE_SERVICE_ROLE_KEY"),
  instantlyApiKey: opt("INSTANTLY_API_KEY"),
  instantlyWebhookSecret: opt("INSTANTLY_WEBHOOK_SECRET"),
  apifyToken: opt("APIFY_TOKEN"),
  apolloApiKey: opt("APOLLO_API_KEY"),
  prospeoApiKey: opt("PROSPEO_API_KEY"),
  leadmashApiKey: opt("LEADMASH_API_KEY"),
  llmProvider: (opt("LLM_PROVIDER") ?? "anthropic") as "anthropic" | "openai" | "none",
  anthropicApiKey: opt("ANTHROPIC_API_KEY"),
  anthropicModel: opt("ANTHROPIC_MODEL") ?? "claude-haiku-5-5",
  openaiApiKey: opt("OPENAI_API_KEY"),
  openaiModel: opt("OPENAI_MODEL") ?? "gpt-4o-mini",
  cronSecret: opt("CRON_SECRET"),
  appUrl: opt("APP_URL") ?? opt("VERCEL_PROJECT_PRODUCTION_URL"),
};

export type ProviderKey = "instantly" | "apify" | "apollo" | "prospeo" | "leadmash" | "llm";

export function isConfigured(p: ProviderKey): boolean {
  switch (p) {
    case "instantly": return !!env.instantlyApiKey;
    case "apify": return !!env.apifyToken;
    case "apollo": return !!env.apolloApiKey;
    case "prospeo": return !!env.prospeoApiKey;
    case "leadmash": return !!env.leadmashApiKey;
    case "llm": return env.llmProvider === "anthropic" ? !!env.anthropicApiKey : env.llmProvider === "openai" ? !!env.openaiApiKey : false;
  }
}

export function supabaseConfigured(): boolean {
  return !!(env.supabaseUrl && env.supabaseAnonKey);
}
