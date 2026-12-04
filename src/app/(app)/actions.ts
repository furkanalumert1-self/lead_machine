"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { requireSession } from "@/lib/session";
import { enqueue, audit } from "@/lib/jobs/queue";
import { env, isConfigured } from "@/lib/env";
import { InstantlyClient } from "@/lib/integrations/instantly/client";
import { POLLING_RESOURCES, nextWeekday } from "@/lib/sync/polling";
import { PROBES, classifyProbe } from "@/lib/jobs/handlers/instantly";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseImportFile } from "@/lib/import/parse";
import { autoMap, TARGET_FIELDS } from "@/lib/import/mapping";
import { dryRunImport } from "@/lib/import/dry-run";
import { estimateDiscoveryCost } from "@/lib/costs";
import { addSuppression, MANDATORY_REASONS, type SuppressionReason } from "@/lib/suppression";
import { REPLY_CATEGORIES } from "@/lib/replies/classify";
import { sampleApprovalRate } from "@/lib/lookalike";
import { getAdminClient } from "@/lib/supabase/admin";
import { suppressionFreshnessProblem } from "@/lib/sync/freshness";

const s = (f: FormData, k: string) => { const v = f.get(k); return v == null || v === "" ? null : String(v); };
const list = (v: string | null) => (v ? v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : []);
const num = (v: string | null) => (v == null ? null : Number(v));

// ---------------------------------------------------------------- shell
export async function setLanguage(f: FormData) {
  (await cookies()).set("lang", s(f, "lang") === "en" ? "en" : "tr", { path: "/", maxAge: 31536000 });
  revalidatePath("/", "layout");
}
export async function setTheme(f: FormData) {
  const v = s(f, "theme");
  (await cookies()).set("theme", v === "light" || v === "dark" ? v : "system", { path: "/", maxAge: 31536000, sameSite: "lax" });
  revalidatePath("/", "layout");
}
export async function hideOnboarding() {
  (await cookies()).set("onb_hidden", "1", { path: "/", maxAge: 31536000, sameSite: "lax" });
  revalidatePath("/");
}

/** Topbar product selector: filters dashboard, campaigns, review queue, searches, audiences. */
export async function setProduct(f: FormData) {
  const v = s(f, "product");
  const c = await cookies();
  if (v && /^[0-9a-f-]{36}$/.test(v)) c.set("product", v, { path: "/", maxAge: 31536000, sameSite: "lax" });
  else c.delete("product");
  revalidatePath("/", "layout");
}
export async function signOut() {
  const { sb } = await requireSession();
  await sb.auth.signOut();
  redirect("/login");
}

// ---------------------------------------------------------------- Instantly
/** Creates the polling schedules (idempotent). Legacy webhook-era schedule is disabled. */
async function ensurePollingSchedules(sb: SupabaseClient, ws: string) {
  for (const r of POLLING_RESOURCES) {
    const weekly = r.jobType === "audience.weekly";
    await sb.from("scheduled_jobs").upsert({
      workspace_id: ws, job_type: r.jobType, interval_minutes: r.defaultMinutes, payload: {},
      next_run_at: (weekly ? nextWeekday(1, 6) : new Date(Date.now() + Math.min(r.defaultMinutes, 15) * 60_000)).toISOString(),
    }, { onConflict: "workspace_id,job_type,payload", ignoreDuplicates: true });
  }
  await sb.from("scheduled_jobs").update({ enabled: false }).eq("workspace_id", ws).eq("job_type", "instantly.sync_status");
}

/** Test API Connection: read-only probes of each endpoint the app uses (runs inline, ~6 requests). */
export async function testInstantly() {
  const { sb, workspaceId, userId } = await requireSession();
  if (!env.instantlyApiKey) return;
  const api = new InstantlyClient(env.instantlyApiKey);
  const rows = [];
  for (const p of PROBES) {
    const r = await api.probe(p.endpoint, { method: p.method, body: p.body });
    const st = classifyProbe(r.status);
    rows.push({ workspace_id: workspaceId, provider: "instantly", capability: p.capability, endpoint: `${p.method ?? "GET"} /api/v2${p.endpoint}`, status: p.capability.startsWith("webhooks") && st === "available" ? "not_used" : st, http_status: r.status, detail: r.detail.slice(0, 200), checked_at: new Date().toISOString() });
  }
  await sb.from("integration_capabilities").upsert(rows, { onConflict: "workspace_id,provider,capability" });
  const ok = rows[0].status === "available";
  await sb.from("integration_connections").upsert({ workspace_id: workspaceId, provider: "instantly", status: ok ? "connected" : "error", last_error: ok ? null : `${rows[0].http_status}: ${rows[0].detail}`, last_checked_at: new Date().toISOString() }, { onConflict: "workspace_id,provider" });
  await sb.from("api_usage").insert({ workspace_id: workspaceId, provider: "instantly", operation: "capabilities", units: api.requestCount, cost_usd: 0 });
  await audit(sb, workspaceId, "instantly.connection_tested", { actorUserId: userId, actorKind: "user", details: Object.fromEntries(rows.map((r) => [r.capability, r.status])) });
  revalidatePath("/integrations");
}

