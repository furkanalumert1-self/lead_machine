export type Locale = "tr" | "en";
const tr = {
  overview: "Dashboard", campaigns: "Kampanya Arşivi", leads: "Lead Veritabanı", companies: "Firma Veritabanı",
  discovery: "Lead Keşfi", import: "Lead İçe Aktar", research: "Web Sitesi Araştırması", intelligence: "Lead İstihbaratı",
  review: "İnceleme Kuyruğu", icp: "ICP Profilleri", builder: "Kampanya Oluşturucu", replies: "Yanıt İstihbaratı",
  analytics: "Kampanya Analitiği", automations: "Otomasyonlar", exclusions: "Hariç Tutma Listeleri", integrations: "Entegrasyon Ayarları",
  jobs: "İş Geçmişi & Loglar", products: "Ürünler", lookalike: "Benzer Firma Keşfi", pipeline: "Satış Pipeline'ı",
  not_connected: "Bağlı değil", connected: "Bağlı", error: "Hata", unavailable: "mevcut değil", save: "Kaydet",
  sync_now: "Şimdi senkronize et", search: "Ara", filter: "Filtrele", logout: "Çıkış", language: "Dil",
  audiences: "Hedef Kitle Önerileri", apollo: "Apollo URL Builder", searches: "Kayıtlı Aramalar", leadmash: "LeadMash Importları",
  discovery_history: "Keşif Geçmişi", research_jobs: "Araştırma İşleri", personalization: "Kişiselleştirme", scoring: "Lead Skorlama",
  ready_leads: "Hazır Leadler", transfer: "Instantly Aktarımı", usage: "API Kullanımı & Maliyet", sync_history: "Senkronizasyon Geçmişi",
  settings: "Ürünler & Ayarlar", g_overview: "Genel", g_campaign: "Kampanya İstihbaratı", g_lead: "Lead İstihbaratı", g_discovery: "Lead Keşfi",
  g_research: "Araştırma & Kişiselleştirme", g_ops: "Kampanya Operasyonları", g_system: "Sistem",
  no_data: "Henüz veri yok", approve: "Onayla", reject: "Reddet", last_sync: "Son senkronizasyon", status: "Durum",
};
const en: typeof tr = {
  overview: "Overview", campaigns: "Campaign Archive", leads: "Lead Database", companies: "Company Database",
  discovery: "Lead Discovery", import: "Import Leads", research: "Website Research", intelligence: "Lead Intelligence",
  review: "Review Queue", icp: "ICP Profiles", builder: "Campaign Builder", replies: "Reply Intelligence",
  analytics: "Campaign Analytics", automations: "Automations", exclusions: "Exclusion Lists", integrations: "Integration Settings",
  jobs: "Job History & Logs", products: "Products", lookalike: "Lookalike Discovery", pipeline: "Sales Pipeline",
  not_connected: "Not connected", connected: "Connected", error: "Error", unavailable: "unavailable", save: "Save",
  sync_now: "Sync now", search: "Search", filter: "Filter", logout: "Log out", language: "Language",
  audiences: "Audience Recommendations", apollo: "Apollo URL Builder", searches: "Saved Searches", leadmash: "LeadMash Imports",
  discovery_history: "Discovery History", research_jobs: "Research Jobs", personalization: "Personalization", scoring: "Lead Scoring",
  ready_leads: "Ready Leads", transfer: "Instantly Transfer", usage: "API Usage", sync_history: "Sync History",
  settings: "Settings", g_overview: "Overview", g_campaign: "Campaign Intelligence", g_lead: "Lead Intelligence", g_discovery: "Lead Discovery",
  g_research: "Research & Personalization", g_ops: "Campaign Operations", g_system: "System",
  no_data: "No data yet", approve: "Approve", reject: "Reject", last_sync: "Last sync", status: "Status",
};
export const dict = { tr, en };
