import type { SupabaseClient } from "@supabase/supabase-js";
import { computeWorkflow } from "./workflow";

/** Funnel + workflow for one search. Missing steps are null (shown as "unavailable"), never 0 by default. */
export async function searchFunnel(sb: SupabaseClient, searchId: string) {
  const { data: m } = await sb.from("search_performance_metrics").select("*").eq("search_id", searchId).maybeSingle();
  const { data: imports } = await sb.from("import_jobs").select("id, status").eq("apollo_search_id", searchId);
  const { data: contacts } = await sb.from("contacts").select("id, company_id").eq("source_search_id", searchId).limit(20000);
  const companyIds = [...new Set((contacts ?? []).map((c) => c.company_id).filter(Boolean))] as string[];
  const cos: Array<{ research_status: string }> = [];
  for (let i = 0; i < companyIds.length; i += 300) {
    const { data } = await sb.from("companies").select("research_status").in("id", companyIds.slice(i, i + 300));
    cos.push(...(data ?? []));
  }
  let personalized = 0;
  if (companyIds.length) {
    const { data: pr } = await sb.from("personalization_records").select("company_id").in("company_id", companyIds.slice(0, 1000)).eq("is_current", true);
    personalized = new Set((pr ?? []).map((p) => p.company_id)).size;
  }
  const ids = (contacts ?? []).map((c) => c.id);
  const { data: rq } = ids.length ? await sb.from("review_queue").select("bucket").in("contact_id", ids.slice(0, 1000)) : { data: [] as Array<{ bucket: string }> };
  const { data: links } = await sb.from("search_campaign_links").select("campaigns(status)").eq("search_id", searchId).eq("relation", "fed");
  const { count: transferred } = ids.length ? await sb.from("campaign_leads").select("id", { count: "exact", head: true }).in("contact_id", ids.slice(0, 1000)).eq("added_by_app", true) : { count: 0 };
  const wf = computeWorkflow({
    hasSearch: true,
    imports: { total: imports?.length ?? 0, completed: (imports ?? []).filter((i) => i.status === "completed").length },
    companies: { total: cos.length, queued: cos.filter((c) => ["queued", "pending"].includes(c.research_status)).length, inProgress: cos.filter((c) => c.research_status === "in_progress").length, researched: cos.filter((c) => ["completed", "incomplete", "failed", "skipped"].includes(c.research_status)).length },
    personalized,
    reviewed: { total: rq?.length ?? 0, ready: (rq ?? []).filter((r) => r.bucket === "ready_for_approval").length, approved: (rq ?? []).filter((r) => r.bucket === "approved").length },
    transferred: transferred ?? 0,
    campaignStatuses: (links ?? []).map((l) => (l.campaigns as unknown as { status: string } | null)?.status ?? "").filter(Boolean),
  });
  const hasImports = !!imports?.length;
  const funnel = [
    { key: "apollo_result_count", label: "Apollo sonuç sayısı (siz girdiniz)", value: m?.apollo_result_count ?? null },
    { key: "imported_rows", label: "İçe aktarılan satır", value: hasImports ? m?.imported_rows ?? null : null },
    { key: "unique_leads", label: "Tekil lead", value: hasImports ? m?.unique_leads ?? null : null },
    { key: "qualified_leads", label: "Nitelikli lead", value: hasImports ? m?.qualified_leads ?? null : null },
    { key: "campaign_ready_leads", label: "Kampanyaya hazır", value: hasImports ? m?.campaign_ready_leads ?? null : null },
    { key: "contacted_leads", label: "İletişim kurulan", value: transferred ? m?.contacted_leads ?? null : null },
    { key: "positive_replies", label: "Olumlu yanıt", value: transferred ? m?.positive_replies ?? null : null },
    { key: "meetings", label: "Toplantı", value: transferred ? m?.meetings ?? null : null },
    { key: "closed_won", label: "Kazanılan", value: transferred ? m?.closed_won ?? null : null },
  ];
  return { funnel, workflow: wf, companyIds };
}
