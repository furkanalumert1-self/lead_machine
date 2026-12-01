/**
 * Outcome analytics over campaign memberships. Correlation only — every breakdown row carries
 * its sample size and a warning when n is small. Rates are defined explicitly (RATE_DEFINITIONS).
 */
export const RATE_DEFINITIONS = {
  reply_rate: "Unique human replies ÷ contacted leads (auto-replies / out-of-office excluded)",
  positive_reply_rate: "Positive replies (interested, meeting/sample/pricing request, referral, positive) ÷ contacted leads",
  bounce_rate: "Bounced leads ÷ contacted leads",
  meeting_rate: "Leads at stage meeting_booked or later ÷ contacted leads",
  cost_per_qualified_lead: "Total API cost in period ÷ leads that reached 'ready_for_approval' or 'approved'",
  cost_per_positive_reply: "Total API cost in period ÷ positive replies in period",
  cost_per_meeting: "Total API cost in period ÷ meetings booked in period",
};

export const MIN_SAMPLE = 30;

export type OutcomeRow = {
  contacted: boolean; replied: boolean; positive: boolean; meeting: boolean; won: boolean; lost: boolean; bounced: boolean;
  dims: Record<string, string | null>;
};

export type BreakdownRow = {
  key: string; n: number; replies: number; positives: number; meetings: number; bounces: number; wins: number;
  reply_rate: number | null; positive_rate: number | null; meeting_rate: number | null; bounce_rate: number | null;
  small_sample: boolean;
};

const rate = (a: number, b: number) => (b ? Math.round((a / b) * 10000) / 100 : null);

export function breakdown(rows: OutcomeRow[], dim: string): BreakdownRow[] {
  const groups = new Map<string, OutcomeRow[]>();
  for (const r of rows) {
    if (!r.contacted) continue;
    const k = r.dims[dim] ?? "unknown";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()].map(([key, g]) => {
    const n = g.length;
    const replies = g.filter((x) => x.replied).length, positives = g.filter((x) => x.positive).length;
    const meetings = g.filter((x) => x.meeting).length, bounces = g.filter((x) => x.bounced).length, wins = g.filter((x) => x.won).length;
    return { key, n, replies, positives, meetings, bounces, wins, reply_rate: rate(replies, n), positive_rate: rate(positives, n), meeting_rate: rate(meetings, n), bounce_rate: rate(bounces, n), small_sample: n < MIN_SAMPLE };
  }).sort((a, b) => (b.positive_rate ?? 0) - (a.positive_rate ?? 0) || b.n - a.n);
}

/** Weighted outcome score for ICP learning: closed_won > meeting > positive reply; closed_lost is negative evidence. */
export const OUTCOME_WEIGHTS = { won: 5, meeting: 3, positive: 2, lost: -1 };

export function weightedFeatureScores(rows: OutcomeRow[], dim: string) {
  const g = new Map<string, { score: number; n: number; evidence: number }>();
  for (const r of rows) {
    if (!r.contacted) continue;
    const k = r.dims[dim];
    if (!k) continue;
    const e = g.get(k) ?? { score: 0, n: 0, evidence: 0 };
    e.n++;
    const w = (r.won ? OUTCOME_WEIGHTS.won : 0) + (r.meeting ? OUTCOME_WEIGHTS.meeting : 0) + (r.positive ? OUTCOME_WEIGHTS.positive : 0) + (r.lost ? OUTCOME_WEIGHTS.lost : 0);
    e.score += w;
    if (w > 0) e.evidence++;
    g.set(k, e);
  }
  return [...g.entries()].map(([k, v]) => ({ value: k, n: v.n, positives: v.evidence, lift: v.n ? v.score / v.n : 0, small_sample: v.n < MIN_SAMPLE }))
    .sort((a, b) => b.lift - a.lift);
}

/** Builds an ICP proposal from outcome data (never auto-activated). */
export function proposeIcp(rows: OutcomeRow[]) {
  const wins = rows.filter((r) => r.won).length;
  const basis = wins >= 10 ? "closed_won (+ meetings/positive replies weighted)" : "temporary reference: positive replies and meetings (fewer than 10 closed-won)";
  const pick = (dim: string, topN = 5) => weightedFeatureScores(rows, dim).filter((x) => x.positives > 0 && x.lift > 0).slice(0, topN);
  const industries = pick("industry");
  const countries = pick("country");
  const sizes = pick("employee_range");
  const titles = pick("job_title", 8);
  const warnings: string[] = [];
  const contacted = rows.filter((r) => r.contacted).length;
  if (contacted < 200) warnings.push(`Only ${contacted} contacted leads — recommendations are weak.`);
  if ([...industries, ...countries, ...sizes, ...titles].some((x) => x.small_sample)) warnings.push(`Some segments have fewer than ${MIN_SAMPLE} leads; treat as hypotheses, not causal findings.`);
  return {
    basis, warnings,
    company_filters: { industries: industries.map((x) => x.value), countries: countries.map((x) => x.value), employee_ranges: sizes.map((x) => x.value) },
    person_filters: { job_titles: titles.map((x) => x.value) },
    evidence: { industries, countries, sizes, titles, contacted, wins },
  };
}
