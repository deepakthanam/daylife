import { Component, createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bell, CalendarDays, Cpu, FlaskConical, Layers, Lock, LockOpen, MessageCircle, PieChart, Settings as Gear, Sun, WifiOff } from 'lucide-react';
import { DialogProvider, Sheet, Spinner, ToastProvider } from './ui';
import { useLocalModel, useOnline, useRecords, useSettings, useVaultUnlocked } from './hooks';
import { lockVault, vault } from '../data/crypto';
import { CAPTURE_KEY, zPendingCapture, type PendingCapture } from '../shared/capture';
import { buildBriefing } from '../core/orchestrator';
import { isLocked } from '../data/repository';
import type { LifeRecord } from '../shared/types';
import { firebaseConfigured } from '../firebase/app';

const Today = lazy(() => import('./routes/Today'));
const Ask = lazy(() => import('./routes/Ask'));
const Life = lazy(() => import('./routes/Life'));
const Vault = lazy(() => import('./routes/Vault'));
const Insights = lazy(() => import('./routes/Insights'));
const Settings = lazy(() => import('./routes/Settings'));
const AiLab = lazy(() => import('./routes/AiLab'));
const Capture = lazy(() => import('./routes/Capture'));
const RecordDetail = lazy(() => import('./routes/RecordDetail'));

export type Tab = 'today' | 'ask' | 'life' | 'vault' | 'insights' | 'settings' | 'lab';
interface Nav {
  tab: Tab;
  sub?: string;
  go: (tab: Tab, sub?: string) => void;
  openRecord: (id: string) => void;
  ask: (q: string) => void;
  pendingQuestion: string | null;
  consumeQuestion: () => void;
}
const NavCtx = createContext<Nav>(null as unknown as Nav);
export const useNav = () => useContext(NavCtx);

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'today', label: 'Today', icon: <Sun size={19} /> },
  { id: 'ask', label: 'Ask', icon: <MessageCircle size={19} /> },
  { id: 'life', label: 'Life', icon: <Layers size={19} /> },
  { id: 'vault', label: 'Vault', icon: <Lock size={19} /> },
  { id: 'insights', label: 'Insights', icon: <PieChart size={19} /> },
];

