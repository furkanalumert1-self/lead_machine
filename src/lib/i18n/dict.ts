export type Locale = "tr" | "en";
const tr = {
  overview: "Genel Bakış", campaigns: "Kampanya Arşivi", leads: "Lead Veritabanı", companies: "Firma Veritabanı",
  discovery: "Lead Keşfi", import: "Lead İçe Aktar", research: "Web Sitesi Araştırması", intelligence: "Lead İstihbaratı",
  review: "İnceleme Kuyruğu", icp: "ICP Profilleri", builder: "Kampanya Oluşturucu", replies: "Yanıt İstihbaratı",
  analytics: "Analitik", automations: "Otomasyonlar", exclusions: "Hariç Tutma Listeleri", integrations: "Entegrasyon Ayarları",
  jobs: "İş Geçmişi & Loglar", products: "Ürünler", lookalike: "Benzer Firma Keşfi", pipeline: "Satış Pipeline'ı",
  not_connected: "Bağlı değil", connected: "Bağlı", error: "Hata", unavailable: "mevcut değil", save: "Kaydet",
  sync_now: "Şimdi senkronize et", search: "Ara", filter: "Filtrele", logout: "Çıkış", language: "Dil",
  no_data: "Henüz veri yok", approve: "Onayla", reject: "Reddet", last_sync: "Son senkronizasyon", status: "Durum",
};
const en: typeof tr = {
  overview: "Overview", campaigns: "Campaign Archive", leads: "Lead Database", companies: "Company Database",
  discovery: "Lead Discovery", import: "Import Leads", research: "Website Research", intelligence: "Lead Intelligence",
  review: "Review Queue", icp: "ICP Profiles", builder: "Campaign Builder", replies: "Reply Intelligence",
  analytics: "Analytics", automations: "Automations", exclusions: "Exclusion Lists", integrations: "Integration Settings",
  jobs: "Job History & Logs", products: "Products", lookalike: "Lookalike Discovery", pipeline: "Sales Pipeline",
  not_connected: "Not connected", connected: "Connected", error: "Error", unavailable: "unavailable", save: "Save",
  sync_now: "Sync now", search: "Search", filter: "Filter", logout: "Log out", language: "Language",
  no_data: "No data yet", approve: "Approve", reject: "Reject", last_sync: "Last sync", status: "Status",
};
export const dict = { tr, en };
