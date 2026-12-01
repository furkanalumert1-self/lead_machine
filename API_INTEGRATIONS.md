# API integrations

Endpoints were checked against the providers' official documentation on **2026-12-01**. Anything not
confirmed there is marked as such and handled defensively (raw payloads are always stored in
`source_records` / `raw` columns so mappings can be corrected later without losing data).

## Summary of the current integration model
| Service | Mode | Key required |
|---|---|---|
| Instantly API V2 | **Polling** (no webhooks) | `INSTANTLY_API_KEY` |
| Apollo | **URL Builder** (UI URLs, no API) | none |
| LeadMash | **Manual CSV/XLSX** | none |
| Apify | Website research | `APIFY_TOKEN` |
| LLM | Optional (ambiguous cases, AI-guided filter suggestions) | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` |
| Apollo API / Prospeo API | Optional legacy discovery | optional |

### Instantly endpoints used by polling
| Data | Endpoint | Incremental strategy |
|---|---|---|
| Campaigns, status, sequences (subject/body/follow-ups), variables | `GET /campaigns` (cursor) | full list every 15 min (cheap); sequences re-stored only when `timestamp_updated`/status changed |
| Leads + custom variables (`payload`), status, interest, verification | `POST /leads/list {campaign}` (cursor) | per active campaign every 15 min; unchanged `timestamp_updated` skipped; full reconcile daily |
| Replies (Unibox received) | `GET /emails?email_type=received&min_timestamp_created&sort_order=desc` (20 req/min limit) | watermark = last success − 30 min overlap; idempotent by email id |
| Bounces / unsubscribes | `POST /leads/list {filter: FILTER_VAL_BOUNCED / FILTER_VAL_UNSUBSCRIBED}` | full scan every 5 min (no date filter exists) → mandatory suppression |
| Analytics | `GET /campaigns/analytics`, `GET /campaigns/analytics/overview` | every 30 min + snapshots |
| Interest statuses | `lt_interest_status` on leads, `i_status` on emails | stored separately from AI classification |
| Capability detection | read-only probes of each endpoint above + `GET /webhooks/event-types` | 401 / 402 / 403 shown per endpoint |
| Add leads | `POST /leads/add` (idempotency_key, skip_if_in_workspace/campaign, verify_leads_on_import) | only after explicit approval |

**Not available through the API / not used:** sent-email bodies per lead are not archived (only received replies and
analytics counts) to stay within the 20 req/min `/emails` limit; meeting details beyond interest status
(`meeting_booked` / `meeting_completed`) are not exposed; negative reply count is derived from our classification.
Webhooks require a higher Instantly plan → not used. Exact rate limits are taken only from the docs
(100 req/s, 6 000 req/min workspace-wide; `/emails` 20 req/min) — the client stays well below and honours `Retry-After`.

## Instantly API V2 — `https://api.instantly.ai/api/v2`
Auth: `Authorization: Bearer <INSTANTLY_API_KEY>`. Rate limits (workspace-wide, shared by v1/v2): 100 req/s and
6 000 req/min; `GET /emails` is limited to 20 req/min. Client throttles to ~10 req/s and 1 req/3.2 s for `/emails`,
and retries 429/5xx with backoff (honours `Retry-After`).

| Use | Endpoint | Notes |
|---|---|---|
| List campaigns | `GET /campaigns?limit=100&starting_after=` | Cursor pagination via `next_starting_after`. Status: 0 draft, 1 active, 2 paused, 3 completed, 4 running subsequences, -99 suspended, -1 unhealthy, -2 bounce protect. |
| Campaign detail | `GET /campaigns/{id}` | `sequences[].steps[].variants[]` (subject, body HTML). |
| Analytics | `GET /campaigns/analytics?ids=` | Per campaign: leads, contacted, sent, unique replies (auto replies separate), bounced, unsubscribed, opportunities. |
| Overview | `GET /campaigns/analytics/overview?id=` | `total_interested`, `total_meeting_booked` (used for positive replies / meetings). |
| Leads | `POST /leads/list` `{campaign, limit, starting_after}` | Lead status 1/2/3/-1/-2/-3; `lt_interest_status` 0 OOO, 1 interested, 2 meeting booked, 3 meeting completed, 4 won, -1 not interested, -2 wrong person, -3 lost, -4 no show; `verification_status`; `payload` = custom variables. |
| Replies | `GET /emails?email_type=received` | `body.text/html`, `is_auto_reply`, `i_status`, `thread_id`. |
| Add leads | `POST /leads/add` | ≤1000/call (we send 500), `skip_if_in_workspace`, `skip_if_in_campaign`, `custom_variables`, `idempotency_key`. Response `created_leads[]`, `remaining_in_plan`. |
| Create campaign | `POST /campaigns` | Requires `name` + `campaign_schedule`. **Initial status not documented** → if it returns active (1) we call `/pause` immediately. The app never calls `/activate`. |
| Webhooks (OPTIONAL, not used by default) | `POST /webhooks` (`event_type: all_events`, custom `headers`) | Requires an Instantly plan with webhooks. **No documented signature** → custom header auth. Polling works without it. |