/** Start Initial Sync: full history of everything the key can read. */
export async function startInstantlySync() {
  const { sb, workspaceId, userId } = await requireSession();
  if (!env.instantlyApiKey) throw new Error("INSTANTLY_API_KEY is not set");
  await ensurePollingSchedules(sb, workspaceId);
  await enqueue(sb, workspaceId, "instantly.detect_capabilities", { trigger: "initial" }, { dedupeKey: "capabilities", priority: 5 });
  await enqueue(sb, workspaceId, "instantly.sync_campaigns", { fresh: true, withLeads: true, trigger: "initial" }, { dedupeKey: "campaigns", priority: 20 });
  await enqueue(sb, workspaceId, "instantly.sync_replies", { full: true, trigger: "initial" }, { dedupeKey: "replies", priority: 40 });
  await enqueue(sb, workspaceId, "instantly.sync_bounces", { trigger: "initial" }, { dedupeKey: "bounces", priority: 30 });
  await enqueue(sb, workspaceId, "instantly.sync_metrics", { trigger: "initial" }, { dedupeKey: "metrics", priority: 60 });
  await audit(sb, workspaceId, "instantly.initial_sync_started", { actorUserId: userId, actorKind: "user" });
  revalidatePath("/integrations"); revalidatePath("/campaigns");
}

/** Sync Now: one incremental round of every polling resource. */
export async function syncInstantlyNow() {
  const { sb, workspaceId } = await requireSession();
  await ensurePollingSchedules(sb, workspaceId);
  for (const [t, k] of [["instantly.sync_replies", "replies"], ["instantly.sync_bounces", "bounces"], ["instantly.sync_campaigns", "campaigns"], ["instantly.sync_active_leads", "active_leads"], ["instantly.sync_metrics", "metrics"]] as const) {
    await enqueue(sb, workspaceId, t, { trigger: "manual" }, { dedupeKey: k, priority: 25 });
  }
  revalidatePath("/integrations");
}

/** Resume Failed Sync: re-queue every checkpoint left in error / in_progress (handlers resume from the stored cursor). */
export async function resumeFailedSync() {
  const { sb, workspaceId } = await requireSession();
  const { data: cps } = await sb.from("sync_checkpoints").select("scope, status").eq("workspace_id", workspaceId).eq("provider", "instantly").in("status", ["error", "in_progress"]);
  for (const c of cps ?? []) {
    if (c.scope === "campaigns") await enqueue(sb, workspaceId, "instantly.sync_campaigns", { trigger: "resume" }, { dedupeKey: "campaigns", priority: 20 });
    else if (c.scope.startsWith("leads:")) {
      const ext = c.scope.slice(6);
      const { data: camp } = await sb.from("campaigns").select("id").eq("workspace_id", workspaceId).eq("external_id", ext).maybeSingle();
      if (camp) await sb.from("sync_checkpoints").update({ status: "in_progress" }).eq("workspace_id", workspaceId).eq("scope", c.scope);
      if (camp) await enqueue(sb, workspaceId, "instantly.sync_leads", { campaignId: camp.id, externalId: ext, trigger: "resume" }, { dedupeKey: `leads:${ext}`, priority: 30 });
    } else if (c.scope === "emails:received") await enqueue(sb, workspaceId, "instantly.sync_replies", { trigger: "resume" }, { dedupeKey: "replies", priority: 30 });
  }
  await sb.from("jobs").update({ status: "queued", attempts: 0, run_after: new Date().toISOString() }).eq("workspace_id", workspaceId).like("type", "instantly.%").in("status", ["failed", "dead"]);
  revalidatePath("/integrations");
}

/** Full Resync: resets cursors (never data) and re-reads everything. */
export async function fullResync(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  if (s(f, "confirm") !== "yes") return;
  await sb.from("sync_checkpoints").update({ cursor: null, status: "completed" }).eq("workspace_id", workspaceId).eq("provider", "instantly");
  await enqueue(sb, workspaceId, "instantly.reconcile", { trigger: "full_resync" }, { dedupeKey: "reconcile", priority: 20 });
  await enqueue(sb, workspaceId, "instantly.sync_replies", { full: true, trigger: "full_resync" }, { dedupeKey: "replies_full", priority: 40 });
  await audit(sb, workspaceId, "instantly.full_resync", { actorUserId: userId, actorKind: "user" });
  revalidatePath("/integrations");
}

/** Pause / resume automatic polling (manual buttons keep working). */
export async function setAutoSync(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const enabled = s(f, "enabled") === "true";
  if (enabled) await ensurePollingSchedules(sb, workspaceId);
  await sb.from("scheduled_jobs").update({ enabled }).eq("workspace_id", workspaceId).like("job_type", "instantly.%").neq("job_type", "instantly.sync_status");
  const { data: conn } = await sb.from("integration_connections").select("settings").eq("workspace_id", workspaceId).eq("provider", "instantly").maybeSingle();
  await sb.from("integration_connections").upsert({ workspace_id: workspaceId, provider: "instantly", settings: { ...(conn?.settings ?? {}), auto_sync: enabled } }, { onConflict: "workspace_id,provider" });
  await audit(sb, workspaceId, enabled ? "instantly.auto_sync_resumed" : "instantly.auto_sync_paused", { actorUserId: userId, actorKind: "user" });
  revalidatePath("/integrations");
}

