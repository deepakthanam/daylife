/**
 * Deterministic extractors. They (1) provide offline fallbacks when no model may/can run and
 * (2) independently validate model output (dates, amounts) so a model cannot push implausible values.
 */
import type { SchemaOutput } from '../ai/schemas';
import { scamFindings } from '../security/text-guards';
import { analyzeUrl, extractUrls, type Finding } from '../security/url-check';

const DAY = 86_400_000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthIndex = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3)));

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function addMonths(d: Date, n: number) {
  const r = new Date(d);
  r.setMonth(r.getMonth() + n);
  return r;
}

export interface DateParse {
  date?: string;
  time?: string;
  /** True when the text could mean more than one date (e.g. 03/04/2027) or the date is relative to something unknown. */
  ambiguous: boolean;
  note?: string;
  relativeTo?: string;
  offsetDays?: number;
  matched?: string;
}

export function parseDateExpression(text: string, now = new Date()): DateParse {
  const t = text.toLowerCase();
  const today = startOfDay(now);
  const out: DateParse = { ambiguous: false };

  // Time of day
  const tm = t.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) ?? t.match(/\bat\s+(\d{1,2}):(\d{2})\b/) ?? t.match(/\b(\d{1,2}):(\d{2})\b/);
  if (tm) {
    let h = Number(tm[1]);
    const m = Number(tm[2] ?? 0);
    if (tm[3] === 'pm' && h < 12) h += 12;
    if (tm[3] === 'am' && h === 12) h = 0;
    if (h < 24 && m < 60) out.time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  } else if (/\bmorning\b/.test(t)) out.time = '09:00';
  else if (/\b(afternoon)\b/.test(t)) out.time = '14:00';
  else if (/\b(evening|tonight)\b/.test(t)) out.time = '18:00';

  // Relative to an unknown date: "one week before my car insurance expires"
  const rel = t.match(/\b(\d+|a|an|one|two|three|four|five|six|seven|ten|fourteen|thirty)\s+(day|week|month)s?\s+(before|after|prior to)\s+(.{3,60}?)(?:[.,;]|$)/);
  if (rel) {
    const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, fourteen: 14, thirty: 30 };
    const n = Number(rel[1]) || words[rel[1]!] || 1;
    const unit = rel[2] === 'week' ? 7 : rel[2] === 'month' ? 30 : 1;
    out.offsetDays = (rel[3] === 'after' ? 1 : -1) * n * unit;
    out.relativeTo = rel[4]!.replace(/\b(it|my|the)\b\s*/g, '').trim();
    out.ambiguous = true;
    out.note = `Depends on the date of "${out.relativeTo}".`;
    return out;
  }

  let d: Date | undefined;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  else if ((m = t.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/))) {
    const a = Number(m[1]), b = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    d = new Date(y, b - 1, a); // day-first by default
    if (a <= 12 && b <= 12 && a !== b) {
      out.ambiguous = true;
      out.note = `"${m[0]}" could be ${ymd(new Date(y, b - 1, a))} or ${ymd(new Date(y, a - 1, b))}.`;
    }
  } else if ((m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:,?\s+(\d{4}))?\b/))) {
    d = new Date(m[3] ? Number(m[3]) : today.getFullYear(), monthIndex(m[2]!), Number(m[1]));
    if (!m[3] && d < today) d.setFullYear(d.getFullYear() + 1);
  } else if ((m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/))) {
    d = new Date(m[3] ? Number(m[3]) : today.getFullYear(), monthIndex(m[1]!), Number(m[2]));
    if (!m[3] && d < today) d.setFullYear(d.getFullYear() + 1);
  } else if (/\bday after tomorrow\b/.test(t)) d = new Date(today.getTime() + 2 * DAY);
  else if (/\btomorrow\b/.test(t)) d = new Date(today.getTime() + DAY);
  else if (/\b(today|tonight)\b/.test(t)) d = today;
  else if ((m = t.match(/\bin\s+(\d+|a|an|one|two|three)\s+(day|week|month|year)s?\b/))) {
    const n = Number(m[1]) || ({ a: 1, an: 1, one: 1, two: 2, three: 3 } as Record<string, number>)[m[1]!] || 1;
    d = m[2] === 'day' ? new Date(today.getTime() + n * DAY) : m[2] === 'week' ? new Date(today.getTime() + 7 * n * DAY) : m[2] === 'month' ? addMonths(today, n) : addMonths(today, 12 * n);
  } else if ((m = t.match(/\b(next|this|on|coming)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
    const target = WEEKDAYS.indexOf(m[2]!);
    let diff = (target - today.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    if (m[1] === 'next' && diff < 7 && today.getDay() !== 0) {
      // "next Friday" said on Monday is commonly this week's Friday, but often meant the following one.
      out.ambiguous = true;
      out.note = `"next ${m[2]}" could be ${ymd(new Date(today.getTime() + diff * DAY))} or ${ymd(new Date(today.getTime() + (diff + 7) * DAY))}.`;
    }
    d = new Date(today.getTime() + diff * DAY);
  } else if (/\bnext week\b/.test(t)) d = new Date(today.getTime() + 7 * DAY);
  else if (/\bnext month\b/.test(t)) d = addMonths(today, 1);
  else if (/\bend of (the )?month\b/.test(t)) d = new Date(today.getFullYear(), today.getMonth() + 1, 0);

  if (d && !Number.isNaN(d.getTime())) {
    out.date = ymd(d);
    out.matched = m?.[0];
  }
  return out;
}

/** Validates a model-provided date: real calendar date within a sane window. */
export function plausibleDate(iso: string | undefined, now = new Date(), pastDays = 3650, futureDays = 3650): string | undefined {
  if (!iso) return undefined;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime()) || ymd(d) !== iso.slice(0, 10)) return undefined;
  const diff = (d.getTime() - startOfDay(now).getTime()) / DAY;
  return diff < -pastDays || diff > futureDays ? undefined : iso.slice(0, 10);
}

