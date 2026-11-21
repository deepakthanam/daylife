import { useEffect, useMemo, useState } from 'react';
import { BellRing, CalendarDays, CheckCircle2, Circle, Cpu, FileText, Mail, MessageCircle, Plus, Receipt, RefreshCw, Sparkles, Sun, Wallet } from 'lucide-react';
import { useNav } from '../App';
import { useAsync, useRecords, useSettings } from '../hooks';
import { Banner, DueBadge, Empty, errText, fmtDate, money, Spinner, TransparencyBar, useConfirm, useToast } from '../ui';
import { ReminderSheet } from '../components/ReminderSheet';
import { aiBriefing, buildBriefing, type BriefingItem } from '../../core/orchestrator';
import { createRecord, isLocked, updateRecord } from '../../data/repository';
import { loadDemoData } from '../../core/demo';
import { executeAction } from '../../core/actions';
import { runAi, type Transparency } from '../../ai/engine';
import { prompts } from '../../ai/prompts';
import { deterministicEmail, parseDateExpression } from '../../core/deterministic';
import type { LifeRecord } from '../../shared/types';
import type { CalendarEvent, EmailRef, GTask } from '../../integrations/google';
import type { SchemaOutput } from '../../ai/schemas';

const ICON: Record<string, JSX.Element> = {
  task: <CheckCircle2 size={15} />, event: <CalendarDays size={15} />, reminder: <BellRing size={15} />, bill: <Receipt size={15} />,
  subscription: <Wallet size={15} />, document: <FileText size={15} />, asset: <FileText size={15} />,
};

export default function Today() {
  const { records, loading } = useRecords();
  const nav = useNav();
  const unlocked = useMemo(() => records.filter((r): r is LifeRecord => !isLocked(r)), [records]);
  const briefing = useMemo(() => buildBriefing(unlocked), [unlocked]);
  const now = new Date();
  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
  const lockedCount = records.length - unlocked.length;

  return (
    <div>
      <h1 className="page-title">{greeting}</h1>
      <p className="page-sub">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <QuickCapture />
      {!loading && records.length === 0 ? <Welcome /> : (
        <>
          <Briefing items={briefing} />
          {lockedCount > 0 && <div style={{ marginTop: 8 }}><Banner>{lockedCount} private vault record{lockedCount > 1 ? 's are' : ' is'} hidden while the vault is locked.</Banner></div>}
          <Schedule local={unlocked.filter((r): r is Extract<LifeRecord, { kind: 'event' }> => r.kind === 'event')} />
          <Tasks tasks={unlocked.filter((r): r is Extract<LifeRecord, { kind: 'task' }> => r.kind === 'task')} />
          <EmailAlerts />
          <Money bills={unlocked.filter((r): r is Extract<LifeRecord, { kind: 'bill' }> => r.kind === 'bill')} />
        </>
      )}
      <button className="btn block" style={{ marginTop: 16 }} onClick={() => nav.go('ask')}><MessageCircle size={15} /> Ask Day In Life</button>
    </div>
  );
}

function QuickCapture() {
  const [text, setText] = useState('');
  const [reminderText, setReminderText] = useState<string | null>(null);
  const toast = useToast();
  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    const isReminder = /^(remind|reminder|don'?t forget|remember)/i.test(t) || /\b(at \d|before .* expires?)\b/i.test(t);
    if (isReminder) {
      setReminderText(t);
    } else {
      const p = parseDateExpression(t);
      const title = t.replace(p.matched ?? '\u0000', '').replace(/\s+(on|by|due)\s*$/i, '').trim() || t;
      const res = await executeAction('create_task', { title, dueDate: p.date }, { origin: 'user', confirmed: true });
      toast(res.message + (p.date ? ` · due ${fmtDate(p.date)}` : ''));
    }
    setText('');
  };
  return (
    <>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label className="sr-only" htmlFor="qc">Quick capture</label>
        <input id="qc" className="input grow" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Add a task, or “Remind me to…”" />
        <button className="btn primary" aria-label="Add" disabled={!text.trim()}><Plus size={16} /></button>
      </form>
      <div className="faint" style={{ margin: '4px 2px 0' }}>Try: “Remind me to renew my car insurance one week before it expires”</div>
      {reminderText && <ReminderSheet text={reminderText} onClose={() => setReminderText(null)} />}
    </>
  );
}

