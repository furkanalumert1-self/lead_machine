import { NextResponse } from "next/server";
import { getSessionContext, getServerClient } from "@/lib/supabase/server";
import { buildLeadPayloads } from "@/lib/push";
import { toCsv } from "@/lib/import/parse";

export const runtime = "nodejs";

/** CSV export of approved leads with all personalization variables (formula-injection safe). */
export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = await getServerClient();
  const url = new URL(req.url);
  const product = url.searchParams.get("product");
  const min = Number(url.searchParams.get("min") ?? 0);
  let q = sb.from("review_queue").select("contact_id, contacts(lead_score)").eq("workspace_id", ctx.workspaceId).eq("bucket", "approved").limit(10000);
  if (product) q = q.eq("product_id", product);
  const { data } = await q;
  const ids = (data ?? []).filter((r) => ((r.contacts as unknown as { lead_score: number } | null)?.lead_score ?? 0) >= min).map((r) => r.contact_id);
  const { leads } = await buildLeadPayloads(sb, ctx.workspaceId, ids, {}, null);
  const varNames = [...new Set(leads.flatMap((l) => Object.keys(l.custom_variables)))];
  const headers = ["email", "first_name", "last_name", "company_name", "website", "job_title", ...varNames];
  const csv = toCsv(headers, leads.map((l) => ({ ...l, ...l.custom_variables })));
  await sb.from("audit_logs").insert({ workspace_id: ctx.workspaceId, actor_user_id: ctx.userId, actor_kind: "user", action: "export.csv", details: { count: leads.length, product } });
  return new NextResponse("﻿" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="approved-leads-${Date.now()}.csv"` } });
}
