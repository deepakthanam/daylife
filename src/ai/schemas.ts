/**
 * Structured output contracts. Each task has:
 *  - `json`: a plain JSON Schema passed to the on-device model as `responseConstraint` and to the cloud
 *    model as `responseJsonSchema` (same contract on both paths), and
 *  - `zod`: the runtime validator every response must pass before the app uses it.
 * Optional fields are omitted from `required` rather than made nullable; validators also accept null.
 */
import { z } from 'zod';
import { BILL_CATEGORIES, DOC_CATEGORIES } from '../shared/types';

type JsonSchema = Record<string, unknown>;
const str = (maxLength = 300, extra: JsonSchema = {}): JsonSchema => ({ type: 'string', maxLength, ...extra });
const num: JsonSchema = { type: 'number' };
const en = (values: readonly string[]): JsonSchema => ({ type: 'string', enum: [...values] });
const arr = (items: JsonSchema, maxItems = 10): JsonSchema => ({ type: 'array', items, maxItems });
const obj = (properties: Record<string, JsonSchema>, required: string[]): JsonSchema => ({ type: 'object', properties, required, additionalProperties: false });

const opt = <T extends z.ZodTypeAny>(t: T) => t.nullish().transform((v) => v ?? undefined);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optDay = opt(z.string()).transform((v) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10))) ? v.slice(0, 10) : undefined));
const optAmount = opt(z.union([z.number(), z.string()])).transform((v) => {
  if (v === undefined) return undefined;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : undefined;
});
const optCurrency = opt(z.string()).transform((v) => (v && /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : undefined));

export const CAPTURE_CATEGORIES = ['article', 'product', 'invoice', 'event', 'learning', 'news', 'document', 'reminder', 'other'] as const;
export const SCAM_TYPES = ['none', 'phishing', 'impersonation', 'payment_fraud', 'prize_scam', 'delivery_scam', 'tech_support', 'romance_or_family', 'investment', 'other'] as const;
export const EMAIL_CATEGORIES = ['bill', 'receipt', 'delivery', 'appointment', 'reply_needed', 'warranty', 'newsletter', 'personal', 'other'] as const;

