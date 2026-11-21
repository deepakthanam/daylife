/**
 * Deterministic action registry. Models may only *propose* actions by name; the registry validates
 * parameters independently and consequential actions execute only with `confirmed: true`, which UI
 * code sets after an explicit user click. Untrusted content can never reach `execute` directly.
 */
import { z } from 'zod';
import { createRecord, audit, deleteRecord, getRecord, isLocked } from '../data/repository';
import { plausibleDate } from './deterministic';
import type { LifeRecord } from '../shared/types';

export interface ActionContext {
  confirmed: boolean;
  /** Where the proposal came from; model-originated proposals always need confirmation. */
  origin: 'user' | 'model' | 'capture';
}

interface ActionDef<P extends z.ZodTypeAny> {
  label: string;
  params: P;
  /** Consequential: always requires explicit confirmation regardless of origin. */
  consequential: boolean;
  external: boolean;
  run: (p: z.infer<P>) => Promise<{ message: string; record?: LifeRecord }>;
}

const future = z.string().refine((s) => !Number.isNaN(Date.parse(s)) && Date.parse(s) > Date.now() - 60_000, 'Must be a future time');
const day = z.string().refine((s) => plausibleDate(s) !== undefined, 'Not a valid date');

export async function scheduleReminderAlarm(rec: LifeRecord): Promise<void> {
  if (rec.kind !== 'reminder' || typeof chrome === 'undefined' || !chrome.alarms) return;
  const when = Date.parse(rec.data.remindAt);
  if (when > Date.now()) await chrome.alarms.create(`rem:${rec.id}`, { when });
}

const def = <P extends z.ZodTypeAny>(d: ActionDef<P>) => d;

export const ACTIONS = {
  create_task: def({
    label: 'Create task',
    consequential: false,
    external: false,
    params: z.object({ title: z.string().trim().min(1).max(200), dueDate: day.optional(), priority: z.enum(['low', 'normal', 'high']).default('normal'), category: z.string().max(60).optional() }),
    run: async (p) => {
      const record = await createRecord({ kind: 'task', title: p.title, dueAt: p.dueDate, data: { status: 'open', priority: p.priority, recurrence: 'none', category: p.category } });
      return { message: `Task “${p.title}” created`, record };
    },
  }),
  create_reminder: def({
    label: 'Create reminder',
    consequential: false,
    external: false,
    params: z.object({ title: z.string().trim().min(1).max(200), remindAt: future, relatedId: z.string().max(64).optional(), category: z.string().max(40).optional() }),
    run: async (p) => {
      const record = await createRecord({ kind: 'reminder', title: p.title, tags: p.category ? [p.category] : [], data: { remindAt: new Date(p.remindAt).toISOString(), status: 'scheduled' } });
      await scheduleReminderAlarm(record);
      if (p.relatedId) {
        const { link } = await import('../data/repository');
        await link(record.id, p.relatedId, 'reminder_for');
      }
      return { message: `Reminder set for ${new Date(p.remindAt).toLocaleString()}`, record };
    },
  }),
  open_payment_page: def({
    label: 'Open payment provider',
    consequential: true,
    external: true,
    params: z.object({ url: z.string().url().refine((u) => new URL(u).protocol === 'https:', 'Only https payment pages') }),
    run: async (p) => {
      await chrome.tabs.create({ url: p.url });
      return { message: 'Opened the payment provider in a new tab. Day In Life never makes payments.' };
    },
  }),
  delete_record: def({
    label: 'Delete record',
    consequential: true,
    external: false,
    params: z.object({ id: z.string().min(8).max(64) }),
    run: async (p) => {
      const r = await getRecord(p.id);
      if (!r) throw new Error('Record not found');
      await deleteRecord(p.id);
      return { message: `Deleted ${isLocked(r) ? 'locked record' : `“${r.title}”`}` };
    },
  }),
} as const;

export type ActionName = keyof typeof ACTIONS;
export const MODEL_PROPOSABLE: ReadonlySet<ActionName> = new Set(['create_task', 'create_reminder']);

export class ActionRejectedError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'ActionRejectedError';
  }
}

export async function executeAction(name: string, rawParams: unknown, ctx: ActionContext): Promise<{ message: string; record?: LifeRecord }> {
  if (!Object.hasOwn(ACTIONS, name)) throw new ActionRejectedError(`Unknown action "${name}"`);
  const action = ACTIONS[name as ActionName];
  if (ctx.origin === 'model' && !MODEL_PROPOSABLE.has(name as ActionName)) throw new ActionRejectedError(`The assistant may not propose "${name}"`);
  if ((action.consequential || ctx.origin !== 'user') && !ctx.confirmed) throw new ActionRejectedError('This action needs your confirmation');
  const parsed = action.params.safeParse(rawParams);
  if (!parsed.success) throw new ActionRejectedError(`Invalid parameters: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await (action.run as (p: any) => Promise<{ message: string; record?: LifeRecord }>)(parsed.data);
  await audit('action.execute', { action: name, origin: ctx.origin, external: action.external });
  return result;
}