export async function syncCampaignLeads(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const id = s(f, "campaignId")!;
  const { data: c } = await sb.from("campaigns").select("external_id").eq("id", id).single();
  if (c?.external_id) {
    await enqueue(sb, workspaceId, "instantly.sync_leads", { campaignId: id, externalId: c.external_id }, { dedupeKey: `leads:${c.external_id}`, priority: 30 });
    await enqueue(sb, workspaceId, "instantly.sync_replies", { campaignExternalId: c.external_id, trigger: "manual" }, { dedupeKey: `replies:${c.external_id}`, priority: 30 });
  }
  revalidatePath(`/campaigns/${id}`);
}

/** OPTIONAL (WebhookSyncProvider): only if your Instantly plan includes webhooks. Polling works without it. */
export async function registerInstantlyWebhook() {
  const { sb, workspaceId, userId } = await requireSession();
  if (!env.instantlyApiKey || !env.instantlyWebhookSecret || !env.appUrl) throw new Error("INSTANTLY_API_KEY, INSTANTLY_WEBHOOK_SECRET and APP_URL are required");
  const base = env.appUrl.startsWith("http") ? env.appUrl : `https://${env.appUrl}`;
  const r = await new InstantlyClient(env.instantlyApiKey).createWebhook({
    target_hook_url: `${base}/api/webhooks/instantly?ws=${workspaceId}`, event_type: "all_events", name: "Callypso Lead Intelligence", campaign: null,
    headers: { "x-callypso-secret": env.instantlyWebhookSecret },
  });
  await sb.from("integration_connections").upsert({ workspace_id: workspaceId, provider: "instantly", settings: { webhook: { id: r.id, registered_at: new Date().toISOString() } } }, { onConflict: "workspace_id,provider" });
  await audit(sb, workspaceId, "instantly.webhook_registered", { actorUserId: userId, actorKind: "user", details: { id: r.id } });
  revalidatePath("/integrations");
}

export async function updateSchedule(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const minutes = Math.max(5, Number(s(f, "interval_minutes")));
  await sb.from("scheduled_jobs").update({ interval_minutes: minutes, enabled: s(f, "enabled") === "on" }).eq("workspace_id", workspaceId).eq("id", s(f, "id")!);
  revalidatePath("/automations");
}

export async function updateCampaignMeta(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  await sb.from("campaigns").update({ product_id: s(f, "product_id"), country: s(f, "country"), industry: s(f, "industry"), language: s(f, "language") }).eq("id", s(f, "id")!).eq("workspace_id", workspaceId);
  revalidatePath(`/campaigns/${s(f, "id")}`);
}

// ---------------------------------------------------------------- replies & pipeline
export async function setReplyCategory(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const category = s(f, "category")!;
  if (!REPLY_CATEGORIES.includes(category as never)) throw new Error("invalid category");
  const id = s(f, "replyId")!;
  await sb.from("reply_classifications").insert({ workspace_id: workspaceId, reply_id: id, category, confidence: 1, reason: s(f, "reason") ?? "Manual classification", method: "manual", created_by: userId });
  await sb.from("replies").update({ current_category: category, current_confidence: 1, manually_classified: true }).eq("id", id);
  if (category === "unsubscribe") {
    const { data: r } = await sb.from("replies").select("from_email").eq("id", id).single();
    if (r?.from_email) await addSuppression(sb, workspaceId, { level: "email", value: r.from_email, reason: "unsubscribe", mandatory: true, source: "manual_reply" });
  }
  revalidatePath("/replies");
}

export async function setOpportunityStage(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const stage = s(f, "stage")!;
  const contactId = s(f, "contactId");
  const oppId = s(f, "oppId");
  if (oppId) await sb.from("sales_opportunities").update({ stage, stage_source: "manual", stage_changed_at: new Date().toISOString(), notes: s(f, "notes") }).eq("id", oppId);
  else if (contactId) {
    const { data: c } = await sb.from("contacts").select("company_id").eq("id", contactId).single();
    await sb.from("sales_opportunities").insert({ workspace_id: workspaceId, contact_id: contactId, company_id: c?.company_id, stage, stage_source: "manual" });
  }
  if (stage === "closed_won") {
    const { data: c } = contactId ? await sb.from("contacts").select("company_id").eq("id", contactId).single() : { data: null };
    if (c?.company_id) await addSuppression(sb, workspaceId, { level: "company", value: c.company_id, reason: "customer", source: "pipeline" });
  }
  await audit(sb, workspaceId, "pipeline.stage_changed", { actorUserId: userId, actorKind: "user", details: { stage, contactId, oppId } });
  revalidatePath("/replies"); revalidatePath("/leads");
}

