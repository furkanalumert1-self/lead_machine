import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/auth", "/setup", "/ui-preview"];
/** Headers that carry the identity verified HERE; any client-supplied copy is always removed. */
const TRUST_HEADERS = ["x-cli-user", "x-cli-email", "x-cli-ws", "x-cli-bootstrap"];
const WS_COOKIE = "cli_ws";

/**
 * Performance: the session is verified ONCE per request (auth.getUser) and passed to server components
 * via trusted request headers, so pages don't call Supabase Auth again. Workspace bootstrap
 * (ensure_workspace_defaults RPC) runs at most once a day per browser (cookie), not on every page.
 * Row Level Security still protects every query with the user's JWT.
 */
export async function middleware(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const path = req.nextUrl.pathname;
  const headers = new Headers(req.headers);
  TRUST_HEADERS.forEach((h) => headers.delete(h));
  if (!url || !key) {
    if (path.startsWith("/setup") || (path.startsWith("/ui-preview") && process.env.UI_PREVIEW === "1")) return NextResponse.next({ request: { headers } });
    return NextResponse.redirect(new URL("/setup", req.url));
  }
  const pending: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];
  const sb = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => list.forEach((c) => { req.cookies.set(c.name, c.value); pending.push(c); }),
    },
  });
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user && !PUBLIC.some((p) => path.startsWith(p))) {
    const res = NextResponse.redirect(new URL("/login", req.url));
    pending.forEach((c) => res.cookies.set(c.name, c.value, c.options));
    return res;
  }
  let wsCookie: string | null = null;
  if (user) {
    headers.set("x-cli-user", user.id);
    if (user.email) headers.set("x-cli-email", user.email);
    const [wsId, wsUid] = (req.cookies.get(WS_COOKIE)?.value ?? "").split(".");
    if (wsId && wsUid === user.id) headers.set("x-cli-ws", wsId);
    else {
      const { data: ws, error } = await sb.rpc("ensure_workspace_defaults");
      if (!error && ws) { headers.set("x-cli-ws", ws as string); wsCookie = `${ws}.${user.id}`; }
      else headers.set("x-cli-bootstrap", "legacy"); // migration 3 not applied yet → old per-page path
    }
  }
  const res = NextResponse.next({ request: { headers } });
  pending.forEach((c) => res.cookies.set(c.name, c.value, c.options));
  if (wsCookie) res.cookies.set(WS_COOKIE, wsCookie, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: "/", maxAge: 86400 });
  return res;
}

// cron + webhook routes authenticate with their own secrets; static assets never need auth
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|api/cron|api/webhooks|.*\\.(?:svg|png|jpg|ico|webp)$).*)"] };
