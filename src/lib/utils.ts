import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
export function fmtDate(d: string | null | undefined, locale = "tr") {
  if (!d) return "—";
  return new Date(d).toLocaleString(locale === "tr" ? "tr-TR" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
}
export function pct(v: number | null | undefined) { return v == null ? "unavailable" : `${v.toFixed(1)}%`; }
export function ratio(a: number | null | undefined, b: number | null | undefined) {
  if (a == null || b == null || !b) return null;
  return (a / b) * 100;
}
export function usd(v: number | null | undefined) { return v == null ? "—" : `$${Number(v).toFixed(v < 1 ? 4 : 2)}`; }