// ---------------------------------------------------------------- imports
export async function uploadImport(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const file = f.get("file") as File | null;
  if (!file || !file.size) throw new Error("No file");
  const buf = await file.arrayBuffer();
  const parsed = parseImportFile(file.name, buf); // validates type/size/rows
  const ext = file.name.toLowerCase().endsWith(".csv") ? "csv" : "xlsx";
  const path = `${workspaceId}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, "_")}`;
  const { error } = await sb.storage.from("imports").upload(path, buf, { contentType: file.type || "application/octet-stream" });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  const { data: src } = await sb.from("lead_sources").insert({ workspace_id: workspaceId, kind: ext, name: file.name }).select("id").single();
  const searchId = s(f, "apollo_search_id");
  const { data: search } = searchId ? await sb.from("apollo_searches").select("id, current_version_id, product_id, icp_version_id").eq("id", searchId).eq("workspace_id", workspaceId).maybeSingle() : { data: null };
  const mapping = autoMap(parsed.headers);
  const productId = s(f, "product_id") ?? search?.product_id ?? null;
  // Read-only dry run (duplicates / existing / previously contacted / suppression) shown before the import is confirmed.
  const dryRun = await dryRunImport(sb, workspaceId, parsed.rows, mapping, productId).catch(() => null);
  const { data: job } = await sb.from("import_jobs").insert({
    workspace_id: workspaceId, file_name: file.name, file_type: ext, storage_path: path, lead_source_id: src?.id, headers: parsed.headers,
    column_mapping: mapping, status: "mapping", product_id: productId, created_by: userId,
    stats: { preview_rows: parsed.rows.slice(0, 5), total_rows: parsed.rows.length, dry_run: dryRun },
    lead_source: s(f, "lead_source") ?? (search ? "leadmash" : ext),
    apollo_search_id: search?.id ?? null, search_version_id: s(f, "search_version_id") ?? search?.current_version_id ?? null,
    icp_version_id: search?.icp_version_id ?? null, target_campaign_id: s(f, "target_campaign_id"),
  }).select("id").single();
  if (search) await sb.from("apollo_searches").update({ workflow_status: "csv_imported", last_used_at: new Date().toISOString() }).eq("id", search.id);
  redirect(`/import?job=${job!.id}`);
}

export async function confirmImport(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const id = s(f, "importJobId")!;
  const { data: job } = await sb.from("import_jobs").select("headers").eq("id", id).single();
  const mapping: Record<string, unknown> = {};
  for (const h of job?.headers ?? []) {
    const v = s(f, `map:${h}`);
    mapping[h] = v && (TARGET_FIELDS as readonly string[]).includes(v) ? v : null;
  }
  mapping.__research = s(f, "research") === "on";
  await sb.from("import_jobs").update({ column_mapping: mapping, product_id: s(f, "product_id"), status: "processing" }).eq("id", id);
  await enqueue(sb, workspaceId, "import.process", { importJobId: id }, { priority: 30, dedupeKey: `import:${id}` });
  redirect(`/import?job=${id}`);
}

// ---------------------------------------------------------------- discovery & research
export async function createDiscovery(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const provider = (s(f, "provider") ?? "apollo") as "apollo" | "prospeo";
  const params = {
    productId: s(f, "product_id")!, provider, countries: list(s(f, "countries")), industries: list(s(f, "industries")), keywords: list(s(f, "keywords")),
    employeeMin: num(s(f, "employee_min")), employeeMax: num(s(f, "employee_max")), companyTarget: Math.min(5000, Number(s(f, "company_target") ?? 50)),
    contactsPerCompany: Math.min(5, Number(s(f, "contacts_per_company") ?? 2)), titles: list(s(f, "titles")), seniorities: list(s(f, "seniorities")),
    minScore: Number(s(f, "min_score") ?? 75), excludeContacted: s(f, "exclude_contacted") === "on", websiteResearch: s(f, "website_research") === "on",
    maxCostUsd: num(s(f, "max_cost")),
  };
  const est = estimateDiscoveryCost({ companies: params.companyTarget, contactsPerCompany: params.contactsPerCompany, websiteResearch: params.websiteResearch, provider, verify: false });
  const { data } = await sb.from("research_jobs").insert({ workspace_id: workspaceId, kind: "discovery", product_id: params.productId, params: { ...params, estimate: est }, status: "awaiting_approval", estimated_cost_usd: est.totalUsd, created_by: userId }).select("id").single();
  redirect(`/discovery?job=${data!.id}`);
}

export async function approveResearchJob(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const id = s(f, "id")!;
  const { data: rj } = await sb.from("research_jobs").select("*").eq("id", id).eq("status", "awaiting_approval").single();
  if (!rj) return;
  if (!isConfigured(rj.params.provider)) throw new Error(`${rj.params.provider} is not connected`);
  await sb.from("research_jobs").update({ status: "running", started_at: new Date().toISOString() }).eq("id", id);
  await enqueue(sb, workspaceId, "discovery.run", { researchJobId: id, params: rj.params }, { researchJobId: id, priority: 50 });
  await audit(sb, workspaceId, "discovery.approved", { actorUserId: userId, actorKind: "user", entityId: id, details: { estimate: rj.estimated_cost_usd } });
  revalidatePath("/discovery");
}

