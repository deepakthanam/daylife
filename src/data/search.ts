/**
 * Lightweight local full-text search over unlocked records. Runs entirely in memory on demand,
 * so no plaintext index of sealed records is ever persisted. The `Retriever` interface lets a
 * later version swap in on-device semantic retrieval without changing callers.
 */
import type { LifeRecord } from '../shared/types';

export interface SearchHit {
  record: LifeRecord;
  score: number;
}
export interface Retriever {
  search(query: string, records: LifeRecord[], limit?: number): SearchHit[];
}

const STOP = new Set(
  'a an and are as at be by did do does for from have i in is it me my of on or our that the this to was what when where which who will with you your'.split(' '),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Text that represents a record for search. Excludes reference numbers / serials (exact match only). */
export function recordText(r: LifeRecord): string {
  const parts: string[] = [r.title, r.kind, ...r.tags];
  const d = r.data as Record<string, unknown>;
  for (const [k, v] of Object.entries(d)) {
    if (k === 'referenceNumber' || k === 'serialNumber') continue;
    if (typeof v === 'string') parts.push(v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const vv of Object.values(v)) if (typeof vv === 'string') parts.push(vv);
    } else if (Array.isArray(v)) for (const vv of v) if (typeof vv === 'string') parts.push(vv);
  }
  return parts.join(' ');
}

const KIND_SYNONYMS: Record<string, LifeRecord['kind'][]> = {
  bill: ['bill', 'subscription'], bills: ['bill', 'subscription'], payment: ['bill'], payments: ['bill'], pay: ['bill'],
  subscription: ['subscription'], subscriptions: ['subscription'], renew: ['subscription', 'document', 'asset'],
  document: ['document'], documents: ['document'], expiring: ['document', 'asset', 'subscription'], expire: ['document'],
  appointment: ['event'], appointments: ['event'], meeting: ['event'], event: ['event'], events: ['event'], schedule: ['event'],
  task: ['task'], tasks: ['task'], todo: ['task'], reminder: ['reminder'], reminders: ['reminder'],
  bought: ['purchase', 'asset'], purchased: ['purchase', 'asset'], purchase: ['purchase', 'asset'], laptop: ['asset', 'purchase'],
  read: ['saved'], article: ['saved'], articles: ['saved'], saved: ['saved'], product: ['saved'], products: ['saved'],
  warranty: ['asset', 'document'], insurance: ['document', 'asset', 'bill'], asset: ['asset'], assets: ['asset'],
};

export const keywordRetriever: Retriever = {
  search(query, records, limit = 8) {
    const q = tokenize(query);
    if (q.length === 0) return [];
    const boostedKinds = new Set(q.flatMap((t) => KIND_SYNONYMS[t] ?? []));
    const hits: SearchHit[] = [];
    for (const record of records) {
      const tokens = tokenize(recordText(record));
      if (tokens.length === 0) continue;
      const set = new Set(tokens);
      let score = 0;
      for (const t of q) {
        if (set.has(t)) score += 3;
        else if (t.length >= 3 && tokens.some((x) => x.startsWith(t) || t.startsWith(x))) score += 1;
      }
      if (tokenize(record.title).some((t) => q.includes(t))) score += 2;
      if (boostedKinds.has(record.kind)) score += 2;
      if (score > 0) hits.push({ record, score });
    }
    return hits.sort((a, b) => b.score - a.score || b.record.updatedAt.localeCompare(a.record.updatedAt)).slice(0, limit);
  },
};
