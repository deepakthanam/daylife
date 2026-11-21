/**
 * Personal AI Orchestrator. Lightweight domain routing over the local Life Graph - no long-running agents.
 * Pipeline: intent -> domains -> permitted sources -> minimal retrieval -> policy -> inference -> validation -> proposals.
 */
import { listRecords, isLocked } from '../data/repository';
import { keywordRetriever, tokenize } from '../data/search';
import { runAi, policyContext, type Transparency } from '../ai/engine';
import { contextLine, prompts } from '../ai/prompts';
import type { SchemaOutput } from '../ai/schemas';
import type { LifeRecord, RecordKind } from '../shared/types';
import { decide } from './policy';
import { MODEL_PROPOSABLE } from './actions';

export const DOMAINS: { id: string; label: string; kinds: RecordKind[]; words: RegExp }[] = [
  { id: 'day', label: 'Daily life', kinds: ['task', 'reminder', 'event', 'goal'], words: /\b(today|tomorrow|prioriti[sz]e|task|todo|remind|appointment|meeting|schedule|commitments?|week)\b/i },
  { id: 'finance', label: 'Bills & money', kinds: ['bill', 'subscription', 'purchase'], words: /\b(bill|pay|payment|due|subscription|spend|spent|cost|money|financial|obligations?|renewal)\b/i },
  { id: 'documents', label: 'Documents', kinds: ['document'], words: /\b(document|agreement|policy|passport|licen[cs]e|certificate|expir\w*|saved my|where did i (save|put))\b/i },
  { id: 'assets', label: 'Assets', kinds: ['asset', 'purchase'], words: /\b(bought|purchased|laptop|phone|car|vehicle|warranty|device|appliance|asset|own)\b/i },
  { id: 'knowledge', label: 'Saved & learning', kinds: ['saved', 'note', 'goal'], words: /\b(read|article|saved|learn|course|note|bookmark|product|compare)\b/i },
];

export function detectDomains(question: string): typeof DOMAINS {
  const hits = DOMAINS.filter((d) => d.words.test(question));
  return hits.length ? hits : DOMAINS;
}

const DAY = 86_400_000;

/** Minimised, citation-friendly context fields per record (no reference numbers, serials, notes or file data). */
export function contextFor(r: LifeRecord): string {
  const d = r.data as Record<string, unknown>;
  const pick = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, typeof d[k] === 'string' || typeof d[k] === 'number' ? (d[k] as string | number) : undefined]));
  const fields: Record<string, string | number | undefined> = (() => {
    switch (r.kind) {
      case 'task': return pick('status', 'priority', 'category');
      case 'reminder': return pick('remindAt', 'status');
      case 'event': return pick('startAt', 'location');
      case 'document': return pick('category', 'docType', 'issuer', 'expiryDate');
      case 'bill': return pick('provider', 'category', 'amount', 'currency', 'dueDate', 'status');
      case 'subscription': return pick('provider', 'amount', 'currency', 'cycle', 'nextRenewal');
      case 'asset': return pick('category', 'make', 'model', 'purchaseDate', 'price', 'currency', 'warrantyUntil', 'insuranceUntil');
      case 'purchase': return pick('merchant', 'amount', 'currency', 'date');
      case 'saved': return { ...pick('subtype', 'status', 'topic', 'url'), summary: typeof d.summary === 'string' ? d.summary.slice(0, 200) : undefined };
      case 'note': return { text: typeof d.text === 'string' ? d.text.slice(0, 200) : undefined };
      case 'goal': return pick('target', 'progress');
    }
  })();
  return contextLine(r.id, r.kind, r.title, { ...fields, due: r.dueAt?.slice(0, 10), demo: r.demo ? 'yes' : undefined });
}

export interface AskResult {
  answer: string;
  statements: SchemaOutput<'answer'>['statements'];
  actions: SchemaOutput<'answer'>['proposedActions'];
  sources: LifeRecord[];
  domains: string[];
  lockedExcluded: number;
  t: Transparency;
}