export async function startWebsiteResearch(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const productId = s(f, "product_id")!;
  const force = s(f, "force") === "on";
  let ids = list(s(f, "company_ids"));
  if (!ids.length) {
    const q = sb.from("companies").select("id").eq("workspace_id", workspaceId).not("domain", "is", null).limit(Number(s(f, "limit") ?? 50));
    const { data } = force ? await q : await q.in("research_status", ["pending", "incomplete", "queued"]);
    ids = (data ?? []).map((d) => d.id);
  }
  if (!ids.length) return;
  const { data: rj } = await sb.from("research_jobs").insert({ workspace_id: workspaceId, kind: "website_research", product_id: productId, params: { companies: ids.length, force }, status: "running", estimated_cost_usd: ids.length * 0.0008 * 1.3, created_by: userId, started_at: new Date().toISOString() }).select("id").single();
  for (let i = 0; i < ids.length; i += 50) await enqueue(sb, workspaceId, "research.websites", { companyIds: ids.slice(i, i + 50), productId, researchJobId: rj!.id, force }, { researchJobId: rj!.id, priority: 60 });
  await sb.from("companies").update({ research_status: "queued" }).in("id", ids);
  revalidatePath("/research");
}

// ---------------------------------------------------------------- review queue
export async function reviewDecision(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const ids = f.getAll("ids").map(String);
  const decision = s(f, "decision");
  if (!ids.length || !decision) return;
  if (decision === "approve") {
    // mandatory suppressions & invalid emails can never be approved
    const { data: rows } = await sb.from("review_queue").select("id, bucket").in("id", ids);
    const allowed = (rows ?? []).filter((r) => !["excluded", "invalid_email"].includes(r.bucket)).map((r) => r.id);
    await sb.from("review_queue").update({ bucket: "approved", decided_by: userId, decided_at: new Date().toISOString() }).in("id", allowed);
  } else if (decision === "reject") {
    await sb.from("review_queue").update({ bucket: "rejected", decided_by: userId, decided_at: new Date().toISOString() }).in("id", ids);
  } else if (decision === "research") {
    await sb.from("review_queue").update({ bucket: "needs_research" }).in("id", ids);
  } else if (decision === "reresearch") {
    const { data: rows } = await sb.from("review_queue").select("company_id, product_id").in("id", ids);
    const byProduct = new Map<string, string[]>();
    (rows ?? []).forEach((r) => r.company_id && r.product_id && byProduct.set(r.product_id, [...(byProduct.get(r.product_id) ?? []), r.company_id]));
    for (const [productId, companyIds] of byProduct) {
      const uniq = [...new Set(companyIds)];
      for (let i = 0; i < uniq.length; i += 50) await enqueue(sb, workspaceId, "research.websites", { companyIds: uniq.slice(i, i + 50), productId, force: true }, { priority: 50 });
      await sb.from("companies").update({ research_status: "queued" }).in("id", uniq);
    }
    await sb.from("review_queue").update({ bucket: "needs_research" }).in("id", ids);
  } else if (decision === "exclude_company" || decision === "exclude_contact") {
    const { data: rows } = await sb.from("review_queue").select("company_id, contacts(primary_email), companies(domain)").in("id", ids);
    for (const r of rows ?? []) {
      if (decision === "exclude_company") {
        const domain = (r.companies as unknown as { domain: string | null } | null)?.domain;
        if (domain) await addSuppression(sb, workspaceId, { level: "domain", value: domain, reason: "blacklist", source: "review_queue" });
        else if (r.company_id) await addSuppression(sb, workspaceId, { level: "company", value: r.company_id, reason: "blacklist", source: "review_queue" });
      } else {
        const email = (r.contacts as unknown as { primary_email: string | null } | null)?.primary_email;
        if (email) await addSuppression(sb, workspaceId, { level: "email", value: email, reason: "blacklist", source: "review_queue" });
      }
    }
    await sb.from("review_queue").update({ bucket: "excluded", decided_by: userId, decided_at: new Date().toISOString() }).in("id", ids);
  }
  await audit(sb, workspaceId, `review.${decision}`, { actorUserId: userId, actorKind: "user", details: { count: ids.length } });
  revalidatePath("/review");
  // "approve & next": only same-app review URLs are followed (no open redirect).
  const nextUrl = s(f, "next_url");
  if (nextUrl && /^\/review\?[\w=&%.-]*$/.test(nextUrl)) redirect(nextUrl);
}

