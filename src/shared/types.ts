import { z } from 'zod';

/** Information classification. Ordered from least to most sensitive. */
export const DataClass = {
  PUBLIC: 'PUBLIC',
  PERSONAL: 'PERSONAL',
  CONFIDENTIAL: 'CONFIDENTIAL',
  HIGHLY_SENSITIVE: 'HIGHLY_SENSITIVE',
} as const;
export type DataClass = (typeof DataClass)[keyof typeof DataClass];
export const DATA_CLASS_ORDER: DataClass[] = ['PUBLIC', 'PERSONAL', 'CONFIDENTIAL', 'HIGHLY_SENSITIVE'];
export const zDataClass = z.enum(['PUBLIC', 'PERSONAL', 'CONFIDENTIAL', 'HIGHLY_SENSITIVE']);

export const SCHEMA_VERSION = 1;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/, 'ISO date expected');
const money = z.number().finite().nonnegative().max(1e12);
const currency = z.string().regex(/^[A-Z]{3}$/).optional();
const shortText = (max = 300) => z.string().max(max);

export const zSource = z.object({
  type: z.enum(['manual', 'capture', 'gmail', 'calendar', 'tasks', 'drive', 'demo', 'ai']),
  ref: shortText(500).optional(), // e.g. Gmail message id, Calendar event id
  url: z.string().url().max(2000).optional(),
  capturedAt: isoDate.optional(),
});
export type Source = z.infer<typeof zSource>;

export const zProvenance = z.object({
  /** Who produced the field values: the user, deterministic code, or a model (and where). */
  by: z.enum(['user', 'deterministic', 'on_device', 'in_cloud', 'import']),
  confidence: z.number().min(0).max(1).optional(),
});

const recurrence = z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']);

export const zTaskData = z.object({
  status: z.enum(['open', 'done']),
  priority: z.enum(['low', 'normal', 'high']),
  notes: shortText(4000).optional(),
  recurrence: recurrence.default('none'),
  category: shortText(60).optional(),
});
export const zReminderData = z.object({
  remindAt: isoDate,
  status: z.enum(['scheduled', 'fired', 'dismissed']),
  notes: shortText(2000).optional(),
});
export const zEventData = z.object({
  startAt: isoDate,
  endAt: isoDate.optional(),
  location: shortText(300).optional(),
  notes: shortText(2000).optional(),
});
export const DOC_CATEGORIES = [
  'identity', 'financial', 'health', 'property', 'vehicle', 'insurance', 'receipts',
  'education', 'career', 'travel', 'personal', 'other',
] as const;
export const zDocumentData = z.object({
  category: z.enum(DOC_CATEGORIES),
  docType: shortText(80),
  issuer: shortText(200).optional(),
  owner: shortText(200).optional(),
  issueDate: isoDate.optional(),
  expiryDate: isoDate.optional(),
  referenceNumber: shortText(120).optional(),
  amount: money.optional(),
  currency,
  notes: shortText(8000).optional(),
  file: z
    .object({ blobId: z.string().max(64), name: shortText(255), mime: shortText(100), size: z.number().int().nonnegative() })
    .optional(),
});
export const BILL_CATEGORIES = [
  'electricity', 'water', 'internet', 'mobile', 'credit_card', 'loan', 'insurance', 'streaming', 'membership', 'other',
] as const;
export const zBillData = z.object({
  provider: shortText(200),
  category: z.enum(BILL_CATEGORIES),
  amount: money.optional(),
  currency,
  dueDate: isoDate.optional(),
  status: z.enum(['pending', 'paid']),
  recurrence: recurrence.default('monthly'),
  paymentUrl: z.string().url().max(2000).optional(),
  paidOn: isoDate.optional(),
});
export const zSubscriptionData = z.object({
  provider: shortText(200),
  category: z.enum(BILL_CATEGORIES),
  amount: money.optional(),
  currency,
  cycle: z.enum(['weekly', 'monthly', 'yearly']),
  nextRenewal: isoDate.optional(),
  active: z.boolean().default(true),
});
export const ASSET_CATEGORIES = ['vehicle', 'electronics', 'appliance', 'property', 'furniture', 'equipment', 'other'] as const;
export const zAssetData = z.object({
  category: z.enum(ASSET_CATEGORIES),
  make: shortText(120).optional(),
  model: shortText(120).optional(),
  purchaseDate: isoDate.optional(),
  price: money.optional(),
  currency,
  serialNumber: shortText(120).optional(),
  warrantyUntil: isoDate.optional(),
  insuranceUntil: isoDate.optional(),
  serviceHistory: z.array(z.object({ date: isoDate, note: shortText(500) })).max(200).default([]),
  nextServiceDue: isoDate.optional(),
});
export const zPurchaseData = z.object({
  merchant: shortText(200).optional(),
  amount: money.optional(),
  currency,
  date: isoDate.optional(),
  orderRef: shortText(120).optional(),
});
export const zProduct = z.object({
  name: shortText(300),
  brand: shortText(120).optional(),
  price: money.optional(),
  currency,
  merchant: shortText(200).optional(),
  specs: z.array(shortText(200)).max(30).default([]),
  warranty: shortText(200).optional(),
  delivery: shortText(200).optional(),
});
export const zSavedData = z.object({
  subtype: z.enum(['article', 'product', 'news', 'learning', 'text', 'link']),
  url: z.string().url().max(2000).optional(),
  excerpt: shortText(6000).optional(),
  summary: shortText(3000).optional(),
  product: zProduct.optional(),
  status: z.enum(['unread', 'read', 'shortlisted', 'decided', 'archived']).default('unread'),
  topic: shortText(80).optional(),
});
export const zNoteData = z.object({ text: shortText(20000) });
export const zGoalData = z.object({ target: shortText(300).optional(), progress: z.number().min(0).max(100).default(0) });

