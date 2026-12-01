# Database schema

Source of truth: `supabase/migrations/*.sql` (core schema + `20261202000001_apollo_urls_polling.sql`, additive; verified with `npm run db:verify`).
Every business table has `workspace_id` + an RLS policy `is_workspace_member(workspace_id)`.

## Tenancy & users
| Table | Notes |
|---|---|
| `workspaces` | Tenant. Created automatically for each new auth user (trigger `on_auth_user_created`). |
| `users` | Profile mirror of `auth.users`. |
| `workspace_members` | user ↔ workspace with role. |

## Products, ICP
| Table | Notes |
|---|---|
| `products` | Callypso Engage / OmniExport / GeoAdra / … `research_profile` selects the signal ruleset; `scoring_config` holds weights + A/B thresholds; `personalization_variables` = required variables. |
| `icp_profiles` | One or more per product; `active_version_id`. |
| `icp_versions` | Versioned filters (company / person / buying signals), `status` draft → proposed → active → archived/rejected, `origin` manual / ai_recommendation, approver. |
| `lookalike_searches` | Reference companies, 50-company sample with similarity, reasons, user verdicts, approval rate. |

## Entities
| Table | Key constraints |
|---|---|
| `companies` | unique `(workspace_id, domain)` (normalized). Legal name vs brand name, brand/category confidence + status, technologies, `field_sources` (source, verified_at, confidence per field). |
| `contacts` | unique `(workspace_id, primary_email)`, unique `(workspace_id, linkedin_url)`. `salutation` defaults to `unknown` (never guessed). Persona role, score, segment (+ `segment_manual`). |
| `contact_emails` | All emails of a contact with the provider's raw `verification_status` + `verified_at`. |
| `lead_sources`, `source_records` | Raw provider/import payloads for provenance (nothing is lost). |

## Campaigns (Instantly archive)
| Table | Notes |
|---|---|
| `campaigns` | unique `(workspace_id, provider, external_id)`. Raw payload, normalized status, sending settings, variables, `remote_state` (present / deleted_remotely), sync status/error/time. |
| `campaign_sequences` | Steps × variants (subject/body/delay/variables). Versioned when copy changes. |
| `campaign_leads` | Membership (contact × campaign). unique `(campaign_id, external_lead_id)`, `(campaign_id, email)`; custom variables with original case; push idempotency key. |
| `campaign_metrics` | Latest analytics; NULL = unavailable from API. |
| `campaign_metric_snapshots` | Hourly history. |

## Engagement & sales
| Table | Notes |
|---|---|
| `email_events` | Webhook/API events; unique dedupe key. |
| `replies` | Received emails; auto-reply flag; current category + confidence; `manually_classified`. |
| `reply_classifications` | History: category, confidence, reason, method (rules / llm / manual / provider). |
| `sales_opportunities` | Manual pipeline: new → … → closed_won / closed_lost / churned. Positive reply ≠ won. |

## Research & intelligence
| Table | Notes |
|---|---|
| `research_jobs` | Discovery / website research runs: estimate vs actual cost, credits, counts, status (incl. awaiting_approval, budget_stopped). |
| `website_snapshots` | Each fetched page: status, crawler, title, raw HTML in Storage (`snapshots` bucket), excerpt, text, hash, expiry (freshness). |
| `company_signals` | type, value, status, evidence snippet + URL, method, confidence, date; versioned. |
| `lead_scores` | Total, segment, per-component breakdown with reasons, research_incomplete, config snapshot; versioned. |
| `personalization_records` | Variable name (exact case), value, language, rule id, evidence signal ids, confidence, status, `manually_edited`; versioned. |
| `review_queue` | One row per contact × product: bucket, reasons, QC checks, decision. |

## Imports, suppression
| Table | Notes |
|---|---|
| `import_jobs`, `import_rows` | Original file in Storage (`imports` bucket), mapping, stats; every row's raw JSON + outcome. |
| `exclusion_lists`, `suppression_records` | Level email/domain/company, reason, `is_mandatory`, product scope, expiry (cooldown). |