export async function editVariable(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const companyId = s(f, "company_id")!, productId = s(f, "product_id")!, name = s(f, "variable_name")!;
  const { data: cur } = await sb.from("personalization_records").select("id, version").eq("company_id", companyId).eq("product_id", productId).eq("variable_name", name).eq("is_current", true).is("contact_id", null).maybeSingle();
  if (cur) await sb.from("personalization_records").update({ is_current: false }).eq("id", cur.id);
  await sb.from("personalization_records").insert({ workspace_id: workspaceId, company_id: companyId, product_id: productId, variable_name: name, value: s(f, "value"), rule_id: "manual", confidence: 1, status: "manual", manually_edited: true, version: (cur?.version ?? 0) + 1 });
  if (name === "marka") await sb.from("companies").update({ brand_name: s(f, "value"), brand_name_confidence: 1, field_sources: { brand_name: { source: "manual", verified_at: new Date().toISOString(), confidence: 1 } } }).eq("id", companyId);
  await audit(sb, workspaceId, "personalization.manual_edit", { actorUserId: userId, actorKind: "user", entityId: companyId, details: { name } });
  revalidatePath("/review");
}

export async function setCompanyCategory(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("companies").update({ category: s(f, "category"), category_status: "manual", category_confidence: 1 }).eq("id", s(f, "company_id")!);
  revalidatePath("/review"); revalidatePath("/companies");
}

export async function setSegment(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("contacts").update({ segment: s(f, "segment"), segment_manual: true }).eq("id", s(f, "contact_id")!);
  revalidatePath("/review"); revalidatePath("/leads");
}

// ---------------------------------------------------------------- ICP & lookalike
export async function saveIcpVersion(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const productId = s(f, "product_id")!;
  let { data: profile } = await sb.from("icp_profiles").select("id").eq("product_id", productId).limit(1).maybeSingle();
  if (!profile) profile = (await sb.from("icp_profiles").insert({ workspace_id: workspaceId, product_id: productId, name: s(f, "name") ?? "Default ICP" }).select("id").single()).data;
  const { data: last } = await sb.from("icp_versions").select("version").eq("icp_profile_id", profile!.id).order("version", { ascending: false }).limit(1).maybeSingle();
  await sb.from("icp_versions").insert({
    workspace_id: workspaceId, icp_profile_id: profile!.id, version: (last?.version ?? 0) + 1, status: "draft", origin: "manual",
    company_filters: { industries: list(s(f, "industries")), categories: list(s(f, "categories")), countries: list(s(f, "countries")), employee_min: num(s(f, "employee_min")), employee_max: num(s(f, "employee_max")), technologies: list(s(f, "technologies")), keywords: list(s(f, "keywords")), business_model: s(f, "business_model"), company_type: s(f, "company_type"), export_activity: s(f, "export_activity") },
    person_filters: { job_titles: list(s(f, "job_titles")), departments: list(s(f, "departments")), seniorities: list(s(f, "seniorities")), personas: list(s(f, "personas")) },
    buying_signals: Object.fromEntries(["recent_funding", "headcount_growth", "job_changes", "hiring_activity", "new_market_expansion", "new_ecommerce_infrastructure", "advertising_activity", "export_activity", "distributor_recruitment", "international_exhibitions"].map((k) => [k, s(f, `sig:${k}`) === "on"])),
    rationale: s(f, "rationale"),
  });
  revalidatePath("/icp");
}

export async function activateIcpVersion(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const id = s(f, "id")!;
  const { data: v } = await sb.from("icp_versions").select("icp_profile_id").eq("id", id).single();
  await sb.from("icp_versions").update({ status: "archived" }).eq("icp_profile_id", v!.icp_profile_id).eq("status", "active");
  await sb.from("icp_versions").update({ status: "active", approved_by: userId, approved_at: new Date().toISOString() }).eq("id", id);
  await sb.from("icp_profiles").update({ active_version_id: id }).eq("id", v!.icp_profile_id);
  await audit(sb, workspaceId, "icp.activated", { actorUserId: userId, actorKind: "user", entityId: id });
  revalidatePath("/icp");
}
export async function rejectIcpVersion(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("icp_versions").update({ status: "rejected" }).eq("id", s(f, "id")!);
  revalidatePath("/icp");
}
export async function requestIcpRecommendation(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  await enqueue(sb, workspaceId, "icp.recommend", { productId: s(f, "product_id") }, { priority: 70 });
  revalidatePath("/icp");
}

export async function createLookalike(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const refs = f.getAll("ref").map(String).slice(0, 10);
  if (!refs.length) throw new Error("Select 1–10 reference companies");
  const { data } = await sb.from("lookalike_searches").insert({ workspace_id: workspaceId, product_id: s(f, "product_id"), reference_company_ids: refs, provider: s(f, "provider") ?? "prospeo", sample_size: 50 }).select("id").single();
  await enqueue(sb, workspaceId, "lookalike.run", { searchId: data!.id }, { priority: 50 });
  redirect(`/lookalike?id=${data!.id}`);
}

export async function setLookalikeVerdict(f: FormData) {
  const { sb } = await requireSession();
  const id = s(f, "id")!, domain = s(f, "domain"), verdict = s(f, "verdict") as "fit" | "not_fit";
  const { data } = await sb.from("lookalike_searches").select("results").eq("id", id).single();
  const results = (data?.results ?? []) as Array<{ domain: string; verdict: string | null }>;
  const next = results.map((r) => (r.domain === domain ? { ...r, verdict } : r));
  const rate = sampleApprovalRate(next as Array<{ verdict?: "fit" | "not_fit" | null }>);
  await sb.from("lookalike_searches").update({ results: next, approval_rate: rate.rate, status: rate.canScale ? "validated" : "sample_ready" }).eq("id", id);
  revalidatePath("/lookalike");
}

