import { NextResponse } from "next/server";
import { getSessionContext, getServerClient } from "@/lib/supabase/server";

/** Lazy lead detail for the drawer: one contact + its company, memberships, last replies and current scores (RLS-scoped). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const sb = await getServerClient();
  const { data: c } = await sb.from("contacts")
    .select("id, full_name, first_name, last_name, job_title, seniority, department, primary_email, phone, linkedin_url, lead_source, lead_score, segment, research_status, personalization_status, reply_status, last_contacted_at, created_at, companies(id, legal_name, brand_name, domain, website, country, city, industry, category, employee_count)")
    .eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!c) return NextResponse.json({ error: "not found" }, { status: 404 });
  const [{ data: memberships }, { data: replies }, { data: scores }] = await Promise.all([
    sb.from("campaign_leads").select("id, status, interest_status, last_contacted_at, campaigns(id, name)").eq("contact_id", id).limit(20),
    sb.from("replies").select("id, subject, received_at, current_category").eq("contact_id", id).order("received_at", { ascending: false }).limit(5),
    sb.from("lead_scores").select("total, segment, products(name)").eq("contact_id", id).eq("is_current", true),
  ]);
  return NextResponse.json({ contact: c, memberships: memberships ?? [], replies: replies ?? [], scores: scores ?? [] }, { headers: { "cache-control": "private, max-age=15" } });
}
