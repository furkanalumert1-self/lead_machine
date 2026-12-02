import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { env } from "../env";

/** Per-request client bound to the logged-in user (RLS enforced). */
export const getServerClient = cache(async function getServerClient() {
  const cookieStore = await cookies();
  return createServerClient(env.supabaseUrl!, env.supabaseAnonKey!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // called from a Server Component — middleware refreshes the session
        }
      },
    },
  });
});

export type SessionContext = { userId: string; email: string | null; workspaceId: string };

/**
 * Returns the user + workspace, or null when signed out. Deduplicated per request (React cache).
 * Fast path: identity verified by middleware (trusted x-cli-* headers, client copies are stripped there);
 * fallback: verify with Supabase Auth (e.g. when middleware did not run).
 */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  const h = await headers();
  const uid = h.get("x-cli-user"), ws = h.get("x-cli-ws");
  if (uid && ws) return { userId: uid, email: h.get("x-cli-email"), workspaceId: ws };
  const sb = await getServerClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: m } = await sb.from("workspace_members").select("workspace_id").eq("user_id", data.user.id).order("created_at").limit(1).maybeSingle();
  if (!m) return null;
  return { userId: data.user.id, email: data.user.email ?? null, workspaceId: m.workspace_id };
});