const CATEGORY_WORDS: [string, RegExp][] = [
  ['vehicle', /\b(car|vehicle|bike|mot|service|tyre|tire|insurance)\b/i],
  ['finance', /\b(bill|pay|payment|invoice|tax|bank|card|loan|rent|emi)\b/i],
  ['health', /\b(doctor|dentist|medicine|medication|pill|hospital|appointment|gp|clinic)\b/i],
  ['home', /\b(home|house|plumber|electric|water|gas|clean|repair)\b/i],
  ['work', /\b(work|meeting|report|client|deadline|office)\b/i],
  ['family', /\b(mum|mom|dad|son|daughter|kids?|school|birthday|anniversary)\b/i],
  ['travel', /\b(flight|hotel|train|passport|visa|trip|travel)\b/i],
  ['shopping', /\b(buy|order|return|shop|groceries)\b/i],
];

export function deterministicReminder(text: string, now = new Date()): SchemaOutput<'reminder'> {
  const p = parseDateExpression(text, now);
  let title = text
    .replace(/^\s*(please\s+)?(remind me (to|about)|reminder( to)?|don'?t forget to|remember to)\s*/i, '')
    .replace(p.matched ?? '\u0000', '')
    .replace(/\b(at\s+\d{1,2}(:\d{2})?\s*(am|pm)?|tomorrow|today|tonight|this (morning|evening|afternoon))\b/gi, '')
    .replace(/\b(\d+|a|an|one|two)\s+(day|week|month)s?\s+(before|after|prior to)\s+.*$/i, '')
    .replace(/\s+(on|by|next|in)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);
  const category = CATEGORY_WORDS.find(([, re]) => re.test(text))?.[0] ?? 'personal';
  return { title: title.slice(0, 120) || 'Reminder', date: p.date, time: p.time, category, relativeTo: p.relativeTo, offsetDays: p.offsetDays };
}

const AMOUNT_RE = /(?:(?:total|amount due|balance due|amount payable|grand total|to pay)[^\d\n]{0,25})?([$£€₹]|USD|GBP|EUR|INR|AUD|CAD)\s?(\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;
const CUR: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR', '₹': 'INR' };

export function extractAmounts(text: string): { amount: number; currency: string; labelled: boolean }[] {
  const out: { amount: number; currency: string; labelled: boolean }[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const amount = Number(m[2]!.replace(/[,\s]/g, ''));
    if (!Number.isFinite(amount)) continue;
    out.push({ amount, currency: CUR[m[1]!] ?? m[1]!.toUpperCase(), labelled: /total|due|payable|to pay/i.test(m[0]) });
  }
  return out;
}

export function deterministicInvoice(text: string, now = new Date()): SchemaOutput<'invoice'> {
  const amounts = extractAmounts(text);
  const best = amounts.find((a) => a.labelled) ?? amounts.sort((a, b) => b.amount - a.amount)[0];
  // Try every labelled candidate and keep the first that is actually a date ("Amount due: £10" is not).
  const firstDate = (re: RegExp) => {
    for (const m of text.matchAll(re)) {
      const d = plausibleDate(parseDateExpression(m[1]!, now).date, now);
      if (d) return d;
    }
    return undefined;
  };
  const dueDate = firstDate(/(?:due(?: date| on| by)?|pay by|payment due)[:\s]+([^\n]{4,30})/gi);
  const issueDate = firstDate(/(?:invoice date|bill date|date of issue|issued(?: on)?)[:\s]+([^\n]{4,30})/gi);
  const num = text.match(/(?:invoice|bill|account|ref(?:erence)?)\s*(?:no\.?|number|#)[:\s]*([A-Z0-9-]{4,30})/i);
  const firstLine = text.split('\n').map((l) => l.trim()).find((l) => l.length > 2 && l.length < 80) ?? 'Unknown issuer';
  const cat = (
    [
      ['electricity', /electric|energy|power/i], ['water', /\bwater\b/i], ['internet', /broadband|internet|fibre|wifi/i],
      ['mobile', /mobile|phone plan|airtime/i], ['credit_card', /credit card|card statement/i], ['loan', /loan|mortgage|emi/i],
      ['insurance', /insurance|premium|policy/i], ['streaming', /netflix|spotify|disney|prime video|youtube premium|streaming/i],
      ['membership', /membership|gym|club/i],
    ] as const
  ).find(([, re]) => re.test(text))?.[0] ?? 'other';
  return {
    issuer: firstLine.slice(0, 200),
    invoiceNumber: num?.[1],
    issueDate,
    dueDate,
    totalAmount: best?.amount,
    currency: best?.currency,
    category: cat,
    isRecurring: /monthly|per month|recurring|subscription|direct debit|auto-?pay/i.test(text),
    description: undefined,
  };
}

export function deterministicCapture(text: string, url?: string, title?: string): SchemaOutput<'capture'> {
  const t = text.toLowerCase();
  const category: SchemaOutput<'capture'>['category'] =
    /invoice|amount due|bill date|receipt|order total/.test(t) ? 'invoice'
      : /add to (cart|basket)|buy now|in stock|free delivery|\bprice\b/.test(t) ? 'product'
        : /course|tutorial|lesson|learn|guide to/.test(t) ? 'learning'
          : /breaking|reported|according to|news/.test(t) ? 'news'
            : /\b(rsvp|venue|tickets?|starts at|join us)\b/.test(t) ? 'event'
              : /remind|don't forget/.test(t) ? 'reminder'
                : text.length > 600 ? 'article' : 'other';
  const firstSentence = text.split(/(?<=[.!?])\s/).slice(0, 2).join(' ').slice(0, 400);
  return {
    category,
    title: (title || text.split('\n')[0] || url || 'Saved item').slice(0, 120),
    summary: firstSentence,
    tags: [],
    date: undefined,
  };
}

export function deterministicRisk(text: string): { result: SchemaOutput<'risk'>; findings: Finding[] } {
  const findings: Finding[] = [...scamFindings(text)];
  for (const u of extractUrls(text)) {
    const a = analyzeUrl(u);
    if (a) for (const f of a.findings) findings.push({ ...f, message: `${a.host}: ${f.message}` });
  }
  const highs = findings.filter((f) => f.severity === 'high').length;
  const meds = findings.filter((f) => f.severity === 'medium').length;
  const riskLevel = highs >= 1 || meds >= 3 ? 'high' : meds >= 1 ? 'medium' : 'low';
  const scamType: SchemaOutput<'risk'>['scamType'] =
    findings.some((f) => f.code === 'credentials' || f.code === 'brand' || f.code === 'account_threat') ? 'phishing'
      : findings.some((f) => f.code === 'payment_odd') ? 'payment_fraud'
        : findings.some((f) => f.code === 'prize') ? 'prize_scam'
          : findings.some((f) => f.code === 'delivery') ? 'delivery_scam'
            : findings.some((f) => f.code === 'remote_access') ? 'tech_support'
              : findings.some((f) => f.code === 'family_emergency') ? 'romance_or_family'
                : findings.some((f) => f.code === 'impersonation') ? 'impersonation'
                  : 'none';
  return {
    findings,
    result: {
      riskLevel,
      scamType,
      reasons: findings.slice(0, 5).map((f) => f.message),
      recommendedAction:
        riskLevel === 'low'
          ? 'No common scam patterns found. Still verify the sender through a channel you already trust before acting.'
          : 'Do not click links, reply or pay. Contact the organisation using details from its official website or your own records.',
    },
  };
}

export function deterministicEmail(subject: string, from: string, snippet: string): SchemaOutput<'email'> {
  const t = `${subject} ${snippet}`.toLowerCase();
  const category: SchemaOutput<'email'>['category'] =
    /invoice|bill|statement|payment due|amount due/.test(t) ? 'bill'
      : /receipt|order confirm|thank you for your (order|purchase)|order #/.test(t) ? 'receipt'
        : /shipped|out for delivery|delivered|tracking|dispatch/.test(t) ? 'delivery'
          : /appointment|booking confirm|reservation|scheduled for/.test(t) ? 'appointment'
            : /warranty|guarantee/.test(t) ? 'warranty'
              : /unsubscribe|newsletter|digest/.test(t) ? 'newsletter'
                : /\?|let me know|can you|could you|please reply/.test(t) ? 'reply_needed' : 'other';
  const inv = deterministicInvoice(`${subject}\n${snippet}`);
  return {
    category,
    important: ['bill', 'appointment', 'reply_needed', 'delivery'].includes(category),
    dueDate: inv.dueDate,
    amount: category === 'bill' || category === 'receipt' ? inv.totalAmount : undefined,
    currency: inv.currency,
    summary: `${from ? `${from.replace(/<.*>/, '').trim()}: ` : ''}${subject}`.slice(0, 200),
  };
}
