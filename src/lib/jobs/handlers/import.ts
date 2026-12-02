import { parseImportFile } from "../../import/parse";
import { normalizeRow, dedupeKey, emptyStats, type ImportStats } from "../../import/process";
import type { TargetField } from "../../import/mapping";
import { upsertCompanies, upsertContacts } from "../../entities";
import { evaluateSuppression, loadSuppressionsFor } from "../../suppression";
import { enqueue } from "../queue";
import type { JobHandler } from "../types";
import { NonRetryable } from "../errors";

const CHUNK = 250;

/**
 * import.process — resumable (offset kept in job payload). Steps per the spec:
 * parse → mapping → normalize → in-file dedupe → compare with campaigns → exclusion check →
 * create companies/contacts → detect gaps → queue research.
 */
export const processImport: JobHandler = async (ctx) => {
  const p = ctx.job.payload as { importJobId: string; offset?: number; seen?: string[]; companyIds?: string[]; stats?: ImportStats };
  const { data: job } = await ctx.sb.from("import_jobs").select("*").eq("id", p.importJobId).eq("workspace_id", ctx.ws).single();
  if (!job) throw new NonRetryable("import job not found");
  if (!job.storage_path) throw new NonRetryable("file missing");
  const { data: file, error } = await ctx.sb.storage.from("imports").download(job.storage_path);
  if (error || !file) throw new Error(`download failed: ${error?.message}`);
  const parsed = parseImportFile(job.file_name, Buffer.from(await file.arrayBuffer()));
  const mapping = job.column_mapping as Record<string, TargetField | null>;
  const stats = p.stats ?? emptyStats();
  stats.total_rows = parsed.rows.length;
  const seen = new Set(p.seen ?? []);
  const companyIdsAll = new Set(p.companyIds ?? []);
  let offset = p.offset ?? 0;
  await ctx.sb.from("import_jobs").update({ status: "processing" }).eq("id", job.id);

  while (offset < parsed.rows.length) {
    const slice = parsed.rows.slice(offset, offset + CHUNK);
    const norm = slice.map((r) => normalizeRow(r, mapping));
    const emails = norm.map((n) => n.email).filter(Boolean) as string[];
    const supp = await loadSuppressionsFor(ctx.sb, ctx.ws, [...emails, ...(norm.map((n) => n.domain).filter(Boolean) as string[])]);
    const { data: contacted } = emails.length
      ? await ctx.sb.from("campaign_leads").select("email").eq("workspace_id", ctx.ws).in("email", emails)
      : { data: [] as Array<{ email: string }> };
    const contactedSet = new Set((contacted ?? []).map((c) => c.email));
    const { data: existing } = emails.length ? await ctx.sb.from("contacts").select("primary_email").eq("workspace_id", ctx.ws).in("primary_email", emails) : { data: [] as Array<{ primary_email: string }> };
    const existingSet = new Set((existing ?? []).map((e) => e.primary_email));

    const rowsOut: Array<Record<string, unknown>> = [];
    const toCreate: typeof norm = [];
    norm.forEach((n, i) => {
      const rowNumber = offset + i + 1;
      let outcome: string;
      if (n.issues.includes("missing_website")) stats.missing_websites++;
      if (n.issues.includes("missing_email")) stats.missing_emails++;
      const key = dedupeKey(n);
      const hits = evaluateSuppression({ email: n.email, domain: n.domain, companyId: null }, supp, job.product_id);
      if (!n.contact && !n.company) { outcome = "invalid"; stats.invalid_rows++; }
      else if (key && seen.has(key)) { outcome = "duplicate_in_file"; stats.duplicate_records++; }
      else if (hits.length) { outcome = "excluded"; stats.excluded++; }
      else if (n.email && contactedSet.has(n.email)) { outcome = "previously_contacted"; stats.previously_contacted++; toCreate.push(n); }
      else { outcome = n.email && existingSet.has(n.email) ? "merged" : "created"; if (outcome === "merged") stats.merged_existing++; toCreate.push(n); }
      if (key) seen.add(key);
      rowsOut.push({ workspace_id: ctx.ws, import_job_id: job.id, row_number: rowNumber, raw: slice[i], normalized: { email: n.email, domain: n.domain, linkedin: n.linkedin }, outcome, issues: n.issues });
    });

    const companyMap = await upsertCompanies(ctx.sb, ctx.ws, toCreate.filter((n) => n.company).map((n) => n.company as Record<string, unknown> & { domain: string | null }), { source: `import:${job.file_type}`, confidence: 0.6 });
    const contactMap = await upsertContacts(ctx.sb, ctx.ws, toCreate.filter((n) => n.contact && (n.email || n.linkedin)).map((n) => ({
      ...n.contact!, company_id: n.domain ? companyMap.get(n.domain) ?? null : null, lead_source: job.lead_source ?? job.file_type, assigned_product_id: job.product_id,
    })), { source: `import:${job.file_type}`, confidence: 0.6 });
    companyMap.forEach((id) => companyIdsAll.add(id));
    // keep the SOURCE's email status (e.g. Apollo via LeadMash); it is not an independent verification
    for (const n of toCreate) {
      if (!n.email || !n.emailStatus) continue;
      const cid = contactMap.get(n.email);
      if (!cid) continue;
      await ctx.sb.from("contact_emails").upsert({ workspace_id: ctx.ws, contact_id: cid, email: n.email, is_primary: true, verification_status: n.emailStatus, verification_provider: `source:${job.lead_source ?? job.file_type}`, verified_at: null, source: job.lead_source ?? job.file_type }, { onConflict: "workspace_id,email" });
    }
    // first-touch attribution for the search funnel (never overwrite an earlier source)
    const newContactIds = [...contactMap.values()];
    if (newContactIds.length) {
      await ctx.sb.from("contacts").update({ source_import_job_id: job.id, ...(job.apollo_search_id ? { source_search_id: job.apollo_search_id } : {}) })
        .in("id", newContactIds).is("source_import_job_id", null);
    }

    for (const r of rowsOut) {
      const nrm = r.normalized as { email: string | null; domain: string | null; linkedin: string | null };
      r.contact_id = (nrm.email && contactMap.get(nrm.email)) || (nrm.linkedin && contactMap.get(nrm.linkedin)) || null;
      r.company_id = nrm.domain ? companyMap.get(nrm.domain) ?? null : null;
    }
    const { error: e1 } = await ctx.sb.from("import_rows").upsert(rowsOut, { onConflict: "import_job_id,row_number" });
    if (e1) throw e1;
    const srcRows = rowsOut.filter((r) => r.contact_id || r.company_id).map((r) => ({
      workspace_id: ctx.ws, lead_source_id: job.lead_source_id, provider: job.file_type, provider_record_id: `${job.id}:${r.row_number}`,
      entity_type: "lead", contact_id: r.contact_id, company_id: r.company_id, raw: r.raw,
    }));
    if (srcRows.length) await ctx.sb.from("source_records").insert(srcRows);

    offset += slice.length;
    // real progress for the UI: rows actually processed so far (written every batch, cheap single-row update)
    await ctx.sb.from("import_jobs").update({ stats: { ...stats, processed_rows: offset } }).eq("id", job.id);
    if (Date.now() > ctx.deadline && offset < parsed.rows.length) {
      return { continue: true, delayMs: 0, payload: { ...p, offset, seen: [...seen], companyIds: [...companyIdsAll], stats } };
    }
  }

  stats.unique_contacts = new Set([...seen].filter((k) => !k.startsWith("n:") || true)).size;
  const { count: contactsCount } = await ctx.sb.from("import_rows").select("contact_id", { count: "exact", head: true }).eq("import_job_id", job.id).not("contact_id", "is", null);
  stats.unique_contacts = contactsCount ?? stats.unique_contacts;
  stats.unique_companies = companyIdsAll.size;
  const ids = [...companyIdsAll];
  const { data: cos } = ids.length ? await ctx.sb.from("companies").select("id, research_status").in("id", ids) : { data: [] as Array<{ id: string; research_status: string }> };
  stats.research_pending = (cos ?? []).filter((c) => c.research_status !== "completed").length;
  stats.ready_for_enrichment = (cos ?? []).filter((c) => c.research_status === "completed").length;
  await ctx.sb.from("import_jobs").update({ status: "completed", stats }).eq("id", job.id);
  if (job.apollo_search_id) await ctx.sb.from("apollo_searches").update({ workflow_status: "deduplication_completed" }).eq("id", job.apollo_search_id);

  // queue website research for companies (batched by 50, cache-aware)
  const pending = (cos ?? []).filter((c) => c.research_status !== "completed").map((c) => c.id);
  if (job.product_id && pending.length && (job.column_mapping as Record<string, unknown>).__research !== false) {
    const { data: rj } = await ctx.sb.from("research_jobs").insert({ workspace_id: ctx.ws, kind: "website_research", product_id: job.product_id, params: { importJobId: job.id, companies: pending.length }, status: "running", started_at: new Date().toISOString() }).select("id").single();
    for (let i = 0; i < pending.length; i += 50) {
      await enqueue(ctx.sb, ctx.ws, "research.websites", { companyIds: pending.slice(i, i + 50), productId: job.product_id, researchJobId: rj?.id, targetCampaignId: job.target_campaign_id }, { researchJobId: rj?.id, priority: 100 });
    }
    if (job.apollo_search_id) await ctx.sb.from("apollo_searches").update({ workflow_status: "research_queued" }).eq("id", job.apollo_search_id);
    await ctx.sb.from("companies").update({ research_status: "queued" }).in("id", pending);
  }
  return { done: true, result: stats as unknown as Record<string, unknown> };
};