export const schemas = {
  reminder: {
    json: obj(
      {
        title: str(120),
        date: str(10, { description: 'YYYY-MM-DD, resolved against today' }),
        time: str(5, { description: '24h HH:MM' }),
        category: en(['personal', 'finance', 'health', 'vehicle', 'home', 'work', 'family', 'travel', 'shopping', 'other']),
        relativeTo: str(80, { description: 'If the date depends on another date not given (e.g. "before it expires"), name it' }),
        offsetDays: { type: 'integer', description: 'Days before (negative) or after the relativeTo date' },
      },
      ['title', 'category'],
    ),
    zod: z.object({
      title: z.string().min(1).max(120),
      date: optDay,
      time: opt(z.string()).transform((v) => (v && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined)),
      category: z.string().max(20),
      relativeTo: opt(z.string().max(80)),
      offsetDays: opt(z.number().int().min(-3650).max(3650)),
    }),
  },
  invoice: {
    json: obj(
      {
        issuer: str(200), invoiceNumber: str(80), issueDate: str(10), dueDate: str(10), totalAmount: num,
        currency: str(3, { description: 'ISO 4217 code' }), category: en(BILL_CATEGORIES), isRecurring: { type: 'boolean' },
        description: str(200),
      },
      ['issuer', 'category'],
    ),
    zod: z.object({
      issuer: z.string().min(1).max(200),
      invoiceNumber: opt(z.string().max(80)),
      issueDate: optDay,
      dueDate: optDay,
      totalAmount: optAmount,
      currency: optCurrency,
      category: z.enum(BILL_CATEGORIES).catch('other'),
      isRecurring: opt(z.boolean()),
      description: opt(z.string().max(200)),
    }),
  },
  capture: {
    json: obj(
      { category: en(CAPTURE_CATEGORIES), title: str(120), summary: str(400), tags: arr(str(30), 5), date: str(10) },
      ['category', 'title', 'summary'],
    ),
    zod: z.object({
      category: z.enum(CAPTURE_CATEGORIES).catch('other'),
      title: z.string().min(1).max(120),
      summary: z.string().max(400),
      tags: opt(z.array(z.string().max(30)).max(5)).transform((v) => v ?? []),
      date: optDay,
    }),
  },
  risk: {
    json: obj(
      {
        riskLevel: en(['low', 'medium', 'high']), scamType: en(SCAM_TYPES),
        reasons: arr(str(200), 5), recommendedAction: str(300),
      },
      ['riskLevel', 'scamType', 'reasons', 'recommendedAction'],
    ),
    zod: z.object({
      riskLevel: z.enum(['low', 'medium', 'high']),
      scamType: z.enum(SCAM_TYPES).catch('other'),
      reasons: z.array(z.string().max(200)).max(5),
      recommendedAction: z.string().max(300),
    }),
  },
  product: {
    json: obj(
      { name: str(300), brand: str(120), price: num, currency: str(3), merchant: str(200), specs: arr(str(150), 12), warranty: str(200), delivery: str(200) },
      ['name'],
    ),
    zod: z.object({
      name: z.string().min(1).max(300),
      brand: opt(z.string().max(120)),
      price: optAmount,
      currency: optCurrency,
      merchant: opt(z.string().max(200)),
      specs: opt(z.array(z.string().max(150)).max(12)).transform((v) => v ?? []),
      warranty: opt(z.string().max(200)),
      delivery: opt(z.string().max(200)),
    }),
  },
  document: {
    json: obj(
      {
        docType: str(80), category: en(DOC_CATEGORIES), issuer: str(200), owner: str(200), issueDate: str(10),
        expiryDate: str(10), referenceNumber: str(120), amount: num, currency: str(3),
      },
      ['docType', 'category'],
    ),
    zod: z.object({
      docType: z.string().min(1).max(80),
      category: z.enum(DOC_CATEGORIES).catch('other'),
      issuer: opt(z.string().max(200)),
      owner: opt(z.string().max(200)),
      issueDate: optDay,
      expiryDate: optDay,
      referenceNumber: opt(z.string().max(120)),
      amount: optAmount,
      currency: optCurrency,
    }),
  },
  summary: {
    json: obj({ summary: str(800), keyPoints: arr(str(200), 6) }, ['summary', 'keyPoints']),
    zod: z.object({ summary: z.string().min(1).max(800), keyPoints: z.array(z.string().max(200)).max(6) }),
  },
  answer: {
    json: obj(
      {
        answer: str(1200),
        statements: arr(
          obj({ text: str(300), type: en(['fact', 'extracted', 'inference', 'recommendation']), sourceIds: arr(str(64), 5) }, ['text', 'type', 'sourceIds']),
          8,
        ),
        proposedActions: arr(obj({ action: en(['create_task', 'create_reminder']), title: str(120), date: str(10) }, ['action', 'title']), 3),
      },
      ['answer', 'statements'],
    ),
    zod: z.object({
      answer: z.string().min(1).max(1200),
      statements: z.array(z.object({ text: z.string().max(300), type: z.enum(['fact', 'extracted', 'inference', 'recommendation']), sourceIds: z.array(z.string().max(64)).max(5) })).max(8),
      proposedActions: opt(z.array(z.object({ action: z.enum(['create_task', 'create_reminder']), title: z.string().min(1).max(120), date: optDay })).max(3)).transform((v) => v ?? []),
    }),
  },
  briefing: {
    json: obj({ headline: str(200), priorities: arr(obj({ id: str(64), why: str(160) }, ['id', 'why']), 5) }, ['headline', 'priorities']),
    zod: z.object({ headline: z.string().min(1).max(200), priorities: z.array(z.object({ id: z.string().max(64), why: z.string().max(160) })).max(5) }),
  },
  email: {
    json: obj(
      { category: en(EMAIL_CATEGORIES), important: { type: 'boolean' }, dueDate: str(10), amount: num, currency: str(3), summary: str(200) },
      ['category', 'important', 'summary'],
    ),
    zod: z.object({
      category: z.enum(EMAIL_CATEGORIES).catch('other'),
      important: z.boolean(),
      dueDate: optDay,
      amount: optAmount,
      currency: optCurrency,
      summary: z.string().max(200),
    }),
  },
  labCheck: {
    json: obj({ sentiment: en(['positive', 'neutral', 'negative']), topic: str(40) }, ['sentiment', 'topic']),
    zod: z.object({ sentiment: z.enum(['positive', 'neutral', 'negative']), topic: z.string().max(40) }),
  },
} as const;

export type SchemaName = keyof typeof schemas;
export type SchemaOutput<N extends SchemaName> = z.infer<(typeof schemas)[N]['zod']>;
export { isoDay };
