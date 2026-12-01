import { NextResponse } from "next/server";
import { getSessionContext, getServerClient } from "@/lib/supabase/server";
import { toCsv } from "@/lib/import/parse";

export const runtime = "nodejs";

/** Export a campaign's archived leads incl. all custom variables (original case). */
export async function GET(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = await getServerClient();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const { data: camp } = await sb.from("campaigns").select("name").eq("id", id).eq("workspace_id", ctx.workspaceId).single();
  if (!camp) return NextResponse.json({ error: "not found" }, { status: 404 });
  const rows: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await sb.from("campaign_leads").select("email, status, interest_status, verification_status, email_reply_count, last_contacted_at, custom_variables, contacts(first_name, last_name, job_title), companies(legal_name, brand_name, domain)").eq("campaign_id", id).range(from, from + 999);
    for (const l of data ?? []) {
      const ct = l.contacts as unknown as { first_name: string; last_name: string; job_title: string } | null;
      const co = l.companies as unknown as { legal_name: string; brand_name: string; domain: string } | null;
      rows.push({ email: l.email, first_name: ct?.first_name, last_name: ct?.last_name, job_title: ct?.job_title, company_name: co?.legal_name, brand: co?.brand_name, domain: co?.domain, status: l.status, interest_status: l.interest_status, verification_status: l.verification_status, replies: l.email_reply_count, last_contacted_at: l.last_contacted_at, ...(l.custom_variables as Record<string, unknown>) });
    }
    if ((data ?? []).length < 1000) break;
  }
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  await sb.from("audit_logs").insert({ workspace_id: ctx.workspaceId, actor_user_id: ctx.userId, actor_kind: "user", action: "export.campaign_leads", entity_id: id, details: { count: rows.length } });
  return new NextResponse("﻿" + toCsv(headers, rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="campaign-${id}.csv"` } });
}
