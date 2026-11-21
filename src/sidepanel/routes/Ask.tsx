import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Cloud, Lock, MessageCircle, Sparkles } from 'lucide-react';
import { useNav } from '../App';
import { Banner, errText, Switch, TransparencyBar, useConfirm, useToast } from '../ui';
import { ask, contextFor, type AskResult } from '../../core/orchestrator';
import { openCloudChat, type ChatHandle, type Transparency } from '../../ai/engine';
import { executeAction } from '../../core/actions';
import { listRecords, isLocked } from '../../data/repository';
import { getFlags } from '../../firebase/remote-config';
import type { LifeRecord, RecordKind } from '../../shared/types';
import { fmtDate } from '../ui';

const SOURCE_GROUPS: { id: string; label: string; kinds: RecordKind[] }[] = [
  { id: 'day', label: 'Tasks & events', kinds: ['task', 'reminder', 'event', 'goal'] },
  { id: 'money', label: 'Bills & subscriptions', kinds: ['bill', 'subscription', 'purchase'] },
  { id: 'docs', label: 'Documents', kinds: ['document'] },
  { id: 'assets', label: 'Assets', kinds: ['asset'] },
  { id: 'saved', label: 'Saved & notes', kinds: ['saved', 'note'] },
];
const SUGGESTIONS = ['What should I prioritise today?', 'Which bills are due this week?', 'Which documents are expiring soon?', 'What was the laptop I purchased?', 'Where did I save my tenancy agreement?', 'What did I save to read later?'];

type Msg = { role: 'user'; text: string } | { role: 'bot'; result: AskResult } | { role: 'chat'; text: string; t: Transparency } | { role: 'error'; text: string };

const TYPE_TONE = { fact: 'green', extracted: 'blue', inference: 'amber', recommendation: 'burgundy' } as const;

