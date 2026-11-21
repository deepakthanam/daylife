import { useState } from 'react';
import { BellRing, CalendarDays, CheckCircle2, Circle, Plus, Target } from 'lucide-react';
import { useNav } from '../../App';
import { useUnlocked } from '../../hooks';
import { DueBadge, Empty, errText, fmtDate, Sheet, useToast } from '../../ui';
import { ReminderSheet } from '../../components/ReminderSheet';
import { createRecord, updateRecord } from '../../../data/repository';

export default function MyDay() {
  const nav = useNav();
  const toast = useToast();
  const { records: tasks } = useUnlocked('task');
  const { records: reminders } = useUnlocked('reminder');
  const { records: events } = useUnlocked('event');
  const { records: goals } = useUnlocked('goal');
  const [show, setShow] = useState<'open' | 'done'>('open');
  const [rem, setRem] = useState(false);
  const [ev, setEv] = useState(false);
  const [goal, setGoal] = useState(false);
  const list = tasks.filter((t) => t.data.status === show).sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const upcomingRem = reminders.filter((r) => r.data.status === 'scheduled').sort((a, b) => a.data.remindAt.localeCompare(b.data.remindAt));
  const upcomingEv = events.filter((e) => Date.parse(e.data.startAt) > Date.now() - 3600_000).sort((a, b) => a.data.startAt.localeCompare(b.data.startAt));

  return (
    <div>
      <div className="section-title"><span className="grow">Tasks</span><div className="seg"><button aria-pressed={show === 'open'} onClick={() => setShow('open')}>Open</button><button aria-pressed={show === 'done'} onClick={() => setShow('done')}>Done</button></div></div>
      <div className="card flush">
        {list.length === 0 ? <div style={{ padding: 12 }} className="muted">No {show} tasks.</div> : (
          <ul className="list">{list.map((t) => (
            <li key={t.id} className="item">
              <button className="icon-btn" aria-label={t.data.status === 'open' ? 'Mark done' : 'Reopen'} onClick={() => void updateRecord(t, { data: { status: t.data.status === 'open' ? 'done' : 'open' } })}>{t.data.status === 'done' ? <CheckCircle2 size={18} color="var(--green)" /> : <Circle size={18} />}</button>
              <div className="grow" style={{ cursor: 'pointer' }} onClick={() => nav.openRecord(t.id)}><div className="title" style={{ textDecoration: t.data.status === 'done' ? 'line-through' : undefined }}>{t.title}</div><div className="meta">{[t.data.priority !== 'normal' && t.data.priority, t.data.category, t.data.recurrence !== 'none' && t.data.recurrence].filter(Boolean).join(' · ')}</div></div>
              <div className="end"><DueBadge iso={t.dueAt} /></div>
            </li>
          ))}</ul>
        )}
      </div>

      <div className="section-title"><span className="grow">Reminders</span><button className="btn sm ghost" onClick={() => setRem(true)}><Plus size={13} /> New</button></div>
      <div className="card flush">
        {upcomingRem.length === 0 ? <div style={{ padding: 12 }} className="muted">No upcoming reminders.</div> : (
          <ul className="list">{upcomingRem.map((r) => (
            <li key={r.id} className="item clickable" onClick={() => nav.openRecord(r.id)}><div className="ico"><BellRing size={15} /></div><div className="grow"><div className="title">{r.title}</div><div className="meta">{fmtDate(r.data.remindAt, true)}</div></div></li>
          ))}</ul>
        )}
      </div>

      <div className="section-title"><span className="grow">Events</span><button className="btn sm ghost" onClick={() => setEv(true)}><Plus size={13} /> New</button></div>
      <div className="card flush">
        {upcomingEv.length === 0 ? <div style={{ padding: 12 }} className="muted">No upcoming events saved locally.</div> : (
          <ul className="list">{upcomingEv.map((e) => (
            <li key={e.id} className="item clickable" onClick={() => nav.openRecord(e.id)}><div className="ico"><CalendarDays size={15} /></div><div className="grow"><div className="title">{e.title}</div><div className="meta">{fmtDate(e.data.startAt, true)}{e.data.location ? ` · ${e.data.location}` : ''}</div></div></li>
          ))}</ul>
        )}
      </div>

      <div className="section-title"><span className="grow">Goals</span><button className="btn sm ghost" onClick={() => setGoal(true)}><Plus size={13} /> New</button></div>
      <div className="card flush">
        {goals.length === 0 ? <Empty icon={<Target size={20} />} title="No goals yet" /> : (
          <ul className="list">{goals.map((g) => (
            <li key={g.id} className="item"><div className="grow"><div className="title">{g.title}</div><div className="progress" style={{ marginTop: 6 }}><div style={{ width: `${g.data.progress}%`, background: 'var(--green)' }} /></div></div>
              <div className="end"><span className="faint">{g.data.progress}%</span><button className="btn sm ghost" onClick={() => void updateRecord(g, { data: { progress: Math.min(100, g.data.progress + 10) } })}>+10%</button></div></li>
          ))}</ul>
        )}
      </div>

      {rem && <ReminderSheet text="Remind me tomorrow at 9am" onClose={() => setRem(false)} />}
      {ev && <SimpleForm title="New event" fields={['Title', 'Date', 'Time', 'Location']} onClose={() => setEv(false)} onSave={async (v) => {
        const start = new Date(`${v.Date}T${v.Time || '09:00'}:00`);
        await createRecord({ kind: 'event', title: v.Title!, data: { startAt: start.toISOString(), endAt: new Date(start.getTime() + 3600_000).toISOString(), location: v.Location || undefined } });
        toast('Event saved');
      }} />}
      {goal && <SimpleForm title="New goal" fields={['Title', 'Target']} onClose={() => setGoal(false)} onSave={async (v) => { await createRecord({ kind: 'goal', title: v.Title!, data: { target: v.Target || undefined, progress: 0 } }); toast('Goal added'); }} />}
    </div>
  );
}

function SimpleForm({ title, fields, onClose, onSave }: { title: string; fields: string[]; onClose: () => void; onSave: (v: Record<string, string>) => Promise<void> }) {
  const toast = useToast();
  const [v, setV] = useState<Record<string, string>>({});
  const type = (f: string) => (f === 'Date' ? 'date' : f === 'Time' ? 'time' : 'text');
  const ok = !!v.Title?.trim() && (!fields.includes('Date') || !!v.Date);
  return (
    <Sheet title={title} onClose={onClose} actions={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={async () => { try { await onSave(v); onClose(); } catch (e) { toast(errText(e), true); } }}>Save</button></>}>
      <div className="form-grid">{fields.map((f) => <label key={f} className={`field ${f === 'Title' || f === 'Location' || f === 'Target' ? 'full' : ''}`}><span>{f}</span><input className="input" type={type(f)} value={v[f] ?? ''} onChange={(e) => setV({ ...v, [f]: e.target.value })} /></label>)}</div>
    </Sheet>
  );
}