// ---------------------------------------------------------------- exclusions & compliance
export async function addExclusion(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const reason = s(f, "reason") as SuppressionReason;
  const level = s(f, "level") as "email" | "domain" | "company";
  const days = num(s(f, "expires_days"));
  for (const v of list(s(f, "values"))) {
    await addSuppression(sb, workspaceId, { level, value: v, reason, mandatory: MANDATORY_REASONS.includes(reason), productId: s(f, "product_id"), expiresAt: days ? new Date(Date.now() + days * 86400000).toISOString() : null, source: "manual" });
  }
  await audit(sb, workspaceId, "suppression.added", { actorUserId: userId, actorKind: "user", details: { reason, level } });
  revalidatePath("/exclusions");
}
export async function removeExclusion(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  // mandatory records (unsubscribe, hard bounce, do-not-contact) cannot be removed by users
  await sb.from("suppression_records").delete().eq("id", s(f, "id")!).eq("is_mandatory", false);
  await audit(sb, workspaceId, "suppression.removed", { actorUserId: userId, actorKind: "user", entityId: s(f, "id")! });
  revalidatePath("/exclusions");
}

/** KVKK/GDPR erasure: deletes personal data of a contact, keeps a hashed-free suppression so they are never re-contacted. */
export async function eraseContact(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const id = s(f, "contact_id")!;
  const { data: c } = await sb.from("contacts").select("primary_email").eq("id", id).single();
  if (c?.primary_email) await addSuppression(sb, workspaceId, { level: "email", value: c.primary_email, reason: "do_not_contact", mandatory: true, source: "erasure_request" });
  await sb.from("source_records").delete().eq("contact_id", id);
  await sb.from("contacts").delete().eq("id", id);
  await audit(sb, workspaceId, "privacy.contact_erased", { actorUserId: userId, actorKind: "user", entityId: id });
  revalidatePath("/leads");
}

// ---------------------------------------------------------------- automations, products, budgets
export async function saveAutomation(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  await sb.from("automation_rules").insert({
    workspace_id: workspaceId, product_id: s(f, "product_id"), name: s(f, "name") ?? "Automation", kind: s(f, "kind") ?? "scheduled_discovery", enabled: false,
    config: {
      provider: s(f, "provider") ?? "apollo", countries: list(s(f, "countries")), industries: list(s(f, "industries")), keywords: list(s(f, "keywords")),
      employee_min: num(s(f, "employee_min")), employee_max: num(s(f, "employee_max")), daily_company_target: Number(s(f, "daily_company_target") ?? 50),
      contacts_per_company: Number(s(f, "contacts_per_company") ?? 2), min_score: Number(s(f, "min_score") ?? 75), max_daily_cost_usd: Number(s(f, "max_daily_cost_usd") ?? 5),
      weekdays_only: s(f, "weekdays_only") === "on", push_mode: "manual", pool_min: Number(s(f, "pool_min") ?? 200), replenish_companies: Number(s(f, "replenish_companies") ?? 300),
      titles: list(s(f, "titles")), seniorities: list(s(f, "seniorities")), run_hour_utc: Number(s(f, "run_hour_utc") ?? 6),
    },
  });
  revalidatePath("/automations");
}
export async function toggleAutomation(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("automation_rules").update({ enabled: s(f, "enabled") === "true" }).eq("id", s(f, "id")!);
  revalidatePath("/automations");
}
export async function saveProductScoring(f: FormData) {
  const { sb } = await requireSession();
  const weights = Object.fromEntries(["icp_fit", "buying_signals", "product_relevance", "contact_quality", "research_confidence"].map((k) => [k, Number(s(f, `w:${k}`))]));
  await sb.from("products").update({ scoring_config: { weights, segments: { A: Number(s(f, "seg_a")), B: Number(s(f, "seg_b")) } }, personalization_variables: list(s(f, "variables")) }).eq("id", s(f, "id")!);
  revalidatePath("/products");
}
export async function createProduct(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  const name = s(f, "name")!;
  await sb.from("products").insert({ workspace_id: workspaceId, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), research_profile: s(f, "research_profile") ?? "generic", description: s(f, "description") });
  revalidatePath("/products");
}
export async function saveBudget(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  await sb.from("budgets").upsert({ workspace_id: workspaceId, provider: s(f, "provider") ?? "all", daily_limit_usd: num(s(f, "daily")), monthly_limit_usd: num(s(f, "monthly")) }, { onConflict: "workspace_id,provider" });
  revalidatePath("/automations");
}