export async function ask(question: string, opts: { kinds?: Set<RecordKind>; signal?: AbortSignal } = {}): Promise<AskResult> {
  const domains = detectDomains(question);
  const permittedKinds = new Set(domains.flatMap((d) => d.kinds).filter((k) => !opts.kinds || opts.kinds.has(k)));
  const all = await listRecords();
  const lockedExcluded = all.filter((r) => isLocked(r) && permittedKinds.has(r.kind)).length;
  const candidates = all.filter((r): r is LifeRecord => !isLocked(r) && permittedKinds.has(r.kind));

  let hits = keywordRetriever.search(question, candidates, 8).map((h) => h.record);
  // Time-scoped questions: include upcoming items even without keyword overlap.
  if (/\b(today|tomorrow|this week|upcoming|soon|due|prioriti|expir|next)\b/i.test(question)) {
    const horizon = Date.now() + (/\b(expir|month)\b/i.test(question) ? 60 : 14) * DAY;
    const upcoming = candidates
      .filter((r) => r.dueAt && Date.parse(r.dueAt) <= horizon && Date.parse(r.dueAt) >= Date.now() - 2 * DAY)
      .filter((r) => !(r.kind === 'task' && r.data.status === 'done') && !(r.kind === 'bill' && r.data.status === 'paid'))
      .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!));
    hits = [...new Map([...upcoming.slice(0, 8), ...hits].map((r) => [r.id, r])).values()].slice(0, 12);
  }

  const ids = new Set(hits.map((r) => r.id));
  const context = hits.length ? hits.map(contextFor).join('\n') : '(no matching records)';
  const fallback = (): SchemaOutput<'answer'> => ({
    answer: hits.length
      ? `I found ${hits.length} related record${hits.length > 1 ? 's' : ''} in your local data (matched by keywords, no AI used).`
      : 'I could not find anything about that in the records you have shared with Day In Life.',
    statements: hits.slice(0, 8).map((r) => ({ text: contextFor(r).replace(/^\[[^\]]+\]\s*/, ''), type: 'fact' as const, sourceIds: [r.id] })),
    proposedActions: [],
  });

  const out = await runAi({
    op: 'ask',
    schema: 'answer',
    prompt: prompts.answer(question, context),
    dataClasses: hits.length ? hits.map((r) => r.classification) : ['PERSONAL'],
    payloadSummary: `Your question and ${hits.length} minimised record summaries (${[...new Set(hits.map((h) => h.kind))].join(', ') || 'none'})`,
    fallback,
    signal: opts.signal,
  });

  // Validate citations against what we actually provided; uncited "facts" are downgraded.
  const statements = out.data.statements.map((s) => {
    const sourceIds = s.sourceIds.filter((id) => ids.has(id));
    const type = (s.type === 'fact' || s.type === 'extracted') && sourceIds.length === 0 ? ('inference' as const) : s.type;
    return { ...s, sourceIds, type };
  });
  const cited = new Set(statements.flatMap((s) => s.sourceIds));
  return {
    answer: out.data.answer,
    statements,
    actions: out.data.proposedActions.filter((a) => MODEL_PROPOSABLE.has(a.action)),
    sources: hits.filter((r) => cited.has(r.id) || out.t.route === 'deterministic'),
    domains: domains.map((d) => d.label),
    lockedExcluded,
    t: out.t,
  };
}

/** Whether a cloud conversation is allowed right now for these records (for UI affordances). */
export async function chatDecision(classes: LifeRecord['classification'][]) {
  return decide('ask_chat', classes, await policyContext());
}

// ---------------- Daily briefing (deterministic core) ----------------
export interface BriefingItem {
  record: LifeRecord;
  why: string;
  score: number;
  group: 'overdue' | 'today' | 'soon' | 'watch';
}

export function buildBriefing(records: LifeRecord[], now = new Date()): BriefingItem[] {
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const items: BriefingItem[] = [];
  const days = (iso: string) => Math.floor((Date.parse(iso.length === 10 ? `${iso}T00:00:00` : iso) - t0) / DAY);
  const when = (n: number) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} overdue` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
  for (const r of records) {
    if (!r.dueAt) {
      if (r.kind === 'task' && r.data.status === 'open' && r.data.priority === 'high') items.push({ record: r, why: 'High priority task', score: 40, group: 'today' });
      continue;
    }
    const n = days(r.dueAt);
    const g = (n: number): BriefingItem['group'] => (n < 0 ? 'overdue' : n === 0 ? 'today' : n <= 7 ? 'soon' : 'watch');
    switch (r.kind) {
      case 'task':
        if (r.data.status === 'open' && n <= 3) items.push({ record: r, why: `Task due ${when(n)}`, score: 80 - n * 10 + (r.data.priority === 'high' ? 15 : 0), group: g(n) });
        break;
      case 'event':
        if (n >= 0 && n <= 2) items.push({ record: r, why: `${n === 0 ? 'Today' : when(n)} at ${new Date(r.data.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, score: 90 - n * 20, group: g(n) });
        break;
      case 'reminder':
        if (r.data.status === 'scheduled' && n <= 1) items.push({ record: r, why: `Reminder ${when(n)}`, score: 70 - n * 10, group: g(n) });
        break;
      case 'bill':
        if (r.data.status === 'pending' && n <= 10) items.push({ record: r, why: `Bill due ${when(n)}${r.data.amount ? ` · ${r.data.currency ?? ''} ${r.data.amount}` : ''}`, score: 85 - n * 5, group: g(n) });
        break;
      case 'subscription':
        if (r.data.active && n >= 0 && n <= 7) items.push({ record: r, why: `Renews ${when(n)}`, score: 40 - n * 3, group: g(n) });
        break;
      case 'document':
        if (n <= 45) items.push({ record: r, why: n < 0 ? `Expired ${-n} days ago` : `Expires ${when(n)}`, score: 60 - n, group: g(n) });
        break;
      case 'asset':
        if (n <= 30) items.push({ record: r, why: `Warranty/insurance/service ${n < 0 ? 'lapsed' : 'due'} ${when(n)}`, score: 45 - n, group: g(n) });
        break;
      default:
        break;
    }
  }
  return items.sort((a, b) => b.score - a.score);
}

export async function aiBriefing(items: BriefingItem[], signal?: AbortSignal) {
  const top = items.slice(0, 10);
  const ids = new Set(top.map((i) => i.record.id));
  const out = await runAi({
    op: 'daily_briefing',
    schema: 'briefing',
    prompt: prompts.briefing(top.map((i) => `${contextFor(i.record)} — ${i.why}`).join('\n')),
    dataClasses: top.map((i) => i.record.classification),
    payloadSummary: `${top.length} of today's items (titles, dates, amounts)`,
    fallback: () => ({
      headline: top.length ? `${top.length} thing${top.length > 1 ? 's' : ''} need attention: ${top.slice(0, 2).map((i) => i.record.title).join(', ')}${top.length > 2 ? '…' : ''}` : 'A clear day. Nothing is due.',
      priorities: top.slice(0, 5).map((i) => ({ id: i.record.id, why: i.why })),
    }),
    signal,
  });
  return { ...out, data: { ...out.data, priorities: out.data.priorities.filter((p) => ids.has(p.id)) } };
}

export { tokenize };
