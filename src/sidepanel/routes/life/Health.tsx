import { useEffect, useState } from 'react';
import { HeartPulse, ShieldCheck } from 'lucide-react';
import { useNav } from '../../App';
import { useRecords, useUnlocked, useVaultUnlocked } from '../../hooks';
import { Banner, DueBadge, Empty, fmtDate } from '../../ui';
import { audit, isLocked } from '../../../data/repository';

const KEY = 'healthConsent';

/**
 * Health records view. Deliberately limited: it organises user-provided documents and appointments.
 * It never diagnoses or recommends treatment, health data is HIGHLY_SENSITIVE (vault-encrypted, local-only AI),
 * and the module needs explicit activation.
 */
export default function Health() {
  const nav = useNav();
  const [consent, setConsent] = useState<boolean | null>(null);
  const unlocked = useVaultUnlocked();
  const { records: docs } = useRecords('document');
  const { records: events } = useUnlocked('event');
  useEffect(() => void chrome.storage.local.get(KEY).then((r) => setConsent(Boolean(r[KEY]))), []);

  if (consent === null) return null;
  if (!consent) {
    return (
      <div className="card stack" style={{ marginTop: 12 }}>
        <div className="card-head"><ShieldCheck size={16} /><h3>Before you turn on Health records</h3></div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Health documents are classified <b>highly sensitive</b>: encrypted in your vault and processed only by on-device AI. They are never sent to cloud AI.</li>
          <li>Day In Life organises records and appointments. It does <b>not</b> diagnose conditions or recommend treatment. Always consult a qualified professional.</li>
          <li>Health records are excluded from cloud sync unless you explicitly enable the Documents category, and even then they are end-to-end encrypted.</li>
        </ul>
        <button className="btn primary" onClick={async () => { await chrome.storage.local.set({ [KEY]: new Date().toISOString() }); await audit('settings', { health: 'enabled' }); setConsent(true); }}>I understand — turn on</button>
      </div>
    );
  }
  const health = docs.filter((d) => isLocked(d) ? false : d.kind === 'document' && d.data.category === 'health');
  const appts = events.filter((e) => /doctor|dentist|clinic|hospital|gp|appointment|therapy|optician|vaccin/i.test(`${e.title} ${e.data.location ?? ''}`));
  return (
    <div>
      <p className="page-sub">Records only — no diagnosis or medical advice.</p>
      {!unlocked && <Banner>Unlock the vault to see health documents (they are encrypted).</Banner>}
      <div className="section-title">Appointments</div>
      <div className="card flush">
        {appts.length === 0 ? <div style={{ padding: 12 }} className="muted">No medical appointments found in your events.</div> : (
          <ul className="list">{appts.map((e) => <li key={e.id} className="item clickable" onClick={() => nav.openRecord(e.id)}><div className="grow"><div className="title">{e.title}</div><div className="meta">{fmtDate(e.data.startAt, true)}</div></div><DueBadge iso={e.data.startAt} /></li>)}</ul>
        )}
      </div>
      <div className="section-title">Health documents</div>
      <div className="card flush">
        {health.length === 0 ? <Empty icon={<HeartPulse size={20} />} title="No health documents">Add prescriptions, test results or vaccination records in the Vault under “Health”.</Empty> : (
          <ul className="list">{health.map((d) => !isLocked(d) && <li key={d.id} className="item clickable" onClick={() => nav.openRecord(d.id)}><div className="grow"><div className="title">{d.title}</div></div></li>)}</ul>
        )}
      </div>
      <button className="btn sm ghost" style={{ marginTop: 12 }} onClick={async () => { await chrome.storage.local.remove(KEY); setConsent(false); }}>Turn off Health records</button>
    </div>
  );
}
