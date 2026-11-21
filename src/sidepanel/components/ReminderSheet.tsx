import { useEffect, useState } from 'react';
import { BellPlus } from 'lucide-react';
import { runAi, type Transparency } from '../../ai/engine';
import { prompts } from '../../ai/prompts';
import { deterministicReminder, parseDateExpression, plausibleDate, ymd } from '../../core/deterministic';
import { executeAction } from '../../core/actions';
import { listRecords, isLocked } from '../../data/repository';
import { keywordRetriever } from '../../data/search';
import type { LifeRecord } from '../../shared/types';
import { Banner, errText, fmtDate, Sheet, Spinner, TransparencyBar, useToast } from '../ui';

export interface ResolvedReminder {
  title: string;
  date?: string;
  time: string;
  category: string;
  ambiguous: boolean;
  notes: string[];
  related?: LifeRecord;
  t: Transparency;
}

/** Parses free text into a reminder: on-device model (local-only policy) cross-checked by deterministic rules. */
export async function resolveReminder(text: string, signal?: AbortSignal): Promise<ResolvedReminder> {
  const parse = parseDateExpression(text);
  const det = deterministicReminder(text);
  const out = await runAi({
    op: 'parse_reminder', schema: 'reminder', prompt: prompts.reminder(text), dataClasses: ['PERSONAL'],
    payloadSummary: 'The reminder text you typed', fallback: () => det, signal,
  });
  const notes: string[] = [];
  let ambiguous = parse.ambiguous;
  if (parse.note) notes.push(parse.note);
  let date = plausibleDate(out.data.date, new Date(), 1, 3650);
  if (parse.date && date && parse.date !== date && !parse.relativeTo) {
    ambiguous = true;
    notes.push(`The AI read the date as ${fmtDate(date)}, the date rules read ${fmtDate(parse.date)}. Please confirm.`);
  }
  if (!date && parse.date) date = parse.date;
  const relativeTo = out.data.relativeTo ?? det.relativeTo;
  const offset = out.data.offsetDays ?? det.offsetDays ?? 0;
  let related: LifeRecord | undefined;
  if (relativeTo) {
    const candidates = (await listRecords()).filter((r): r is LifeRecord => !isLocked(r) && !!r.dueAt && ['document', 'asset', 'bill', 'subscription', 'event'].includes(r.kind));
    related = keywordRetriever.search(relativeTo, candidates, 1)[0]?.record;
    if (related?.dueAt) {
      const base = new Date(`${related.dueAt.slice(0, 10)}T00:00:00`);
      date = ymd(new Date(base.getTime() + offset * 86_400_000));
      notes.push(`Based on “${related.title}” (${fmtDate(related.dueAt)}), ${Math.abs(offset)} day${Math.abs(offset) === 1 ? '' : 's'} ${offset < 0 ? 'before' : 'after'}.`);
    } else {
      date = undefined;
      notes.push(`I couldn’t find a record for “${relativeTo}”. Pick the date yourself, or save that document first.`);
    }
    ambiguous = true;
  }
  return {
    title: out.data.title || det.title, date, time: out.data.time ?? parse.time ?? '09:00', category: out.data.category || det.category,
    ambiguous: ambiguous || !date, notes, related, t: out.t,
  };
}

export function ReminderSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const toast = useToast();
  const [r, setR] = useState<ResolvedReminder | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    resolveReminder(text, c.signal).then(
      (res) => {
        setR(res);
        setTitle(res.title);
        setDate(res.date ?? '');
        setTime(res.time);
      },
      (e) => !c.signal.aborted && setErr(errText(e)),
    );
    return () => c.abort();
  }, [text]);

  const save = async () => {
    setSaving(true);
    try {
      const remindAt = new Date(`${date}T${time}:00`).toISOString();
      const res = await executeAction('create_reminder', { title, remindAt, relatedId: r?.related?.id, category: r?.category }, { origin: 'model', confirmed: true });
      toast(res.message);
      onClose();
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="New reminder"
      icon={<BellPlus size={18} />}
      onClose={onClose}
      actions={r && <>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!title.trim() || !date || saving} onClick={() => void save()}>{r.ambiguous ? 'Confirm & create' : 'Create reminder'}</button>
      </>}
    >
      {err && <Banner tone="red">{err}</Banner>}
      {!r && !err && <Spinner label="Understanding your reminder…" />}
      {r && (
        <div className="stack">
          {r.ambiguous && <Banner tone="amber">Please check the date{r.notes.length ? ':' : '.'} {r.notes.join(' ')}</Banner>}
          {!r.ambiguous && r.notes.length > 0 && <Banner>{r.notes.join(' ')}</Banner>}
          <div className="form-grid">
            <label className="field full"><span>Title</span><input className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="field"><span>Date</span><input className="input" type="date" value={date} min={ymd(new Date())} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="field"><span>Time</span><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <div className="faint">Category: {r.category}{r.related ? ` · Linked to ${r.related.title}` : ''} · Chrome will notify you even when the panel is closed.</div>
          <TransparencyBar t={r.t} stored={false} />
        </div>
      )}
    </Sheet>
  );
}
