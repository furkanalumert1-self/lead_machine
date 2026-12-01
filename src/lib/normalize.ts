/** Normalization helpers used for dedupe across all sources. Pure functions — unit tested. */

const MULTI_PART_TLDS = new Set([
  "com.tr", "net.tr", "org.tr", "gen.tr", "biz.tr", "web.tr", "av.tr", "k12.tr", "edu.tr", "gov.tr",
  "co.uk", "org.uk", "ac.uk", "com.au", "net.au", "co.nz", "co.jp", "com.br", "com.mx", "co.za", "com.cn", "com.de",
]);

/** "https://WWW.Example.com.tr/path?x" -> "example.com.tr". Returns null for invalid input. */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = String(input).trim().toLowerCase();
  if (!s) return null;
  if (s.includes("@")) s = s.split("@").pop()!;
  s = s.replace(/^[a-z]+:\/\//, "");
  s = s.split(/[/?#]/)[0];
  s = s.split(":")[0];
  s = s.replace(/^www\d?\./, "");
  s = s.replace(/\.+$/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) {
    // allow IDN punycode
    if (!/^[a-z0-9.-]+\.xn--[a-z0-9]+$/.test(s)) return null;
  }
  return s;
}

/** Root domain (strip subdomains like shop./store.) respecting multi-part TLDs. */
export function rootDomain(domain: string | null): string | null {
  if (!domain) return null;
  const parts = domain.split(".");
  if (parts.length <= 2) return domain;
  const last2 = parts.slice(-2).join(".");
  if (MULTI_PART_TLDS.has(last2)) return parts.slice(-3).join(".");
  return last2;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = String(input).trim().toLowerCase().replace(/^mailto:/, "");
  return EMAIL_RE.test(s) ? s : null;
}

export function normalizeLinkedIn(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = String(input).trim().toLowerCase();
  if (!s.includes("linkedin.com")) return null;
  s = s.replace(/^[a-z]+:\/\//, "").replace(/^([a-z]{2,3}\.)?(www\.)?/, "");
  s = s.split(/[?#]/)[0].replace(/\/+$/, "");
  return "https://www." + s;
}

const FREE_MAIL = new Set([
  "gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "yandex.com", "icloud.com", "live.com",
  "msn.com", "aol.com", "proton.me", "protonmail.com", "mail.ru", "hotmail.com.tr", "windowslive.com", "gmx.com",
]);
export function isFreeMailDomain(d: string | null): boolean {
  return !!d && FREE_MAIL.has(d);
}

/** Splits "Ayşe Yılmaz" -> first/last. Never invents salutation. */
export function splitName(full: string | null | undefined): { first: string | null; last: string | null } {
  if (!full) return { first: null, last: null };
  const p = full.trim().split(/\s+/);
  if (p.length === 1) return { first: p[0], last: null };
  return { first: p.slice(0, -1).join(" "), last: p[p.length - 1] };
}

/** Removes legal suffixes to get a candidate brand: "Kocabey Mağazacılık San. ve Tic. Ltd. Şti." -> "Kocabey Mağazacılık" */
export function stripLegalSuffix(name: string | null | undefined): string | null {
  if (!name) return null;
  const s = name
    .replace(/\b(sanayi|san\.?|ve|tic\.?|ticaret|ltd\.?|şti\.?|sti\.?|limited|şirketi|a\.?ş\.?|anonim|inc\.?|llc|gmbh|co\.?|corp\.?|ltd|pazarlama|ithalat|ihracat|dış|iç)\b\.?/giu, " ")
    .replace(/[.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s || null;
}

export function employeeRange(n: number | null | undefined): string | null {
  if (n == null || isNaN(n)) return null;
  if (n <= 10) return "1-10";
  if (n <= 50) return "11-50";
  if (n <= 200) return "51-200";
  if (n <= 500) return "201-500";
  if (n <= 1000) return "501-1000";
  if (n <= 5000) return "1001-5000";
  return "5000+";
}
