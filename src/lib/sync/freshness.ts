import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPPRESSION_MAX_AGE_MINUTES } from "./polling";

/** Returns null when bounce/unsubscribe data is fresh enough to push leads, otherwise a reason. */
export async function suppressionFreshnessProblem(sb: SupabaseClient, ws: string, maxAgeMinutes = SUPPRESSION_MAX_AGE_MINUTES): Promise<string | null> {
  const { data } = await sb.from("sync_checkpoints").select("last_successful_sync").eq("workspace_id", ws).eq("provider", "instantly").eq("scope", "bounces_unsubscribes").maybeSingle();
  const last = data?.last_successful_sync as string | null | undefined;
  if (!last) return "Bounce/unsubscribe verisi henüz Instantly'den hiç çekilmedi. Entegrasyon Ayarları → 'Sync Now' ile senkronize edin.";
  const ageMin = (Date.now() - new Date(last).getTime()) / 60_000;
  if (ageMin > maxAgeMinutes) return `Suppression verisi ${Math.round(ageMin)} dakika önce güncellendi (limit ${maxAgeMinutes} dk). Aktarım güvenlik için durduruldu — önce senkronize edin.`;
  return null;
}