const base = {
  id: z.string().min(8).max(64),
  title: shortText(300),
  classification: zDataClass,
  createdAt: isoDate,
  updatedAt: isoDate,
  /** Monotonic per-record version for optimistic conflict detection during sync. */
  version: z.number().int().nonnegative(),
  schemaVersion: z.literal(SCHEMA_VERSION),
  source: zSource,
  provenance: zProvenance,
  tags: z.array(shortText(40)).max(30).default([]),
  /** Date that drives Today/Insights ordering (due date, expiry, event start). Plain so it works while locked. */
  dueAt: isoDate.optional(),
  demo: z.boolean().optional(),
  /** Per-record override of the category sync setting (undefined = follow category). */
  syncEnabled: z.boolean().optional(),
};

export const zLifeRecord = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('task'), data: zTaskData }),
  z.object({ ...base, kind: z.literal('reminder'), data: zReminderData }),
  z.object({ ...base, kind: z.literal('event'), data: zEventData }),
  z.object({ ...base, kind: z.literal('document'), data: zDocumentData }),
  z.object({ ...base, kind: z.literal('bill'), data: zBillData }),
  z.object({ ...base, kind: z.literal('subscription'), data: zSubscriptionData }),
  z.object({ ...base, kind: z.literal('asset'), data: zAssetData }),
  z.object({ ...base, kind: z.literal('purchase'), data: zPurchaseData }),
  z.object({ ...base, kind: z.literal('saved'), data: zSavedData }),
  z.object({ ...base, kind: z.literal('note'), data: zNoteData }),
  z.object({ ...base, kind: z.literal('goal'), data: zGoalData }),
]);
export type LifeRecord = z.infer<typeof zLifeRecord>;
export type RecordKind = LifeRecord['kind'];
export type RecordOf<K extends RecordKind> = Extract<LifeRecord, { kind: K }>;
export type DataOf<K extends RecordKind> = RecordOf<K>['data'];

/** Default classification by kind; individual records may be raised (never silently lowered). */
export const DEFAULT_CLASS: Record<RecordKind, DataClass> = {
  task: 'PERSONAL',
  reminder: 'PERSONAL',
  event: 'PERSONAL',
  document: 'CONFIDENTIAL',
  bill: 'CONFIDENTIAL',
  subscription: 'PERSONAL',
  asset: 'PERSONAL',
  purchase: 'CONFIDENTIAL',
  saved: 'PUBLIC',
  note: 'PERSONAL',
  goal: 'PERSONAL',
};
/** Document categories that are always HIGHLY_SENSITIVE. */
export const HIGHLY_SENSITIVE_DOC_CATEGORIES = new Set(['identity', 'health', 'financial']);

export const RELATION_TYPES = [
  'document_of_asset', 'bill_of_subscription', 'purchase_created_asset', 'reminder_for', 'event_with_person',
  'email_references', 'insurance_of_asset', 'warranty_of_asset', 'resource_for_goal', 'related',
] as const;
export const zRelation = z.object({
  id: z.string().min(8).max(140),
  from: z.string().min(8).max(64),
  to: z.string().min(8).max(64),
  type: z.enum(RELATION_TYPES),
  createdAt: isoDate,
});
export type Relation = z.infer<typeof zRelation>;

export interface AuditEvent {
  id: string;
  at: string;
  /** Short machine-readable category. Never contains prompt text or record content. */
  type:
    | 'ai.inference' | 'ai.blocked' | 'ai.consent' | 'capture' | 'record.create' | 'record.update' | 'record.delete'
    | 'vault.unlock' | 'vault.lock' | 'vault.setup' | 'sync' | 'integration.connect' | 'integration.disconnect'
    | 'data.export' | 'data.delete' | 'action.execute' | 'action.declined' | 'settings';
  detail: Record<string, string | number | boolean | null>;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  /** Master switch. When false, no request ever leaves the device for AI processing. */
  cloudAiEnabled: boolean;
  /** Ask every time before CONFIDENTIAL data is sent to cloud AI (cannot be disabled for CONFIDENTIAL). */
  cloudSyncEnabled: boolean;
  syncCategories: Record<RecordKind, boolean>;
  vaultAutoLockMinutes: number;
  demoMode: boolean;
  onboardingDone: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  cloudAiEnabled: true,
  cloudSyncEnabled: false,
  syncCategories: {
    task: true, reminder: true, event: true, document: false, bill: true, subscription: true,
    asset: true, purchase: true, saved: true, note: true, goal: true,
  },
  vaultAutoLockMinutes: 5,
  demoMode: false,
  onboardingDone: false,
};
