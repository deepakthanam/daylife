import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, Cloud, Cpu, Info, ShieldCheck, Wand2, X } from 'lucide-react';
import type { Transparency } from '../ai/engine';
import { setConsentHandler, type ConsentRequest } from '../ai/engine';
import type { DataClass } from '../shared/types';

// ---------------- primitives ----------------
export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico" aria-hidden>{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Banner({ tone = '', icon, children }: { tone?: '' | 'amber' | 'red' | 'green' | 'blue'; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={`banner ${tone}`} role={tone === 'red' ? 'alert' : 'status'}>
      {icon ?? (tone === 'red' || tone === 'amber' ? <AlertTriangle size={16} /> : <Info size={16} />)}
      <div>{children}</div>
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Sheet({ title, onClose, children, actions, icon }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,textarea,select,button:not(.icon-btn)')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="sheet-head">
          {icon}
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
        {actions && <div className="sheet-actions">{actions}</div>}
      </div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="row small muted" role="status">
      <span className="spinner" aria-hidden />
      {label}
    </span>
  );
}

export const CLASS_LABEL: Record<DataClass, string> = {
  PUBLIC: 'Public',
  PERSONAL: 'Personal',
  CONFIDENTIAL: 'Confidential',
  HIGHLY_SENSITIVE: 'Highly sensitive',
};
export const CLASS_TONE: Record<DataClass, string> = { PUBLIC: '', PERSONAL: 'blue', CONFIDENTIAL: 'amber', HIGHLY_SENSITIVE: 'burgundy' };

export function ClassBadge({ c }: { c: DataClass }) {
  return <span className={`badge ${CLASS_TONE[c]}`}>{CLASS_LABEL[c]}</span>;
}

/** Shows where inference actually ran, from the SDK-reported inferenceSource. */
export function SourceBadge({ route }: { route: Transparency['route'] }) {
  if (route === 'on_device') return <span className="badge green"><Cpu size={11} /> On-device</span>;
  if (route === 'in_cloud') return <span className="badge blue"><Cloud size={11} /> Cloud</span>;
  return <span className="badge"><Wand2 size={11} /> Built-in rules</span>;
}

export function TransparencyBar({ t, stored }: { t: Transparency; stored?: boolean }) {
  return (
    <div className="transparency">
      <SourceBadge route={t.route} />
      {t.fellBack && <span className="badge amber">Fallback</span>}
      {t.cached && <span className="badge">Cached</span>}
      {t.externalSource && <span className="badge blue">Web search</span>}
      <details>
        <summary><Info size={12} /> How this was processed</summary>
        <dl>
          <dt>Task</dt><dd>{t.opLabel}</dd>
          <dt>Where</dt><dd>{t.route === 'on_device' ? 'On this device (Gemini Nano via Firebase AI Logic)' : t.route === 'in_cloud' ? `Cloud (Firebase AI Logic${t.model ? ` · ${t.model}` : ''})` : 'Deterministic rules on this device - no AI model'}</dd>
          <dt>Policy</dt><dd>{t.policy.replace(/_/g, ' ').toLowerCase()}</dd>
          <dt>Data</dt><dd>{t.dataClasses.map((c) => CLASS_LABEL[c]).join(', ')}</dd>
          <dt>Why</dt><dd>{t.reason}</dd>
          <dt>Fallback</dt><dd>{t.fellBack ? 'Yes' : 'No'}</dd>
          <dt>External</dt><dd>{t.externalSource ? 'Google Search was queried' : 'No external source queried'}</dd>
          {stored !== undefined && (<><dt>Stored</dt><dd>{stored ? 'Saved to your records' : 'Not stored'}</dd></>)}
          <dt>Time</dt><dd>{t.durationMs} ms</dd>
        </dl>
      </details>
    </div>
  );
}