function Welcome() {
  const nav = useNav();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <Empty icon={<Sun size={22} />} title="Welcome to Day In Life" action={
        <div className="stack" style={{ maxWidth: 280, margin: '0 auto' }}>
          <button className="btn primary block" disabled={busy} onClick={async () => { setBusy(true); await loadDemoData(); toast('Demo data loaded — clearly marked DEMO'); setBusy(false); }}>
            {busy ? <span className="spinner" /> : <Sparkles size={15} />} Explore with demo data
          </button>
          <button className="btn block" onClick={() => nav.go('lab')}><Cpu size={15} /> Enable offline AI</button>
          <button className="btn block" onClick={() => nav.go('settings')}><CalendarDays size={15} /> Connect Calendar or Gmail</button>
        </div>
      }>
        Your private life companion. Everything you add stays on this device unless you turn on sync. Add a task above, save anything from a web page with right-click → <b>Save to Day In Life</b>, or explore with sample data.
      </Empty>
    </div>
  );
}

function Briefing({ items }: { items: BriefingItem[] }) {
  const nav = useNav();
  const toast = useToast();
  const [ai, setAi] = useState<{ headline: string; t: Transparency; why: Map<string, string> } | null>(null);
  const [busy, setBusy] = useState(false);
  const top = items.slice(0, 6);
  const generate = async () => {
    setBusy(true);
    try {
      const r = await aiBriefing(items);
      setAi({ headline: r.data.headline, t: r.t, why: new Map(r.data.priorities.map((p) => [p.id, p.why])) });
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="section-title"><span className="grow">Briefing</span>
        <button className="btn sm ghost" onClick={() => void generate()} disabled={busy || items.length === 0}>{busy ? <span className="spinner" /> : <Sparkles size={13} />} {ai ? 'Refresh' : 'AI summary'}</button>
      </div>
      <div className="card flush">
        {ai && <div style={{ padding: '12px 14px 0' }}><div style={{ fontWeight: 500 }}>{ai.headline}</div></div>}
        {top.length === 0 ? <div style={{ padding: 14 }} className="muted">Nothing urgent. Enjoy your day.</div> : (
          <ul className="list">
            {top.map((i) => (
              <li key={i.record.id} className="item clickable" onClick={() => nav.openRecord(i.record.id)}>
                <div className="ico">{ICON[i.record.kind] ?? <Circle size={15} />}</div>
                <div className="grow">
                  <div className="title">{i.record.title} {i.record.demo && <span className="badge outline">DEMO</span>}</div>
                  <div className="meta">{ai?.why.get(i.record.id) ?? i.why}</div>
                </div>
                <div className="end"><DueBadge iso={i.record.dueAt} /></div>
              </li>
            ))}
          </ul>
        )}
        <div style={{ padding: '0 14px 10px' }}>
          {ai ? <TransparencyBar t={ai.t} stored={false} /> : <div className="faint" style={{ paddingTop: 6 }}>Ranked by built-in rules (due dates, priority). Each item shows why it’s highlighted.</div>}
        </div>
      </div>
    </>
  );
}

function useConnections() {
  return useAsync(async () => (await import('../../integrations/google')).connections(), []);
}

function Schedule({ local }: { local: Extract<LifeRecord, { kind: 'event' }>[] }) {
  const nav = useNav();
  const conns = useConnections();
  const connected = !!conns.data?.calendar;
  const g = useAsync<{ events: CalendarEvent[]; conflicts: number } | null>(async () => {
    if (!connected) return null;
    const m = await import('../../integrations/google');
    const events = await m.fetchUpcomingEvents(2);
    return { events, conflicts: m.findConflicts(events).length };
  }, [connected]);
  const upcoming = local.filter((e) => { const d = Date.parse(e.data.startAt); return d > Date.now() - 3600_000 && d < Date.now() + 2 * 86_400_000; }).sort((a, b) => a.data.startAt.localeCompare(b.data.startAt));
  return (
    <>
      <div className="section-title"><span className="grow">Schedule · next 48h</span>{connected && <button className="icon-btn" aria-label="Refresh calendar" onClick={g.reload}><RefreshCw size={14} /></button>}</div>
      <div className="card flush">
        <ul className="list">
          {upcoming.map((e) => (
            <li key={e.id} className="item clickable" onClick={() => nav.openRecord(e.id)}>
              <div className="ico"><CalendarDays size={15} /></div>
              <div className="grow"><div className="title">{e.title} {e.demo && <span className="badge outline">DEMO</span>}</div><div className="meta">{fmtDate(e.data.startAt, true)}{e.data.location ? ` · ${e.data.location}` : ''}</div></div>
            </li>
          ))}
          {g.data?.events.map((e) => (
            <li key={e.id} className="item">
              <div className="ico"><CalendarDays size={15} /></div>
              <div className="grow"><div className="title">{e.summary}</div><div className="meta">{e.allDay ? fmtDate(e.start) : fmtDate(e.start, true)}{e.location ? ` · ${e.location}` : ''} · Google Calendar</div></div>
              {e.htmlLink && <a className="btn sm ghost" href={e.htmlLink} target="_blank" rel="noreferrer">Open</a>}
            </li>
          ))}
        </ul>
        {g.loading && connected && <div style={{ padding: 12 }}><Spinner label="Loading calendar…" /></div>}
        {g.error ? <div style={{ padding: 12 }}><Banner tone="amber">Calendar: {errText(g.error)}</Banner></div> : null}
        {g.data && g.data.conflicts > 0 && <div style={{ padding: '0 12px 12px' }}><Banner tone="amber">{g.data.conflicts} scheduling conflict{g.data.conflicts > 1 ? 's' : ''} in the next 48 hours.</Banner></div>}
        {upcoming.length === 0 && !g.data?.events.length && !g.loading && (
          <div style={{ padding: 12 }} className="row between"><span className="muted">No events in the next 48 hours.</span>{!connected && <button className="btn sm" onClick={() => nav.go('settings')}>Connect Calendar</button>}</div>
        )}
      </div>
    </>
  );
}

function Tasks({ tasks }: { tasks: Extract<LifeRecord, { kind: 'task' }>[] }) {
  const toast = useToast();
  const confirm = useConfirm();
  const conns = useConnections();
  const gConnected = !!conns.data?.tasks;
  const g = useAsync<GTask[] | null>(async () => (gConnected ? (await import('../../integrations/google')).fetchGoogleTasks() : null), [gConnected]);
  const open = tasks.filter((t) => t.data.status === 'open').sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9')).slice(0, 8);
  const toggle = async (t: (typeof tasks)[number]) => {
    await updateRecord(t, { data: { status: t.data.status === 'open' ? 'done' : 'open' } });
    if (t.data.recurrence !== 'none' && t.data.status === 'open') {
      const base = t.dueAt ? new Date(`${t.dueAt.slice(0, 10)}T00:00:00`) : new Date();
      const next = new Date(base);
      if (t.data.recurrence === 'daily') next.setDate(next.getDate() + 1);
      if (t.data.recurrence === 'weekly') next.setDate(next.getDate() + 7);
      if (t.data.recurrence === 'monthly') next.setMonth(next.getMonth() + 1);
      if (t.data.recurrence === 'yearly') next.setFullYear(next.getFullYear() + 1);
      await createRecord({ kind: 'task', title: t.title, tags: t.tags, demo: t.demo, dueAt: next.toISOString().slice(0, 10), data: { ...t.data, status: 'open' } });
      toast('Done — next occurrence scheduled');
    }
  };
  const pushToGoogle = async (t: (typeof tasks)[number]) => {
    if (!(await confirm({ title: 'Add to Google Tasks?', body: <>“{t.title}” will be created in your Google Tasks default list.</>, confirm: 'Add to Google Tasks' }))) return;
    try {
      await (await import('../../integrations/google')).createGoogleTask(t.title, t.dueAt?.slice(0, 10));
      toast('Added to Google Tasks');
      g.reload();
    } catch (e) {
      toast(errText(e), true);
    }
  };
  return (
    <>
      <div className="section-title">Tasks</div>
      <div className="card flush">
        <ul className="list">
          {open.map((t) => (
            <li key={t.id} className="item">
              <button className="icon-btn" aria-label={`Mark “${t.title}” done`} onClick={() => void toggle(t)}><Circle size={18} /></button>
              <div className="grow"><div className="title">{t.title} {t.demo && <span className="badge outline">DEMO</span>}</div><div className="meta">{[t.data.priority === 'high' && 'High priority', t.data.recurrence !== 'none' && `Repeats ${t.data.recurrence}`, t.data.category].filter(Boolean).join(' · ')}</div></div>
              <div className="end"><DueBadge iso={t.dueAt} />{gConnected && <button className="btn sm ghost" onClick={() => void pushToGoogle(t)}>→ Google</button>}</div>
            </li>
          ))}
          {g.data?.map((t) => (
            <li key={t.id} className="item"><div className="ico"><CheckCircle2 size={15} /></div><div className="grow"><div className="title">{t.title}</div><div className="meta">Google Tasks{t.due ? ` · due ${fmtDate(t.due.slice(0, 10))}` : ''}</div></div></li>
          ))}
        </ul>
        {open.length === 0 && !g.data?.length && <div style={{ padding: 12 }} className="muted">No open tasks.</div>}
      </div>
    </>
  );
}

function EmailAlerts() {
  const nav = useNav();
  const toast = useToast();
  const settings = useSettings();
  const conns = useConnections();
  const connected = !!conns.data?.gmail;
  const [items, setItems] = useState<{ e: EmailRef; c: SchemaOutput<'email'>; t: Transparency }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reminderFor, setReminderFor] = useState<string | null>(null);

  const scan = async () => {
    setBusy(true);
    setErr(null);
    try {
      const emails = await (await import('../../integrations/google')).fetchImportantEmails(10);
      const out: NonNullable<typeof items> = [];
      for (const e of emails) {
        // Email content is CONFIDENTIAL and classify_email is LOCAL_ONLY: on-device or built-in rules, never cloud.
        const r = await runAi({
          op: 'classify_email', schema: 'email', prompt: prompts.email(e.subject, e.from, e.snippet), dataClasses: ['CONFIDENTIAL'],
          payloadSummary: 'Email subject, sender and snippet', fallback: () => deterministicEmail(e.subject, e.from, e.snippet), cacheContent: `${e.id}|${e.snippet}`,
        });
        out.push({ e, c: r.data, t: r.t });
        setItems([...out]);
      }
      setItems(out);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (connected && items === null) void scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const trackBill = async (x: NonNullable<typeof items>[number]) => {
    await createRecord({
      kind: 'bill', title: x.e.subject.slice(0, 120) || 'Bill from email', source: { type: 'gmail', ref: x.e.id }, provenance: { by: x.t.route === 'deterministic' ? 'deterministic' : x.t.route },
      data: { provider: x.e.from.replace(/<.*>/, '').trim().slice(0, 200) || 'Unknown', category: 'other', amount: x.c.amount, currency: x.c.currency, dueDate: x.c.dueDate, status: 'pending', recurrence: 'none' },
    });
    toast('Bill added — open Life → Finance to edit');
  };

  if (!connected) return null;
  const important = items?.filter((x) => x.c.important || x.c.category === 'bill' || x.c.category === 'receipt') ?? [];
  return (
    <>
      <div className="section-title"><span className="grow">Important email</span><button className="icon-btn" aria-label="Rescan Gmail" onClick={() => void scan()} disabled={busy}><RefreshCw size={14} /></button></div>
      <div className="card flush">
        {err && <div style={{ padding: 12 }}><Banner tone="amber">Gmail: {err} <button className="btn sm" onClick={() => nav.go('settings')}>Reconnect</button></Banner></div>}
        <ul className="list">
          {important.map((x) => (
            <li key={x.e.id} className="item">
              <div className="ico"><Mail size={15} /></div>
              <div className="grow">
                <div className="title">{x.e.subject || '(no subject)'}</div>
                <div className="meta">{x.e.from.replace(/<.*>/, '').trim()} · <span className="badge">{x.c.category.replace('_', ' ')}</span>{x.c.dueDate ? ` · due ${fmtDate(x.c.dueDate)}` : ''}{x.c.amount ? ` · ${money(x.c.amount, x.c.currency)}` : ''}</div>
                <div className="row wrap" style={{ marginTop: 6 }}>
                  <a className="btn sm" href={x.e.link} target="_blank" rel="noreferrer">View in Gmail</a>
                  {x.c.category === 'bill' && <button className="btn sm" onClick={() => void trackBill(x)}>Track bill</button>}
                  <button className="btn sm ghost" onClick={() => setReminderFor(`Remind me to follow up on: ${x.e.subject}${x.c.dueDate ? ` on ${x.c.dueDate}` : ' tomorrow'}`)}>Remind me</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {busy && <div style={{ padding: 12 }}><Spinner label={`Classifying on-device${items ? ` (${items.length})` : ''}…`} /></div>}
        {!busy && items && important.length === 0 && <div style={{ padding: 12 }} className="muted">No bills, receipts or important messages in the last 3 weeks.</div>}
        <div style={{ padding: '0 14px 10px' }} className="faint">Only subject, sender and Gmail’s short snippet are read{settings.cloudAiEnabled ? '; email is never sent to cloud AI' : ''}. Classified {items?.[0]?.t.route === 'on_device' ? 'on-device' : 'with built-in rules'}.</div>
      </div>
      {reminderFor && <ReminderSheet text={reminderFor} onClose={() => setReminderFor(null)} />}
    </>
  );
}

function Money({ bills }: { bills: Extract<LifeRecord, { kind: 'bill' }>[] }) {
  const nav = useNav();
  const due = bills.filter((b) => b.data.status === 'pending').sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9')).slice(0, 4);
  if (due.length === 0) return null;
  return (
    <>
      <div className="section-title"><span className="grow">Bills to pay</span><button className="btn sm ghost" onClick={() => nav.go('life', 'finance')}>All bills</button></div>
      <div className="card flush">
        <ul className="list">
          {due.map((b) => (
            <li key={b.id} className="item clickable" onClick={() => nav.openRecord(b.id)}>
              <div className="ico"><Receipt size={15} /></div>
              <div className="grow"><div className="title">{b.data.provider} {b.demo && <span className="badge outline">DEMO</span>}</div><div className="meta">{b.title}</div></div>
              <div className="end"><b>{money(b.data.amount, b.data.currency)}</b><DueBadge iso={b.dueAt} /></div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
