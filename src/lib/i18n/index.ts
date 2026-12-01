import { cookies } from "next/headers";
import { dict, type Locale } from "./dict";
export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get("lang")?.value;
  return c === "en" ? "en" : "tr";
}
export async function getT() {
  const l = await getLocale();
  return { t: (k: keyof (typeof dict)["tr"]) => dict[l][k] ?? dict.tr[k] ?? k, locale: l };
}
