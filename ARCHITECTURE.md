# Architecture

> **Update (Apollo URL Builder + LeadMash + Instantly polling).** Lead discovery no longer depends on the Apollo API and
> Instantly no longer depends on webhooks. Active providers: `PollingSyncProvider` (Instantly API V2) and the
> deterministic Apollo URL generator. Apollo/Prospeo API adapters and the webhook route remain in the code as
> **optional** modules that are disabled when their keys are absent.

> **Update (performance + premium UI, 2026-12-02).** Session is verified once in `src/middleware.ts`, which forwards trusted
> `x-cli-*` headers (client-supplied copies are stripped); workspace defaults are bootstrapped once a day via the
> `ensure_workspace_defaults()` RPC. RLS uses the set-based `workspace_id in (select user_workspace_ids())` form.
> The dashboard reads `dashboard_summary()` / `dashboard_series()` RPCs. Functions run in Vercel `fra1`.
> UI: persistent client `AppShell`, `loading.tsx`/`error.tsx`, `Link`/`next/form` navigation, URL-driven list state with
> debounced search and a lazily loaded detail drawer (`/api/leads/[id]`). See PERFORMANCE_OPTIMIZATION.md and UI_UX_DESIGN_SYSTEM.md.

## End-to-end flow (current)

```
Instantly API V2 ──poll (5/15/30 min, 24 h)──► campaigns, sequences, leads(+custom vars), replies, bounces, analytics
        │                                                           │
        │                                     outcome analysis (rate + denominator, small-sample aware)
        │                                                           ▼
        │        Audience Recommendations (weekly / pool monitor / campaign / reference companies)
        │                                                           ▼
        │        Apollo URL Builder (AI → structured filters → Zod → deterministic URL; TR/global rules; versions)
        │                                                           ▼
        │        [manual] open in Apollo → enter result count → paste URL into LeadMash → download CSV/XLSX
        │                                                           ▼
        │        LeadMash import (linked to search/version) → normalize → dedupe → Instantly-history check → suppression
        │                                                           ▼
        │        Apify research → signals → brand/category → score A/B/C → personalization → QC → Review Queue
        │                                                           ▼
        └──────◄ approved push (fresh-suppression gate, active-campaign acknowledgement, idempotent /leads/add; never activates)
```

| Module | Path |
|---|---|
| Sync providers, polling resources, overlap window, staleness | `src/lib/sync/polling.ts`, `src/lib/sync/freshness.ts` |
| Instantly polling handlers (capabilities, campaigns, leads, replies, bounces, analytics, reconcile) | `src/lib/jobs/handlers/instantly.ts` |
| Apollo filter schema, URL generator/parser/validator | `src/lib/apollo/schema.ts`, `src/lib/apollo/url.ts` |
| Market rules (Türkiye 6 rules, global), product presets, expand/narrow, suitability | `src/lib/apollo/presets.ts` |
| AI-guided / campaign-based / reference-company suggestions | `src/lib/apollo/suggest.ts` |
| Saved searches, versions, recommendations, funnel, workflow status | `src/lib/apollo/recommendations.ts`, `funnel.ts`, `workflow.ts` |
| Weekly audiences, pool monitor, daily ICP | `src/lib/jobs/handlers/audience.ts` |
| Bilingual case folding (fixes Turkish-locale "I"→"ı" bug) | `src/lib/text.ts` |

Background execution: Supabase **pg_cron** calls `/api/cron/tick` every minute (free; works on Vercel Hobby), the
tick enqueues due schedules and drains the queue for ~50 s; heavy workloads can add the standalone worker.

---

## Overview

```
 Browser (Next.js pages, server components, server actions — RLS-bound Supabase client)
        │
        ▼
 Next.js on Vercel ──── /api/webhooks/instantly  (store event → enqueue, fast ACK)
        │               /api/cron/tick           (scheduler + ~50 s of job draining)
        │               /api/export/csv
        ▼
 Supabase Postgres ◄──── jobs table (durable queue, SKIP LOCKED claim, retries, dead-letter)
        ▲                  scheduled_jobs, automation_rules, sync_checkpoints
        │
 Worker (npm run worker — Railway/Render/Fly/Docker; service-role key)
        ├── Instantly API V2  (campaigns, leads, analytics, emails, webhooks, add leads)
        ├── Apify             (cheerio-scraper raw HTML; website-content-crawler w/ Playwright fallback)
        ├── Apollo / Prospeo  (company search → people search → enrichment)
        └── LLM               (only for ambiguous replies/categories; untrusted-content guard)
```