## Automation, queue, costs, audit
| Table | Notes |
|---|---|
| `jobs`, `job_logs` | Durable queue (`claim_jobs()` with `FOR UPDATE SKIP LOCKED`, stale-lock reclaim), retries, dead-letter, partial-unique dedupe key. |
| `scheduled_jobs` | Recurring sync intervals (editable). |
| `automation_rules` | Scheduled discovery / pool replenishment config. |
| `sync_checkpoints` | Cursor per provider/scope for resumable syncs. |
| `integration_connections` | Status / last error / non-secret settings per provider (no secrets). |
| `api_usage`, `budgets` | Every billable call (provider, operation, cost, estimate flag, credits); daily/monthly limits. |
| `notifications`, `audit_logs` | Alerts; append-only audit trail. |
| `campaign_pushes`, `audiences` | Approved transfers to Instantly; saved campaign-ready audiences. |

## Storage buckets
`imports` and `snapshots` (private). Object paths start with the workspace id; storage policies check membership.

## Architecture update (Apollo URL Builder, LeadMash, Instantly polling) — migration `20261202000001`
Additive only; no table/column was dropped. Requested tables were mapped to existing ones where they had the same purpose:

| Requested | Implemented as |
|---|---|
| `apollo_searches` | **new** — name, product, ICP version, origin (manual / ai_guided / campaign_based / reference_companies / recommendation), source campaigns, reference companies, target lead count, current version, workflow status, status |
| `apollo_search_versions` | **new** — version, search_type, validated filter JSON, Apollo URL + hash, per-filter explanation, change summary, parent version, **user-entered Apollo result count**, post-import filters. Unique `(search_id, version)` |
| `audience_recommendations` | **new** — source (campaign_analysis / weekly / pool_replenishment / …), rationale, evidence, filters, URL, unique `fingerprint` (no duplicate suggestions), status |
| `search_campaign_links` | **new** — search ↔ campaign (`source` = generated from, `fed` = leads pushed into) |
| `search_filter_presets` | **new** — editable presets per product/sub-sector (code defaults in `src/lib/apollo/presets.ts`) |
| `search_performance_metrics` | **view** (security_invoker, RLS-aware): Apollo count → imported → unique → qualified → campaign-ready → contacted → positive → meetings → won |
| `lead_import_batches` | existing **`import_jobs`** + new columns `apollo_search_id`, `search_version_id`, `icp_version_id`, `target_campaign_id`, `lead_source` |
| `audience_generation_jobs`, `sync_jobs` | existing durable **`jobs`** queue (`audience.weekly`, `pool.monitor`, `icp.daily`, `instantly.*`) |
| `sync_logs` | existing `job_logs` + **new `sync_runs`** (per-run processed/created/updated, request_count, rate_limited_count, trigger, error) |
| `sync_checkpoints` | extended: `resource_type`, `campaign_id`, `last_successful_sync`, `last_attempted_sync`, `last_processed_id`, `last_updated_timestamp`, `next_sync_at`, `retry_count` (+ existing cursor/status/error/items) |
| `integration_capabilities` | **new** — per endpoint: available / forbidden / payment_required / unauthorized / not_found / not_used, HTTP status, checked_at |
| `integration_settings` | existing `integration_connections.settings` (e.g. `auto_sync`) + `scheduled_jobs` (intervals) |

Other new columns: `contacts.source_import_job_id`, `contacts.source_search_id` (first-touch attribution), `contacts.score_manual`;
`replies.ai_category`, `replies.ai_confidence`, `replies.provider_interest_status` (AI and Instantly values kept separately);
`sales_opportunities.stage_source` (manual stages are never changed by automation); `campaign_pushes.verify_on_import`;
`automation_rules.kind` now also allows `weekly_audience`. All new tables have workspace RLS policies.
