import { lazy, Suspense, type ReactNode } from 'react';
import { BookOpen, CalendarCheck, Car, ChevronLeft, HeartPulse, ShieldCheck, ShoppingBag, Wallet } from 'lucide-react';
import { useNav } from '../App';
import { Spinner } from '../ui';

const Finance = lazy(() => import('./life/Finance'));
const Shopping = lazy(() => import('./life/Shopping'));
const Assets = lazy(() => import('./life/Assets'));
const Knowledge = lazy(() => import('./life/Knowledge'));
const Security = lazy(() => import('./life/Security'));
const MyDay = lazy(() => import('./life/MyDay'));
const Health = lazy(() => import('./life/Health'));

const MODULES: { id: string; label: string; desc: string; icon: ReactNode; tone: string; el: ReactNode }[] = [
  { id: 'day', label: 'My Day', desc: 'Tasks, reminders, events, goals', icon: <CalendarCheck size={17} />, tone: 'var(--blue-soft)', el: <MyDay /> },
  { id: 'finance', label: 'Finance', desc: 'Bills & subscriptions', icon: <Wallet size={17} />, tone: 'var(--green-soft)', el: <Finance /> },
  { id: 'shopping', label: 'Shopping', desc: 'Compare & decide', icon: <ShoppingBag size={17} />, tone: 'var(--amber-soft)', el: <Shopping /> },
  { id: 'assets', label: 'Assets', desc: 'Warranties, insurance, service', icon: <Car size={17} />, tone: 'var(--surface-3)', el: <Assets /> },
  { id: 'knowledge', label: 'Knowledge & News', desc: 'Reading list, research', icon: <BookOpen size={17} />, tone: 'var(--blue-soft)', el: <Knowledge /> },
  { id: 'security', label: 'Safe Browsing', desc: 'Scam, link & privacy checks', icon: <ShieldCheck size={17} />, tone: 'var(--burgundy-soft)', el: <Security /> },
  { id: 'health', label: 'Health records', desc: 'Documents & appointments', icon: <HeartPulse size={17} />, tone: 'var(--red-soft)', el: <Health /> },
];

export default function Life() {
  const { sub, go } = useNav();
  const mod = MODULES.find((m) => m.id === sub);
  if (mod) {
    return (
      <div>
        <button className="back" onClick={() => go('life')}><ChevronLeft size={15} /> Life</button>
        <h1 className="page-title row">{mod.icon} {mod.label}</h1>
        <Suspense fallback={<Spinner label="Loading" />}>{mod.el}</Suspense>
      </div>
    );
  }
  return (
    <div>
      <h1 className="page-title">Life</h1>
      <p className="page-sub">Every area of life, connected through one private record of what matters.</p>
      <div className="tiles">
        {MODULES.map((m) => (
          <button key={m.id} className="tile" onClick={() => go('life', m.id)}>
            <div className="ico" style={{ background: m.tone }}>{m.icon}</div>
            <b>{m.label}</b>
            <span>{m.desc}</span>
          </button>
        ))}
      </div>
      <p className="faint" style={{ marginTop: 14 }}>Planned next: Family & household, Travel, and an Investment centre (portfolio records, watchlists, research — never buy/sell advice). They’ll launch with their own consent and data-isolation rules.</p>
    </div>
  );
}