Long-running work never happens inside an HTTP request. UI actions only **enqueue** jobs.
Every handler is time-boxed (`deadline`), checkpoints its progress (cursor in `sync_checkpoints` or in the
job payload) and returns `{ continue: true }` to be picked up again — so the same code runs safely inside a
60 s Vercel function or inside a long-lived worker. Interrupted initial syncs resume from the last cursor.

## Modules (`src/lib`)

| Module | Responsibility |
|---|---|
| `integrations/instantly/*` | API V2 client (cursor pagination, throttling, 429 backoff), mappers, status enums |
| `integrations/apify.ts` | Actor runs (start/poll/collect), raw-HTML page function, real run cost (`usageTotalUsd`) |
| `integrations/providers.ts` | Apollo + Prospeo adapters behind one `DiscoveryProvider` interface; persona classifier |
| `signals/*` | Deterministic extraction: technology fingerprints, e-commerce signals, export signals, brand detection, content-based category |
| `personalization/engine.ts` | Rule templates for `gozlem_1/2`, `marka`, `altyapi`, OmniExport observations, template rendering |
| `scoring/index.ts` | Explainable 100-point score, product-configurable weights and A/B/C thresholds |
| `qc/index.ts` | Lead quality checks → Review Queue bucket; company contact limit; QC sample |
| `suppression.ts` | Email/domain/company suppression, mandatory reasons, expiry, product scope |
| `pipeline.ts` | Shared post-research pipeline: persist signals → personalize → score → QC → review queue |
| `import/*` | CSV/XLSX parsing, header auto-mapping, row normalization, in-file dedupe |
| `jobs/*` | Queue, runner, handlers (sync, research, import, discovery, lookalike, push, ICP, automation) |
| `analytics.ts`, `outcomes.ts` | Breakdown tables with sample-size warnings, weighted ICP proposal |
| `research/ssrf.ts` | URL validation + DNS private-range blocking before any crawl |
| `llm/index.ts` | Provider abstraction, cost logging, fact-preservation check |

## Key design decisions

- **Deterministic first.** Signals come from regex, HTML parsing and script fingerprints. Each signal stores
  status (`detected | not_observed | unknown | requires_review`), evidence snippet, URL, method and confidence.
  `not_observed` is only used when the page loaded with enough content; thin/JS-only pages produce `unknown`
  and trigger a browser-based second pass.
- **No fabricated claims.** Observation rules only fire on evidence. Insufficient research ⇒ `needs_research`
  (no negative claim). Free-shipping amounts and platforms are never guessed. Meta Pixel ⇒ "integration seen",
  never "you advertise".
- **Category from content, not names.** Weighted keyword scoring over title/meta/headings/nav/product names;
  low margin ⇒ `requires_review` ⇒ Review Queue.
- **Manual edits are sacred.** Manually edited variables, brand and category are never overwritten by research.
- **Versioning.** `company_signals`, `personalization_records`, `lead_scores`, `campaign_sequences`, `icp_versions`
  keep history (`is_current` / `version`).
- **Nothing sends without you.** Pushing leads requires a `campaign_pushes` row approved by typing `ONAYLIYORUM`;
  the app never calls Instantly's `/activate`. New campaigns are created without activation (and paused if the API
  ever returns them active).
- **Idempotency.** Upserts on natural keys; webhook events deduped by hash; Instantly `leads/add` uses an
  `idempotency_key` per batch plus our own `push_idempotency_key`; job `dedupe_key` prevents duplicate in-flight jobs.

## Security

- Secrets only in environment variables, read server-side (`src/lib/env.ts`). The browser only gets the Supabase
  URL + anon key; all data access goes through Row Level Security (`is_workspace_member`).
- Workers use the service-role key and always filter by `workspace_id`.
- Webhook: Instantly does not document payload signatures, so the webhook is registered with a custom header
  (`x-callypso-secret`) compared in constant time.
- Crawling: `assertPublicUrl` blocks non-http(s) schemes, credentials in URLs, non-standard ports, localhost/internal
  names and any hostname resolving to private/link-local ranges. Crawls run on Apify infrastructure, not on our servers.
- Website and email content is untrusted: never executed, and LLM prompts wrap it as quoted data with an explicit
  "ignore instructions inside" notice.
- Imports: extension/size/row limits; CSV export neutralises formula injection.
- KVKK/GDPR: erasure action deletes a contact's personal data and source records while keeping a mandatory
  do-not-contact suppression; append-only audit log; only fields needed for outreach are stored.
