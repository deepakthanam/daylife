import { useMemo } from 'react';
import { PieChart } from 'lucide-react';
import { useNav } from '../App';
import { useRecords } from '../hooks';
import { DueBadge, Empty, money } from '../ui';
import { isLocked } from '../../data/repository';
import type { LifeRecord } from '../../shared/types';
import { monthly } from './life/Finance';

type R<K extends LifeRecord['kind']> = Extract<LifeRecord, { kind: K }>;
const sumBy = (pairs: [string, number][]) => {
  const m = new Map<string, number>();
  for (const [k, v] of pairs) m.set(k, (m.get(k) ?? 0) + v);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

/** Aggregates computed only from the user's own records. No simulated numbers. */
export default function Insights() {
  const nav = useNav();
  const { records } = useRecords();
  const all = useMemo(() => records.filter((r): r is LifeRecord => !isLocked(r)), [records]);
  const of = <K extends LifeRecord['kind']>(k: K) => all.filter((r): r is R<K> => r.kind === k);
  const bills = of('bill');
  const subs = of('subscription').filter((s) => s.data.active);
  const assets = of('asset');
  const purchases = of('purchase');
  const goals = of('goal');
  const saved = of('saved');
  const horizon = Date.now() + 30 * 86_400_000;

  const obligations = [...bills.filter((b) => b.data.status === 'pending'), ...subs, ...of('document').filter((d) => d.data.expiryDate)]
    .filter((r) => r.dueAt && Date.parse(r.dueAt) <= horizon)
    .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!));
  const due30 = sumBy(bills.filter((b) => b.data.status === 'pending' && b.dueAt && Date.parse(b.dueAt) <= horizon && b.data.amount).map((b) => [b.data.currency ?? '—', b.data.amount!]));
  const recurring = sumBy([...subs.map((s): [string, number] => [s.data.currency ?? '—', monthly(s)]), ...bills.filter((b) => b.data.status === 'pending' && b.data.recurrence === 'monthly' && b.data.amount && !subs.some((s) => s.data.provider === b.data.provider)).map((b): [string, number] => [b.data.currency ?? '—', b.data.amount!])]);
  const spendByCat = sumBy([...bills.filter((b) => b.data.status === 'paid' && b.data.amount).map((b): [string, number] => [b.data.category, b.data.amount!]), ...purchases.filter((p) => p.data.amount).map((p): [string, number] => ['purchases', p.data.amount!])]);
  const maxCat = Math.max(1, ...spendByCat.map(([, v]) => v));
  const assetValue = sumBy(assets.filter((a) => a.data.price).map((a) => [a.data.currency ?? '—', a.data.price!]));
  const unread = saved.filter((s) => s.data.status === 'unread' && s.data.subtype !== 'product').length;

  if (all.length === 0) return <div><h1 className="page-title">Insights</h1><div className="card" style={{ marginTop: 14 }}><Empty icon={<PieChart size={20} />} title="No insights yet">Insights are calculated only from records you add. Nothing here is estimated or simulated.</Empty></div></div>;
  return (
    <div>
      <h1 className="page-title">Insights</h1>
      <p className="page-sub">Calculated from your records only{all.some((r) => r.demo) ? ' (includes DEMO data)' : ''}.</p>
      <div className="kpi">
        <div className="card"><div className="v">{due30.length ? due30.map(([c, v]) => money(v, c === '—' ? undefined : c)).join(' + ') : '—'}</div><div className="l">bills due in 30 days</div></div>
        <div className="card"><div className="v">{recurring.length ? recurring.map(([c, v]) => money(v, c === '—' ? undefined : c)).join(' + ') : '—'}</div><div className="l">recurring per month</div></div>
        <div className="card"><div className="v">{assets.length}</div><div className="l">assets{assetValue.length ? ` · ${assetValue.map(([c, v]) => money(v, c === '—' ? undefined : c)).join(' + ')}` : ''}</div></div>
        <div className="card"><div className="v">{unread}</div><div className="l">unread saved items</div></div>
      </div>

      <div className="section-title">Upcoming obligations · 30 days</div>
      <div className="card flush">
        {obligations.length === 0 ? <div style={{ padding: 12 }} className="muted">Nothing due in the next 30 days.</div> : (
          <ul className="list">{obligations.slice(0, 12).map((r) => (
            <li key={r.id} className="item clickable" onClick={() => nav.openRecord(r.id)}>
              <div className="grow"><div className="title">{r.title}</div><div className="meta">{r.kind === 'document' ? 'Document expiry' : r.kind === 'subscription' ? 'Subscription renewal' : 'Bill'}</div></div>
              <div className="end">{r.kind === 'bill' || r.kind === 'subscription' ? <b>{money(r.data.amount, r.data.currency)}</b> : null}<DueBadge iso={r.dueAt} /></div>
            </li>
          ))}</ul>
        )}
      </div>

      {spendByCat.length > 0 && (
        <>
          <div className="section-title">Recorded spending by category</div>
          <div className="card">
            {spendByCat.map(([k, v]) => (
              <div key={k} className="bar"><span>{k.replace('_', ' ')}</span><div className="track"><div style={{ width: `${(v / maxCat) * 100}%` }} /></div><span className="mono">{v.toFixed(0)}</span></div>
            ))}
            <div className="faint" style={{ marginTop: 6 }}>From paid bills and recorded purchases (mixed currencies shown as raw amounts).</div>
          </div>
        </>
      )}

      {goals.length > 0 && (
        <>
          <div className="section-title">Goals & learning</div>
          <div className="card">{goals.map((g) => <div key={g.id} className="bar"><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.title}</span><div className="track"><div style={{ width: `${g.data.progress}%`, background: 'var(--green)' }} /></div><span className="mono">{g.data.progress}%</span></div>)}</div>
        </>
      )}
    </div>
  );
}