export default function Ask() {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [groups, setGroups] = useState<Set<string>>(new Set(SOURCE_GROUPS.map((g) => g.id)));
  const [chatMode, setChatMode] = useState(false);
  const chat = useRef<ChatHandle | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Block body on purpose: newer Chrome returns a Promise from scrollIntoView(), and an effect must
  // return only a cleanup function (returning the Promise crashed the panel on navigation).
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, busy]);
  useEffect(() => {
    if (nav.pendingQuestion) {
      void send(nav.pendingQuestion);
      nav.consumeQuestion();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.pendingQuestion]);
  useEffect(() => () => ctrl.current?.abort(), []);

  const kinds = new Set(SOURCE_GROUPS.filter((g) => groups.has(g.id)).flatMap((g) => g.kinds));

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setQ('');
    setMsgs((m) => [...m, { role: 'user', text: question }]);
    setBusy(true);
    ctrl.current = new AbortController();
    try {
      if (chatMode) {
        if (!chat.current) {
          const recs = (await listRecords()).filter((r): r is LifeRecord => !isLocked(r) && kinds.has(r.kind) && r.classification !== 'HIGHLY_SENSITIVE').slice(0, 40);
          chat.current = await openCloudChat(
            recs.map(contextFor).join('\n'),
            recs.length ? recs.map((r) => r.classification) : ['PERSONAL'],
            `Your messages and ${recs.length} minimised record summaries (${[...new Set(recs.map((r) => r.kind))].join(', ') || 'none'}). Highly sensitive vault records are excluded.`,
          );
        }
        const r = await chat.current.send(question, ctrl.current.signal);
        setMsgs((m) => [...m, { role: 'chat', text: r.text, t: r.t }]);
      } else {
        const result = await ask(question, { kinds, signal: ctrl.current.signal });
        setMsgs((m) => [...m, { role: 'bot', result }]);
      }
    } catch (e) {
      if (!ctrl.current.signal.aborted) setMsgs((m) => [...m, { role: 'error', text: errText(e) }]);
      if (chatMode) chat.current = null;
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (a: AskResult['actions'][number]) => {
    const label = a.action === 'create_task' ? 'Create task' : 'Create reminder';
    if (!(await confirm({ title: `${label}?`, body: <>The assistant suggested: <b>{a.title}</b>{a.date ? ` on ${fmtDate(a.date)}` : ''}. Nothing is created until you confirm.</>, confirm: label }))) return;
    try {
      const params = a.action === 'create_task' ? { title: a.title, dueDate: a.date } : { title: a.title, remindAt: new Date(`${a.date ?? new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}T09:00:00`).toISOString() };
      const r = await executeAction(a.action, params, { origin: 'model', confirmed: true });
      toast(r.message);
    } catch (e) {
      toast(errText(e), true);
    }
  };

  return (
    <div>
      <h1 className="page-title">Ask Day In Life</h1>
      <p className="page-sub">Answers come only from records you’ve shared. Sources are shown for every answer.</p>

      <div className="card soft" style={{ padding: 10 }}>
        <div className="faint" style={{ marginBottom: 6 }}>Search in</div>
        <div className="chips">
          {SOURCE_GROUPS.map((g) => (
            <button key={g.id} className="chip" aria-pressed={groups.has(g.id)} onClick={() => setGroups((s) => { const n = new Set(s); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}>{g.label}</button>
          ))}
        </div>
        {getFlags().feature_cloud_chat && (
          <div className="setting" style={{ borderTop: '1px solid var(--border)', marginTop: 10, paddingBottom: 0 }}>
            <Cloud size={16} />
            <div className="grow"><div>Conversation mode</div><div className="faint">Multi-turn chat runs in the cloud (not supported on-device). Asks before sending anything personal.</div></div>
            <Switch label="Conversation mode" checked={chatMode} onChange={(v) => { setChatMode(v); chat.current = null; }} />
          </div>
        )}
      </div>

      <div className="stack" style={{ marginTop: 14 }}>
        {msgs.length === 0 && (
          <div>
            <div className="section-title"><Sparkles size={13} /> Try asking</div>
            <div className="chips">{SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => void send(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => {
          if (m.role === 'user') return <div key={i} className="msg user">{m.text}</div>;
          if (m.role === 'error') return <Banner key={i} tone="amber">{m.text}</Banner>;
          if (m.role === 'chat') return <div key={i} className="msg bot"><div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div><TransparencyBar t={m.t} stored={false} /></div>;
          const r = m.result;
          return (
            <div key={i} className="msg bot">
              <div style={{ whiteSpace: 'pre-wrap' }}>{r.answer}</div>
              {r.statements.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  {r.statements.map((s, j) => (
                    <div key={j} className="statement">
                      <span className={`badge ${TYPE_TONE[s.type]}`} title={s.type === 'fact' ? 'Stated in your record' : s.type === 'extracted' ? 'Derived from a record field' : s.type === 'inference' ? 'Reasoning, not stated in a record' : 'Suggestion'}>{s.type}</span>
                      <span className="grow">{s.text}{' '}
                        {s.sourceIds.map((id) => {
                          const src = r.sources.find((x) => x.id === id);
                          return src ? <button key={id} className="chip" style={{ padding: '0 6px', fontSize: 11 }} onClick={() => nav.openRecord(id)}>{src.title.slice(0, 28)}</button> : null;
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {r.actions.length > 0 && (
                <div className="row wrap" style={{ marginTop: 8 }}>
                  {r.actions.map((a, j) => <button key={j} className="btn sm" onClick={() => void runAction(a)}>{a.action === 'create_task' ? '+ Task' : '+ Reminder'}: {a.title.slice(0, 40)}</button>)}
                </div>
              )}
              <div className="faint" style={{ marginTop: 8 }}>
                Searched: {r.domains.join(', ')} · {r.sources.length} source{r.sources.length === 1 ? '' : 's'} used
                {r.lockedExcluded > 0 && <> · <Lock size={11} /> {r.lockedExcluded} locked vault record{r.lockedExcluded > 1 ? 's' : ''} not searched</>}
              </div>
              <TransparencyBar t={r.t} stored={false} />
            </div>
          );
        })}
        {busy && <div className="msg bot"><span className="spinner" /> <span className="muted small">Thinking{chatMode ? ' (cloud)' : ''}…</span> <button className="btn sm ghost" onClick={() => ctrl.current?.abort()}>Stop</button></div>}
        <div ref={endRef} />
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(q); }}>
        <label className="sr-only" htmlFor="ask">Ask a question</label>
        <textarea id="ask" className="textarea" rows={1} value={q} maxLength={500} placeholder={chatMode ? 'Message (cloud conversation)…' : 'Ask about your day, bills, documents…'}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(q); } }} />
        <button className="btn primary" aria-label="Send" disabled={!q.trim() || busy}>{chatMode ? <MessageCircle size={16} /> : <ArrowUp size={16} />}</button>
      </form>
    </div>
  );
}