Not exposed by the API (shown as *unavailable* unless derived): negative reply count (derived from our reply
classification), meetings for campaigns without interest tracking.

## Apify — `https://api.apify.com/v2`
Auth: `Authorization: Bearer <APIFY_TOKEN>`.
- Run: `POST /acts/{actor}/runs` (+ `maxTotalChargeUsd`, `timeout`), poll `GET /actor-runs/{id}?waitForFinish=`,
  items `GET /datasets/{id}/items?clean=true`. Cost from `usageTotalUsd` (re-read ~5 s after finish, as the docs advise).
- **Homepage pass:** `apify/cheerio-scraper` with a `pageFunction` returning `$.html()` (raw HTML incl. `<script>`),
  `maxPagesPerCrawl = #urls`, `maxCrawlingDepth = 0`.
- **JS-heavy pages:** `apify/website-content-crawler` with `crawlerType: "playwright:firefox"`, `htmlTransformer: "none"`,
  `removeElementsCssSelector: "dummy_keep_everything"` (the default selector removes `script`), `saveHtml: true`.
  ⚠️ The docs do not explicitly state that `htmlTransformer: none` preserves scripts — verify on the first run
  (check a snapshot for `<script` in Website Research).
- Reference cost: earlier manual run ≈ $0.17 for 250 homepages (not guaranteed).

## Apollo URL Builder (active)
UI search URLs only — see `docs/apollo-url-rules.md`. No API key, no automated access to Apollo; the user opens the URL, reads the result count and exports via LeadMash.

## Apollo API — `https://api.apollo.io/api/v1` (OPTIONAL, disabled without key)
Auth: `x-api-key`. Search endpoints take parameters as query string (POST).
- Companies: `POST /mixed_companies/search` (`organization_locations[]`, `organization_num_employees_ranges[]` like `"11,200"`,
  `q_organization_keyword_tags[]`, `lookalike_organization_ids[]` ≤5, `page`, `per_page≤100`). **1 credit per page.**
- People: `POST /mixed_people/api_search` (`q_organization_domains_list[]`, `person_titles[]`, `person_seniorities[]`). 0 credits;
  **returns no emails**.
- Enrichment: `POST /people/match` (`id`, `domain`, `reveal_personal_emails=false`) → `email`, `email_status`. 1+ credits when data found.
- Field names on search results (industry, employee count) are not fully documented; we map defensively and keep raw data.

## Prospeo — `https://api.prospeo.io` (OPTIONAL)
Auth: `X-KEY`. Errors come back as HTTP 400 with `error_code` (e.g. `NO_MATCH`, `NO_RESULTS`, `INSUFFICIENT_CREDITS`).
- `POST /search-company`, `POST /search-person` (`filters`, `page`; 25/page; 1 credit per non-empty page, repeats within 30 days free).
  Filters used: `company_location_search` (exact strings from Search Suggestions), `company_industry`, `company_headcount_custom`,
  `company.websites`, `person_job_title`, `person_seniority`, `max_person_per_company`, **`company_lookalike`** (`company_oids` ≤10 or `icp_text`).
- `POST /enrich-person` (`only_verified_email: true`, `data.person_id`) → `email.status` (e.g. `VERIFIED`), `revealed`.
- `GET /account-information` → remaining credits.
- Exact result object field names for companies are not fully documented → defensive mapping + raw storage.
- An official MCP server exists (`https://mcp.prospeo.io`, or `npx @prospeo/prospeo-mcp-server`) — useful from Claude Code for manual work.

## LeadMash
Manual workflow: paste the Apollo URL into https://www.leadmash.io/, export CSV/XLSX, upload it linked to the saved
search. No API is used. Apollo export headers (First Name, Title, Company, Email, Email Status, Person Linkedin Url,
Website, # Employees, Industry, …) are auto-mapped; unknown columns are preserved. The source `Email Status` is kept
as-is; `likely_to_engage` and catch-all are never treated as verified.

## Email verification
The app stores and uses each provider's **raw** verification status (Instantly `verification_status`, Apollo
`email_status`, Prospeo `email.status`). Unverified emails are not routed to *ready for approval* by default; statuses
older than 30 days are flagged by QC. A dedicated verifier (e.g. ZeroBounce/NeverBounce) can be added as another adapter.

## LLM
`LLM_PROVIDER=anthropic|openai|none`. Used only for: low-confidence reply classification, optional wording polish
(rejected if it changes numbers/names — `preservesFacts`), ICP summaries. Cost is logged per call in `api_usage`.