// ---------------- toasts ----------------
interface Toast { id: number; text: string; error?: boolean }
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, error = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), error ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.error ? 'error' : ''}`}>{t.error ? <AlertTriangle size={15} /> : <Check size={15} />}{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------- confirmations (consequential actions) ----------------
interface ConfirmOpts { title: string; body: ReactNode; confirm: string; danger?: boolean }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

// ---------------- cloud consent ----------------
const sessionAllowed = new Set<string>();

export function DialogProvider({ children }: { children: ReactNode }) {
  const [confirmState, setConfirm] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const [consent, setConsent] = useState<(ConsentRequest & { resolve: (v: boolean) => void }) | null>(null);
  const [remember, setRemember] = useState(false);

  useEffect(() => {
    setConsentHandler((req) => {
      // Only PERSONAL-level requests may be remembered for the session; CONFIDENTIAL always asks.
      const key = `${req.decision.op}:${req.decision.maxClass}`;
      if (req.decision.maxClass === 'PERSONAL' && sessionAllowed.has(key)) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        setRemember(false);
        setConsent({ ...req, resolve });
      });
    });
    return () => setConsentHandler(async () => false);
  }, []);

  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirm({ ...o, resolve })), []);
  const closeConfirm = (v: boolean) => {
    confirmState?.resolve(v);
    setConfirm(null);
  };
  const closeConsent = (v: boolean) => {
    if (consent && v && remember && consent.decision.maxClass === 'PERSONAL') sessionAllowed.add(`${consent.decision.op}:${consent.decision.maxClass}`);
    consent?.resolve(v);
    setConsent(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {confirmState && (
        <Sheet
          title={confirmState.title}
          onClose={() => closeConfirm(false)}
          actions={<>
            <button className="btn" onClick={() => closeConfirm(false)}>Cancel</button>
            <button className={`btn ${confirmState.danger ? 'danger solid' : 'primary'}`} onClick={() => closeConfirm(true)}>{confirmState.confirm}</button>
          </>}
        >
          <div className="muted">{confirmState.body}</div>
        </Sheet>
      )}
      {consent && (
        <Sheet
          title="Send to cloud AI?"
          icon={<Cloud size={18} />}
          onClose={() => closeConsent(false)}
          actions={<>
            <button className="btn" onClick={() => closeConsent(false)}>Keep on device</button>
            <button className="btn blue" onClick={() => closeConsent(true)}>Allow once{remember ? ' + session' : ''}</button>
          </>}
        >
          <div className="stack">
            <p className="muted" style={{ margin: 0 }}>
              <b>{consent.opLabel}</b> can’t run on this device right now. {consent.decision.reason}
            </p>
            <div className="card soft">
              <div className="faint">What would leave this device</div>
              <div style={{ marginTop: 4 }}>{consent.payloadSummary}</div>
              <div className="row wrap" style={{ marginTop: 8 }}>
                <span className="faint">Data categories:</span>
                {consent.decision.dataClasses.map((c) => <ClassBadge key={c} c={c} />)}
              </div>
            </div>
            <div className="faint row"><ShieldCheck size={14} /> Sent to Gemini through Firebase AI Logic (App Check protected). Not used to build a profile; Day In Life stores no prompt logs.</div>
            {consent.decision.maxClass === 'PERSONAL' && (
              <label className="check small"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Don’t ask again for this task until the panel closes</label>
            )}
          </div>
        </Sheet>
      )}
    </ConfirmCtx.Provider>
  );
}

export function fmtDate(iso?: string, withTime = false): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined, ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}
export function relDays(iso?: string): number | null {
  if (!iso) return null;
  const t = new Date();
  const t0 = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  return Math.floor((Date.parse(iso.length === 10 ? `${iso}T00:00:00` : iso) - t0) / 86_400_000);
}
export function DueBadge({ iso, prefix = '' }: { iso?: string; prefix?: string }) {
  const n = relDays(iso);
  if (n === null) return null;
  const tone = n < 0 ? 'red' : n <= 3 ? 'amber' : n <= 14 ? 'blue' : '';
  const text = n < 0 ? `${-n}d overdue` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n <= 60 ? `${n} days` : fmtDate(iso);
  return <span className={`badge ${tone}`}>{prefix}{text}</span>;
}
export function money(amount?: number, currency?: string): string {
  if (amount === undefined) return '';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency ?? ''} ${amount.toFixed(2)}`;
  }
}
export function errText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong';
}
