/**
 * SSRF guard for any URL we ask a crawler to visit. Rejects private/loopback/link-local
 * addresses, non-http(s) schemes, credentials in URL and non-standard ports.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.");
}

export function validateUrlShape(raw: string): URL {
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol)) throw new Error(`Blocked scheme ${u.protocol}`);
  if (u.username || u.password) throw new Error("Credentials in URL are not allowed");
  if (u.port && !["80", "443"].includes(u.port)) throw new Error(`Blocked port ${u.port}`);
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost") || !h.includes(".")) throw new Error(`Blocked host ${h}`);
  if (net.isIP(h) && isPrivateIp(h)) throw new Error(`Blocked private IP ${h}`);
  return u;
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  const u = validateUrlShape(raw);
  if (!net.isIP(u.hostname)) {
    const addrs = await lookup(u.hostname, { all: true }).catch(() => []);
    if (!addrs.length) throw new Error(`DNS lookup failed for ${u.hostname}`);
    for (const a of addrs) if (isPrivateIp(a.address)) throw new Error(`Host ${u.hostname} resolves to private address`);
  }
  return u;
}