export function App() {
  const settings = useSettings();
  const [tab, setTab] = useState<Tab>('today');
  const [sub, setSub] = useState<string | undefined>();
  const [recordId, setRecordId] = useState<string | null>(null);
  const [capture, setCapture] = useState<PendingCapture | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);
  useEffect(() => {
    vault.setIdleMinutes(settings.vaultAutoLockMinutes);
  }, [settings.vaultAutoLockMinutes]);

  // Toolbar icon follows the system colour scheme (the service worker cannot read it, the panel can).
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const sfx = mq.matches ? '-dark' : '';
      void chrome.action?.setIcon({ path: { 16: `icons/icon16${sfx}.png`, 32: `icons/icon32${sfx}.png` } }).catch(() => undefined);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  // Capture hand-off from the service worker (context menu).
  useEffect(() => {
    const take = (v: unknown) => {
      const p = zPendingCapture.safeParse(v);
      if (p.success) {
        setCapture(p.data);
        void chrome.storage.session.remove(CAPTURE_KEY);
      }
    };
    void chrome.storage.session.get(CAPTURE_KEY).then((r) => take(r[CAPTURE_KEY]));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes[CAPTURE_KEY]?.newValue) take(changes[CAPTURE_KEY].newValue);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  // Activity postpones vault auto-lock.
  useEffect(() => {
    const touch = () => vault.touch();
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
    };
  }, []);

  const go = useCallback((t: Tab, s?: string) => {
    setTab(t);
    setSub(s);
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }, []);
  const nav = useMemo<Nav>(
    () => ({
      tab, sub, go, openRecord: setRecordId, pendingQuestion,
      ask: (q) => {
        setPendingQuestion(q);
        go('ask');
      },
      consumeQuestion: () => setPendingQuestion(null),
    }),
    [tab, sub, go, pendingQuestion],
  );

  return (
    <ToastProvider>
      <DialogProvider>
        <NavCtx.Provider value={nav}>
          <div className="shell">
            <Header />
            <main className="main" id="main">
              <RouteErrorBoundary key={`${tab}:${sub ?? ''}`}>
              <Suspense fallback={<div style={{ padding: 20 }}><Spinner label="Loading" /></div>}>
                {tab === 'today' && <Today />}
                {tab === 'ask' && <Ask />}
                {tab === 'life' && <Life />}
                {tab === 'vault' && <Vault />}
                {tab === 'insights' && <Insights />}
                {tab === 'settings' && <Settings />}
                {tab === 'lab' && <AiLab />}
              </Suspense>
              </RouteErrorBoundary>
            </main>
            <nav className="nav" aria-label="Primary">
              {TABS.map((t) => (
                <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </nav>
          </div>
          <Suspense fallback={null}>
            {capture && <Capture capture={capture} onClose={() => setCapture(null)} />}
            {recordId && <RecordDetail id={recordId} onClose={() => setRecordId(null)} />}
          </Suspense>
        </NavCtx.Provider>
      </DialogProvider>
    </ToastProvider>
  );
}

function Header() {
  const { go } = useNav();
  const online = useOnline();
  const local = useLocalModel();
  const unlocked = useVaultUnlocked();
  const settings = useSettings();
  const [notifOpen, setNotifOpen] = useState(false);
  const { records } = useRecords();
  const urgent = buildBriefing(records.filter((r): r is LifeRecord => !isLocked(r))).filter((i) => i.group === 'overdue' || i.group === 'today');

  const localLabel = { available: 'On-device AI ready', downloadable: 'On-device AI not downloaded', downloading: 'On-device AI downloading', unavailable: 'On-device AI unavailable on this device', unsupported: 'On-device AI not supported in this browser' }[local];
  const privacyLabel = !settings.cloudAiEnabled ? 'Private mode: cloud AI off' : firebaseConfigured ? 'Cloud AI only with your consent for personal data' : 'Local only (Firebase not configured)';
  return (
    <header className="header">
      <button className="brand" onClick={() => go('today')} aria-label="Day In Life home">
        <img className="brand-mark light" src="icons/icon48.png" alt="" />
        <img className="brand-mark dark" src="icons/icon48-dark.png" alt="" />
        <span className="wordmark">Day In Life</span>
      </button>
      <div className="status-dots">
        {!online && <span className="icon-btn" title="Offline - local features keep working" aria-label="Offline"><WifiOff size={16} /></span>}
        <button className="icon-btn" title={localLabel} aria-label={localLabel} onClick={() => go('lab')}>
          <Cpu size={17} />
          <span className="pip" style={{ background: local === 'available' ? 'var(--green)' : local === 'downloading' || local === 'downloadable' ? 'var(--amber)' : 'var(--text-3)' }} />
        </button>
        <button className="icon-btn" title={`${privacyLabel}. Vault ${unlocked ? 'unlocked - click to lock' : 'locked'}`} aria-label={unlocked ? 'Lock vault' : 'Vault locked'} onClick={() => (unlocked ? lockVault() : go('vault'))}>
          {unlocked ? <LockOpen size={17} /> : <Lock size={17} />}
          <span className="pip" style={{ background: settings.cloudAiEnabled ? 'var(--blue)' : 'var(--green)' }} />
        </button>
        <button className="icon-btn" aria-label={`Notifications${urgent.length ? ` (${urgent.length})` : ''}`} title="Notifications" onClick={() => setNotifOpen(true)}>
          <Bell size={17} />
          {urgent.length > 0 && <span className="pip" style={{ background: 'var(--burgundy)' }} />}
        </button>
        <button className="icon-btn" aria-label="Hybrid AI lab" title="Hybrid AI lab" onClick={() => go('lab')}><FlaskConical size={17} /></button>
        <button className="icon-btn" aria-label="Settings and Privacy Centre" title="Settings & Privacy Centre" onClick={() => go('settings')}><Gear size={17} /></button>
      </div>
      {notifOpen && (
        <Sheet title="Needs attention" onClose={() => setNotifOpen(false)} icon={<Bell size={18} />}>
          {urgent.length === 0 ? (
            <p className="muted">Nothing is overdue or due today.</p>
          ) : (
            <ul className="list card flush">
              {urgent.map((i) => (
                <li key={i.record.id} className="item">
                  <div className="ico"><CalendarDays size={15} /></div>
                  <div className="grow"><div className="title">{i.record.title}</div><div className="meta">{i.why}</div></div>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </header>
  );
}

/** Keeps one broken screen from blanking the whole panel, and shows the error so it can be reported. */
class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    console.error('[Day In Life] screen crashed:', error);
  }
  override render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <div className="card" role="alert" style={{ margin: 12 }}>
        <h3 style={{ marginTop: 0 }}>This screen hit an error</h3>
        <p className="muted small">Your data is safe. Please report the message below.</p>
        <pre className="mono small" style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{[`${e.name}: ${e.message}`, ...(e.stack ?? '').split('\n').slice(1, 6)].join('\n')}</pre>
        <button className="btn sm" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    );
  }
}
