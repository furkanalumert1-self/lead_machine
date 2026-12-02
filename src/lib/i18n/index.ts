import { cookies } from "next/headers";
import { cache } from "react";
import { dict, type Locale, type DictKey } from "./dict";

export const getLocale = cache(async (): Promise<Locale> => ((await cookies()).get("lang")?.value === "en" ? "en" : "tr"));

export async function getT() {
  const l = await getLocale();
  return { t: (k: DictKey) => dict[l][k] ?? dict.tr[k] ?? k, locale: l };
}

/** Selected product filter from the topbar selector (cookie). null = all products. */
export const getProductFilter = cache(async (): Promise<string | null> => {
  const v = (await cookies()).get("product")?.value;
  return v && /^[0-9a-f-]{36}$/.test(v) ? v : null;
});

export type Theme = "light" | "dark" | "system";
export const getTheme = cache(async (): Promise<Theme> => {
  const v = (await cookies()).get("theme")?.value;
  return v === "light" || v === "dark" ? v : "system";
});
