import { useMemo, useState } from 'react';
import { Plus, Receipt, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useNav } from '../../App';
import { useUnlocked } from '../../hooks';
import { DueBadge, Empty, errText, fmtDate, money, Sheet, useToast } from '../../ui';
import { createRecord } from '../../../data/repository';
import { BILL_CATEGORIES, type LifeRecord } from '../../../shared/types';

type Bill = Extract<LifeRecord, { kind: 'bill' }>;
type Sub = Extract<LifeRecord, { kind: 'subscription' }>;

export const monthly = (s: Sub) => (s.data.amount ?? 0) * (s.data.cycle === 'yearly' ? 1 / 12 : s.data.cycle === 'weekly' ? 52 / 12 : 1);

/** Compares a pending bill to the most recent paid bill from the same provider. */
export function previousBill(b: Bill, all: Bill[]): Bill | undefined {
  return all
    .filter((x) => x.id !== b.id && x.data.provider.toLowerCase() === b.data.provider.toLowerCase() && x.data.status === 'paid' && x.data.amount !== undefined)
    .sort((a, c) => (c.data.dueDate ?? '').localeCompare(a.data.dueDate ?? ''))[0];
}

export default function Finance() {
  const nav = useNav();
  const { records: bills } = useUnlocked('bill');
  const { records: subs } = useUnlocked('subscription');
  const [tab, setTab] = useState<'bills' | 'subs'>('bills');
  const [adding, setAdding] = useState<'bill' | 'sub' | null>(null);
  const pending = bills.filter((b) => b.data.status === 'pending').sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  const paid = bills.filter((b) => b.data.status === 'paid').sort((a, b) => (b.data.paidOn ?? b.dueAt ?? '').localeCompare(a.data.paidOn ?? a.dueAt ?? ''));
  const active = subs.filter((s) => s.data.active);
  const totals = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of active) m.set(s.data.currency ?? '—', (m.get(s.data.currency ?? '—') ?? 0) + monthly(s));
    return [...m.entries()];
  }, [active]);

  return (
    <div>
      <p className="page-sub">Day In Life never makes payments. It tracks what’s due and hands you off to your provider.</p>
      <div className="row between">
        <div className="seg" role="group" aria-label="Finance view">
          <button aria-pressed={tab === 'bills'} onClick={() => setTab('bills')}>Bills ({pending.length})</button>
          <button aria-pressed={tab === 'subs'} onClick={() => setTab('subs')}>Subscriptions ({active.length})</button>
        </div>
        <button className="btn sm primary" onClick={() => setAdding(tab === 'bills' ? 'bill' : 'sub')}><Plus size={13} /> Add</button>
      </div>

      {tab === 'bills' ? (
        <>
          <div className="section-title">Pending</div>
          <div className="card flush">
            {pending.length === 0 ? <Empty icon={<Receipt size={20} />} title="No pending bills">Save an invoice from a web page or email, or add one manually.</Empty> : (
              <ul className="list">
                {pending.map((b) => {
                  const prev = previousBill(b, bills);
                  const delta = prev && b.data.amount !== undefined && prev.data.amount ? ((b.data.amount - prev.data.amount) / prev.data.amount) * 100 : null;
                  return (
                    <li key={b.id} className="item clickable" onClick={() => nav.openRecord(b.id)}>
                      <div className="ico"><Receipt size={15} /></div>
                      <div className="grow">
                        <div className="title">{b.data.provider} {b.demo && <span className="badge outline">DEMO</span>}</div>
                        <div className="meta">{b.data.category.replace('_', ' ')}{b.data.recurrence !== 'none' ? ` · ${b.data.recurrence}` : ''}</div>
                        {delta !== null && Math.abs(delta) >= 1 && (
                          <div className={`small row`} style={{ color: delta > 0 ? 'var(--red)' : 'var(--green)', gap: 4, marginTop: 2 }}>
                            {delta > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{Math.abs(delta).toFixed(0)}% {delta > 0 ? 'higher' : 'lower'} than last ({money(prev!.data.amount, prev!.data.currency)})
                          </div>
                        )}
                      </div>
                      <div className="end"><b>{money(b.data.amount, b.data.currency)}</b><DueBadge iso={b.dueAt} /></div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {paid.length > 0 && (
            <>
              <div className="section-title">Payment history</div>
              <div className="card flush"><ul className="list">
                {paid.slice(0, 12).map((b) => (
                  <li key={b.id} className="item clickable" onClick={() => nav.openRecord(b.id)}>
                    <div className="grow"><div className="title">{b.data.provider}</div><div className="meta">Paid {fmtDate(b.data.paidOn ?? b.dueAt)}</div></div>
                    <div className="end">{money(b.data.amount, b.data.currency)}</div>
                  </li>
                ))}
              </ul></div>
            </>
          )}
        </>
      ) : (
        <>
          <div className="kpi" style={{ marginTop: 12 }}>
            {totals.length === 0 ? <div className="card"><div className="v">—</div><div className="l">Monthly total</div></div> : totals.map(([c, v]) => <div key={c} className="card"><div className="v">{money(v, c === '—' ? undefined : c)}</div><div className="l">per month ({c})</div></div>)}
            <div className="card"><div className="v">{active.length}</div><div className="l">active subscriptions</div></div>
          </div>
          <div className="card flush" style={{ marginTop: 10 }}>
            {active.length === 0 ? <Empty icon={<Wallet size={20} />} title="No subscriptions yet" /> : (
              <ul className="list">
                {active.sort((a, b) => monthly(b) - monthly(a)).map((s) => (
                  <li key={s.id} className="item clickable" onClick={() => nav.openRecord(s.id)}>
                    <div className="grow"><div className="title">{s.data.provider} {s.demo && <span className="badge outline">DEMO</span>}</div><div className="meta">{s.data.category.replace('_', ' ')} · {s.data.cycle}{s.data.nextRenewal ? ` · renews ${fmtDate(s.data.nextRenewal)}` : ''}</div></div>
                    <div className="end"><b>{money(s.data.amount, s.data.currency)}</b><span className="faint">≈ {money(monthly(s), s.data.currency)}/mo</span></div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      {adding && <AddFinance kind={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function AddFinance({ kind, onClose }: { kind: 'bill' | 'sub'; onClose: () => void }) {
  const toast = useToast();
  const [provider, setProvider] = useState('');
  const [category, setCategory] = useState<(typeof BILL_CATEGORIES)[number]>('other');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('GBP');
  const [date, setDate] = useState('');
  const [cycle, setCycle] = useState<'none' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [url, setUrl] = useState('');
  const save = async () => {
    try {
      const amt = amount === '' ? undefined : Math.max(0, Number(amount));
      const cur = /^[A-Z]{3}$/.test(currency) ? currency : undefined;
      if (url && !/^https:\/\//.test(url)) throw new Error('Payment link must start with https://');
      if (kind === 'bill') await createRecord({ kind: 'bill', title: provider, data: { provider, category, amount: amt, currency: cur, dueDate: date || undefined, status: 'pending', recurrence: cycle === 'weekly' ? 'weekly' : cycle, paymentUrl: url || undefined } });
      else await createRecord({ kind: 'subscription', title: provider, data: { provider, category, amount: amt, currency: cur, cycle: cycle === 'none' ? 'monthly' : cycle, nextRenewal: date || undefined, active: true } });
      toast('Saved');
      onClose();
    } catch (e) {
      toast(errText(e), true);
    }
  };
  return (
    <Sheet title={kind === 'bill' ? 'Add bill' : 'Add subscription'} onClose={onClose} actions={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!provider.trim()} onClick={() => void save()}>Save</button></>}>
      <div className="form-grid">
        <label className="field full"><span>Provider</span><input className="input" value={provider} onChange={(e) => setProvider(e.target.value)} /></label>
        <label className="field"><span>Category</span><select className="select" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>{BILL_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select></label>
        <label className="field"><span>{kind === 'bill' ? 'Repeats' : 'Billing cycle'}</span><select className="select" value={cycle} onChange={(e) => setCycle(e.target.value as typeof cycle)}>{kind === 'bill' && <option value="none">One-off</option>}<option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>
        <label className="field"><span>Amount</span><input className="input" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="field"><span>Currency</span><input className="input" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></label>
        <label className="field full"><span>{kind === 'bill' ? 'Due date' : 'Next renewal'}</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {kind === 'bill' && <label className="field full"><span>Provider payment page (optional, https)</span><input className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></label>}
      </div>
    </Sheet>
  );
}
