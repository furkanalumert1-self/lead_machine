import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "../env";

/** Per-request client bound to the logged-in user (RLS enforced). */
export async function getServerClient() {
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
}

export type SessionContext = { userId: string; email: string | null; workspaceId: string };

/** Returns the user + their (first) workspace, or null when signed out. */
export async function getSessionContext(): Promise<SessionContext | null> {
  const sb = await getServerClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: m } = await sb
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", data.user.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!m) return null;
  return { userId: data.user.id, email: data.user.email ?? null, workspaceId: m.workspace_id };
}
