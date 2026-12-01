/** Small fetch wrapper with timeout, retry (429/5xx) and exponential backoff. */
export class HttpError extends Error {
  constructor(public status: number, public body: string, public url: string) {
    super(`HTTP ${status} for ${url}: ${body.slice(0, 300)}`);
  }
}

export type RetryOpts = { retries?: number; timeoutMs?: number; baseDelayMs?: number; onRetry?: (status: number) => void };

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson<T = unknown>(url: string, init: RequestInit = {}, opts: RetryOpts = {}): Promise<T> {
  const retries = opts.retries ?? 4;
  const base = opts.baseDelayMs ?? 1000;
  let attempt = 0;
  for (;;) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      const text = await res.text();
      if (res.ok) return (text ? JSON.parse(text) : null) as T;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= retries) throw new HttpError(res.status, text, url);
      const ra = Number(res.headers.get("retry-after"));
      opts.onRetry?.(res.status);
      // Retry-After wins; otherwise exponential backoff with full jitter
      await sleep(ra > 0 ? ra * 1000 : base * 2 ** attempt * (0.5 + Math.random()));
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (attempt >= retries) throw e;
      await sleep(base * 2 ** attempt * (0.5 + Math.random()));
    } finally {
      clearTimeout(t);
    }
    attempt++;
  }
}

/** Simple per-key spacing limiter (process-local). */
const lastCall = new Map<string, number>();
export async function throttle(key: string, minIntervalMs: number) {
  const now = Date.now();
  const prev = lastCall.get(key) ?? 0;
  const wait = prev + minIntervalMs - now;
  lastCall.set(key, Math.max(now, prev + minIntervalMs));
  if (wait > 0) await sleep(wait);
}