// ---------------------------------------------------------------- campaign builder / Instantly push
export async function createPush(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  const contactIds = f.getAll("contact").map(String);
  const mapping = Object.fromEntries(list(s(f, "mapping")).map((pair) => pair.split("=").map((x) => x.trim())).filter((p) => p.length === 2));
  const { data } = await sb.from("campaign_pushes").insert({ workspace_id: workspaceId, campaign_id: s(f, "campaign_id"), mode: s(f, "mode") ?? "existing_campaign", contact_ids: contactIds, variable_mapping: mapping, status: "pending_approval" }).select("id").single();
  await audit(sb, workspaceId, "push.created", { actorUserId: userId, actorKind: "user", entityId: data!.id, details: { count: contactIds.length } });
  redirect(`/builder?push=${data!.id}`);
}

/** Explicit approval: the user must type ONAYLIYORUM. Adds leads only; never starts sending. */
export async function approvePush(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  if (s(f, "confirm")?.trim().toUpperCase() !== "ONAYLIYORUM") throw new Error("Type ONAYLIYORUM to approve");
  const id = s(f, "id")!;
  const stale = await suppressionFreshnessProblem(sb, workspaceId);
  if (stale) throw new Error(stale);
  // adding leads to an ACTIVE campaign can start sending immediately → separate explicit acknowledgement
  const { data: pc } = await sb.from("campaign_pushes").select("campaigns(status)").eq("id", id).single();
  const campStatus = (pc?.campaigns as unknown as { status: string } | null)?.status;
  if (["active", "running_subsequences"].includes(campStatus ?? "") && s(f, "active_ack") !== "on") {
    throw new Error("Hedef kampanya AKTİF: eklenen leadlere mail gönderimi başlayabilir. Onaylamak için 'aktif kampanya' kutusunu işaretleyin.");
  }
  await sb.from("campaign_pushes").update({ status: "approved", approved_by: userId, approved_at: new Date().toISOString(), verify_on_import: s(f, "verify") === "on" }).eq("id", id).eq("status", "pending_approval");
  await enqueue(sb, workspaceId, "push.instantly", { pushId: id }, { dedupeKey: `push:${id}`, priority: 20, maxAttempts: 3 });
  await audit(sb, workspaceId, "push.approved", { actorUserId: userId, actorKind: "user", entityId: id });
  redirect(`/builder?push=${id}`);
}

/** Creates a NEW Instantly campaign without activating it. This app never calls /activate. */
export async function createInstantlyCampaign(f: FormData) {
  const { sb, workspaceId, userId } = await requireSession();
  if (!env.instantlyApiKey) throw new Error("Instantly not connected");
  const subject = s(f, "subject") ?? "", body = (s(f, "body") ?? "").replace(/\n/g, "<br/>");
  const api = new InstantlyClient(env.instantlyApiKey);
  let c = await api.createCampaign({
    name: s(f, "name"),
    campaign_schedule: { schedules: [{ name: "Weekdays", timing: { from: s(f, "from") ?? "09:00", to: s(f, "to") ?? "17:00" }, days: { "1": true, "2": true, "3": true, "4": true, "5": true }, timezone: s(f, "timezone") ?? "Europe/Istanbul" }] },
    sequences: [{ steps: [{ type: "email", delay: 0, variants: [{ subject, body }] }] }],
    stop_on_reply: true,
  });
  // Docs do not state the initial status. Safety net: if it ever comes back active, pause it immediately.
  if (c.status === 1) c = await api.pauseCampaign(c.id);
  const admin = getAdminClient();
  await admin.from("campaigns").upsert({ workspace_id: workspaceId, provider: "instantly", external_id: c.id, name: c.name, status_code: c.status, status: c.status === 0 ? "draft" : String(c.status), product_id: s(f, "product_id"), raw: c, remote_state: "present", last_synced_at: new Date().toISOString() }, { onConflict: "workspace_id,provider,external_id" });
  await audit(sb, workspaceId, "instantly.campaign_created", { actorUserId: userId, actorKind: "user", details: { id: c.id, status: c.status } });
  revalidatePath("/builder");
}

export async function saveAudience(f: FormData) {
  const { sb, workspaceId } = await requireSession();
  await sb.from("audiences").insert({ workspace_id: workspaceId, name: s(f, "name") ?? "Audience", product_id: s(f, "product_id"), contact_ids: f.getAll("contact").map(String) });
  revalidatePath("/builder");
}

// ---------------------------------------------------------------- jobs
export async function retryJob(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("jobs").update({ status: "queued", attempts: 0, run_after: new Date().toISOString(), last_error: null }).eq("id", s(f, "id")!).in("status", ["failed", "dead", "cancelled"]);
  revalidatePath("/jobs");
}
export async function cancelJob(f: FormData) {
  const { sb } = await requireSession();
  await sb.from("jobs").update({ status: "cancelled" }).eq("id", s(f, "id")!).eq("status", "queued");
  revalidatePath("/jobs");
}
export async function markNotificationsRead() {
  const { sb, workspaceId } = await requireSession();
  await sb.from("notifications").update({ read_at: new Date().toISOString() }).eq("workspace_id", workspaceId).is("read_at", null);
  revalidatePath("/");
}
