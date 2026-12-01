/**
 * Workflow status of an Apollo search, derived from real data (never stored guesses).
 * Manual steps (LeadMash export, CSV upload, approval, transfer) are flagged so the user sees what to do next.
 */
export const WORKFLOW_STATES = [
  "audience_suggested", "apollo_url_generated", "awaiting_leadmash_export", "csv_imported", "deduplication_completed",
  "research_queued", "research_in_progress", "research_completed", "personalization_completed", "validation_completed",
  "ready_for_review", "campaign_ready", "transferred_to_instantly", "campaign_active", "campaign_completed",
] as const;
export type WorkflowState = (typeof WORKFLOW_STATES)[number];

export type WorkflowInput = {
  hasSearch: boolean;
  imports: { total: number; completed: number };
  companies: { total: number; queued: number; inProgress: number; researched: number };
  personalized: number;          // companies with current personalization records
  reviewed: { total: number; ready: number; approved: number };
  transferred: number;           // campaign_leads added by the app from this search's contacts
  campaignStatuses: string[];    // statuses of campaigns fed by this search
};

export function computeWorkflow(i: WorkflowInput): { state: WorkflowState; manual: boolean; next: string } {
  if (!i.hasSearch) return { state: "audience_suggested", manual: true, next: "Öneriyi kabul edip Apollo URL'ini kaydedin." };
  if (i.campaignStatuses.length && i.campaignStatuses.every((s) => s === "completed")) return { state: "campaign_completed", manual: false, next: "Sonuçlar polling ile izleniyor; yeni hedef kitle önerisi oluşturun." };
  if (i.campaignStatuses.some((s) => ["active", "running_subsequences"].includes(s)) && i.transferred) return { state: "campaign_active", manual: false, next: "Yanıtlar 5 dakikada bir senkronize ediliyor." };
  if (i.transferred) return { state: "transferred_to_instantly", manual: true, next: "Kampanyayı Instantly'de siz başlatın (uygulama başlatmaz)." };
  if (i.reviewed.approved) return { state: "campaign_ready", manual: true, next: "Campaign Builder'dan Instantly'ye aktarın." };
  if (i.reviewed.ready) return { state: "ready_for_review", manual: true, next: "Review Queue'da leadleri onaylayın." };
  if (i.reviewed.total) return { state: "validation_completed", manual: true, next: "Review Queue'daki uyarıları inceleyin." };
  if (i.personalized && i.personalized >= i.companies.researched) return { state: "personalization_completed", manual: false, next: "Kalite kontrolleri çalışıyor." };
  if (i.companies.total && i.companies.researched >= i.companies.total) return { state: "research_completed", manual: false, next: "Kişiselleştirme ve skorlama sürüyor." };
  if (i.companies.inProgress || (i.companies.researched && i.companies.researched < i.companies.total)) return { state: "research_in_progress", manual: false, next: "Apify araştırması devam ediyor." };
  if (i.companies.queued) return { state: "research_queued", manual: false, next: "Araştırma kuyrukta (worker/pg_cron çalışıyor olmalı)." };
  if (i.imports.completed) return { state: "deduplication_completed", manual: false, next: "Araştırma başlatılıyor." };
  if (i.imports.total) return { state: "csv_imported", manual: false, next: "Import işleniyor." };
  return { state: "awaiting_leadmash_export", manual: true, next: "URL'i LeadMash'e yapıştırıp listeyi indirin, ardından CSV'yi bu aramaya bağlı yükleyin." };
}

export const WORKFLOW_LABELS: Record<WorkflowState, string> = {
  audience_suggested: "Audience suggested", apollo_url_generated: "Apollo URL generated", awaiting_leadmash_export: "Awaiting LeadMash export",
  csv_imported: "CSV imported", deduplication_completed: "Deduplication completed", research_queued: "Research queued",
  research_in_progress: "Research in progress", research_completed: "Research completed", personalization_completed: "Personalization completed",
  validation_completed: "Validation completed", ready_for_review: "Ready for review", campaign_ready: "Campaign ready",
  transferred_to_instantly: "Transferred to Instantly", campaign_active: "Campaign active", campaign_completed: "Campaign completed",
};
