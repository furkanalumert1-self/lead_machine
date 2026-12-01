/**
 * Reply classification. Deterministic rules first (cheap, explainable);
 * low-confidence results are escalated to the LLM job, and users can override manually.
 */
import { fold } from "../text";
export const REPLY_CATEGORIES = [
  "positive_reply", "interested", "meeting_request", "sample_request", "pricing_request",
  "follow_up_later", "referral", "not_interested", "wrong_person", "already_using_competitor",
  "out_of_office", "unsubscribe", "other",
] as const;
export type ReplyCategory = (typeof REPLY_CATEGORIES)[number];

export const POSITIVE_CATEGORIES: ReplyCategory[] = ["positive_reply", "interested", "meeting_request", "sample_request", "pricing_request", "referral"];
export const NEGATIVE_CATEGORIES: ReplyCategory[] = ["not_interested", "wrong_person", "already_using_competitor", "unsubscribe"];

type Rule = { category: ReplyCategory; confidence: number; patterns: RegExp[]; label: string };

const RULES: Rule[] = [
  { category: "out_of_office", confidence: 0.95, label: "out-of-office phrasing", patterns: [/out of (the )?office/i, /ofis d[ıi]ş[ıi]nda/i, /izindeyim/i, /yıllık izin/i, /\bon (annual )?leave\b/i, /automatic reply|otomatik yan[ıi]t|auto-?reply/i, /\btatildeyim\b/i, /will be back on|tarihinde döneceğim|d[öo]n[üu]ş[üu]mde/i] },
  { category: "unsubscribe", confidence: 0.95, label: "opt-out request", patterns: [/unsubscribe/i, /remove me|take me off/i, /listeden ç[ıi]kar/i, /bir daha (mail|e-?posta) (atmay|göndermey)/i, /mail(ler)?inizi (istemiyorum|almak istemiyorum)/i, /stop (emailing|contacting)/i, /kvkk/i] },
  { category: "wrong_person", confidence: 0.85, label: "wrong contact", patterns: [/wrong person|not the right person/i, /doğru ki[şs]i değil/i, /ilgili ki[şs]i (ben )?değilim/i, /bu konuyla ilgilenmiyorum.*arkada[şs]/i, /no longer (work|with)/i, /art[ıi]k (bu firmada|burada) çal[ıi]şm[ıi]yorum/i] },
  { category: "referral", confidence: 0.8, label: "referral to colleague", patterns: [/(please )?(contact|reach out to) (my colleague|[A-Z][a-z]+ at)/i, /(arkada[şs]ım[ıi]z|meslekta[şs]ım).{0,40}(ileti[şs]ime geç|yazabilirsiniz|cc)/i, /cc'?(ledim|ye ekledim)/i, /looping in|i'?ve cc'?d/i] },
  { category: "already_using_competitor", confidence: 0.8, label: "already has a solution", patterns: [/already (use|using|have|work with)/i, /zaten (kullan[ıi]yoruz|bir çözüm|çal[ıi][şs][ıi]yoruz|mevcut)/i, /we have an? (in-house|existing) (solution|tool)/i] },
  { category: "meeting_request", confidence: 0.85, label: "asks for a meeting", patterns: [/(let'?s|can we) (schedule|set up|book|have) a (call|meeting|demo)/i, /toplant[ıi] (ayarla|planla|yapal[ıi]m)/i, /görü[şs]elim|görü[şs]me (ayarla|planla)/i, /calendly|takvim(im)?/i, /(demo|sunum) (alabilir|görmek isteriz|yapabilir)/i, /available (on|next) (monday|tuesday|wednesday|thursday|friday|week)/i] },
  { category: "pricing_request", confidence: 0.85, label: "asks about pricing", patterns: [/(price|pricing|cost|quote)/i, /fiyat|ücret|teklif (gönder|ilet|alabilir)|maliyet/i] },
  { category: "sample_request", confidence: 0.85, label: "asks for sample/examples", patterns: [/sample|example|case stud/i, /numune|örnek (çal[ıi][şs]ma|gönder|görebilir)|referans/i] },
  { category: "follow_up_later", confidence: 0.8, label: "asks to follow up later", patterns: [/(reach out|contact|follow up|get back).{0,30}(later|next (month|quarter|year)|in (a|two|few) (weeks|months))/i, /(daha sonra|ileride|ay sonra|gelecek (ay|y[ıi]l|çeyrek)).{0,40}(dönü[şs]|tekrar|yazabilir|görü[şs])/i, /[şs]u an (uygun|müsait) değil/i, /not (right )?now|bad timing/i] },
  { category: "not_interested", confidence: 0.85, label: "explicit decline", patterns: [/not interested|no thanks|no thank you/i, /ilgilenmiyoruz|ilgilenmiyorum|ihtiyac[ıi]m[ıi]z yok|gerek yok|te[şs]ekkürler,? (ama|ancak)? ?(gerek|ihtiyaç) yok/i, /olumsuz/i] },
  { category: "interested", confidence: 0.75, label: "expresses interest", patterns: [/interested|sounds (good|great|interesting)|tell me more|more info/i, /ilgileniyorum|ilgileniriz|ilginç|detayl[ıi] bilgi|daha fazla bilgi|bilgi alabilir/i, /olabilir|mantıklı|güzel görünüyor/i] },
];

export type Classification = { category: ReplyCategory; confidence: number; reason: string; matched?: string };

export function classifyReplyRules(r: { subject: string; body: string; isAutoReply?: boolean }): Classification {
  // strip quoted previous mail to avoid matching our own copy
  const body = stripQuoted(r.body ?? "");
  // Turkish-aware lowercasing ("İ" -> "i") so case-insensitive rules work for TR text
  const text = fold(`${r.subject ?? ""}\n${body}`);
  if (r.isAutoReply) {
    return { category: "out_of_office", confidence: 0.9, reason: "Provider flagged this message as an automatic reply" };
  }
  const hits: Array<{ rule: Rule; match: string }> = [];
  for (const rule of RULES) {
    for (const p of rule.patterns) {
      const m = text.match(p);
      if (m) { hits.push({ rule, match: m[0] }); break; }
    }
  }
  if (!hits.length) return { category: "other", confidence: 0.3, reason: "No deterministic rule matched; needs LLM or manual review" };
  // Rule order encodes precedence (OOO/unsubscribe/negatives before positives).
  const first = hits[0];
  const conflict = hits.some((h) => isPositive(h.rule.category) !== isPositive(first.rule.category));
  const confidence = conflict ? Math.min(first.rule.confidence, 0.55) : first.rule.confidence;
  return {
    category: first.rule.category,
    confidence,
    matched: first.match,
    reason: `Matched ${first.rule.label}: "${first.match}"${conflict ? " (conflicting signals present — low confidence)" : ""}`,
  };
}

function isPositive(c: ReplyCategory) { return POSITIVE_CATEGORIES.includes(c); }

export function stripQuoted(body: string): string {
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) continue;
    if (/^(On .+ wrote:|.+ tarihinde .+ yazdı:|-----Original Message-----|From: .+|Kimden: .+)/i.test(l.trim())) break;
    out.push(l);
  }
  return out.join("\n").trim();
}
