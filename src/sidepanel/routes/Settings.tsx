/** Settings & Privacy Centre. */
import { useEffect, useState } from 'react';
import { CalendarDays, CheckSquare, Cloud, Cpu, Database, Download, History, Lock, LogIn, LogOut, Mail, Moon, RefreshCw, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { useNav } from '../App';
import { useAsync, useLocalModel, useSettings, useVaultUnlocked } from '../hooks';
import { Banner, errText, fmtDate, Switch, useConfirm, useToast } from '../ui';
import { updateSettings } from '../../shared/settings';
import { audit, listAudit } from '../../data/repository';
import { lockVault } from '../../data/crypto';
import { cloudConfigured, firebaseConfigured, isDevBuild } from '../../firebase/app';
import { deleteAccount, deleteCategory, exportData, wipeLocal } from '../../core/privacy';
import { hasDemoData, loadDemoData, resetDemoData } from '../../core/demo';
import type { RecordKind } from '../../shared/types';
import type { Integration } from '../../integrations/google';
import type { User } from 'firebase/auth/web-extension';

const KIND_LABEL: Record<RecordKind, string> = {
  task: 'Tasks', reminder: 'Reminders', event: 'Events', document: 'Documents', bill: 'Bills', subscription: 'Subscriptions',
  asset: 'Assets', purchase: 'Purchases', saved: 'Saved items', note: 'Notes', goal: 'Goals',
};

export default function Settings() {
  return (
    <div>
      <h1 className="page-title">Privacy Centre</h1>
      <p className="page-sub">You control what Day In Life stores, where AI runs and what syncs.</p>
      <Account />
      <Connections />
      <AiPrivacy />
      <Sync />
      <VaultSettings />
      <Data />
      <ActivityLog />
      <Appearance />
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon: JSX.Element; children: React.ReactNode }) {
  return (<><div className="section-title">{icon} {title}</div><div className="card">{children}</div></>);
}

function Account() {
  const toast = useToast();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    let off: (() => void) | undefined;
    void import('../../firebase/auth').then(async (m) => { off = await m.onUser(setUser); });
    return () => off?.();
  }, []);
  if (!firebaseConfigured) return <Section title="Account" icon={<LogIn size={13} />}><Banner>Day In Life is running <b>local-only</b>: no Firebase project is configured in this build. Everything works on this device; sign-in, sync and cloud AI need setup (docs/firebase-setup.md).</Banner></Section>;
  if (!cloudConfigured) return <Section title="Account" icon={<LogIn size={13} />}><Banner tone="amber">This release build has no App Check attestation for extensions yet, so cloud features stay off. Use a development build for the hackathon demo (see docs/security.md).</Banner></Section>;
  return (
    <Section title="Account" icon={<LogIn size={13} />}>
      {user === undefined ? <span className="faint">Checking…</span> : user ? (
        <div className="row">
          <div className="avatar">{user.photoURL ? <img src={user.photoURL} alt="" /> : (user.displayName ?? user.email ?? '?').slice(0, 1)}</div>
          <div className="grow"><div>{user.displayName ?? 'Signed in'}</div><div className="faint">{user.email}</div></div>
          <button className="btn sm" onClick={async () => { await (await import('../../firebase/auth')).signOutUser(); toast('Signed out'); }}><LogOut size={13} /> Sign out</button>
        </div>
      ) : (
        <div className="row">
          <div className="grow muted small">Sign in to enable encrypted sync across devices. Not required for anything else.</div>
          <button className="btn primary sm" onClick={async () => { try { await (await import('../../firebase/auth')).signInWithGoogle(); toast('Signed in'); } catch (e) { toast(errText(e), true); } }}><LogIn size={13} /> Sign in with Google</button>
        </div>
      )}
    </Section>
  );
}

const SERVICES: { id: Integration; label: string; desc: string; icon: JSX.Element }[] = [
  { id: 'calendar', label: 'Google Calendar', desc: 'Read upcoming events. Creating events asks first.', icon: <CalendarDays size={16} /> },
  { id: 'gmail', label: 'Gmail', desc: 'Read-only: subject, sender and snippet of recent bills, receipts, deliveries and appointments. Classified on-device.', icon: <Mail size={16} /> },
  { id: 'tasks', label: 'Google Tasks', desc: 'Read your task list. Adding tasks asks first.', icon: <CheckSquare size={16} /> },
];

function Connections() {
  const toast = useToast();
  const confirm = useConfirm();
  const conns = useAsync(async () => (await import('../../integrations/google')).connections(), []);
  const oauth = typeof chrome !== 'undefined' && Boolean(chrome.runtime.getManifest().oauth2?.client_id);
  return (
    <Section title="Connected services" icon={<Database size={13} />}>
      {!oauth && <Banner tone="amber">Google services need an OAuth client ID in this build (docs/google-oauth-setup.md). Everything else works without them.</Banner>}
      {SERVICES.map((s) => {
        const c = conns.data?.[s.id];
        return (
          <div className="setting" key={s.id}>
            {s.icon}
            <div className="grow"><div>{s.label} {c && <span className="badge green">Connected</span>}</div><div className="faint">{c ? `Since ${fmtDate(c.connectedAt)}${c.write ? ' · can create items' : ' · read-only'}` : s.desc}</div></div>
            {c ? (
              <button className="btn sm" onClick={async () => {
                if (!(await confirm({ title: `Disconnect ${s.label}?`, body: 'Day In Life will drop its access token and revoke the grant at Google. Google revokes access for all Day In Life Google features at once, so you may need to reconnect others.', confirm: 'Disconnect', danger: true }))) return;
                await (await import('../../integrations/google')).disconnect(s.id);
                conns.reload();
                toast(`${s.label} disconnected`);
              }}>Disconnect</button>
            ) : (
              <button className="btn sm primary" disabled={!oauth} onClick={async () => { try { await (await import('../../integrations/google')).connect(s.id); conns.reload(); toast(`${s.label} connected`); } catch (e) { toast(errText(e), true); } }}>Connect</button>
            )}
          </div>
        );
      })}
    </Section>
  );
}

function AiPrivacy() {
  const nav = useNav();
  const s = useSettings();
  const local = useLocalModel();
  return (
    <Section title="AI processing" icon={<Cpu size={13} />}>
      <div className="setting">
        <Cpu size={16} />
        <div className="grow"><div>On-device AI (Gemini Nano)</div><div className="faint">{local === 'available' ? 'Ready' : local === 'downloadable' ? 'Not downloaded yet' : local === 'downloading' ? 'Downloading…' : 'Not available in this browser'}</div></div>
        <button className="btn sm" onClick={() => nav.go('lab')}>{local === 'available' ? 'Test' : 'Set up'}</button>
      </div>
      <div className="setting">
        <Cloud size={16} />
        <div className="grow"><div>Allow cloud AI</div><div className="faint">Used for conversations, web research and when on-device AI isn’t available. Personal data always asks first; highly sensitive data never leaves the device.</div></div>
        <Switch label="Allow cloud AI" checked={s.cloudAiEnabled} onChange={async (v) => { await updateSettings({ cloudAiEnabled: v }); await audit('settings', { cloudAi: v }); }} />
      </div>
      <details className="small" style={{ marginTop: 6 }}>
        <summary className="muted" style={{ cursor: 'pointer' }}>Processing rules</summary>
        <table className="compare" style={{ marginTop: 6 }}><tbody>
          <tr><th>Scam & suspicious message checks</th><td>On-device only</td></tr>
          <tr><th>Reminder parsing, email classification</th><td>On-device only (or built-in rules)</td></tr>
          <tr><th>Identity, health, financial documents</th><td>On-device only</td></tr>
          <tr><th>Invoices, receipts, personal questions</th><td>On-device; cloud only with your approval</td></tr>
          <tr><th>Public web pages you save</th><td>On-device first; cloud fallback allowed</td></tr>
          <tr><th>Conversations, news & price research, PDFs</th><td>Cloud (not supported on-device), with approval for personal data</td></tr>
        </tbody></table>
      </details>
    </Section>
  );
}

function Sync() {
  const toast = useToast();
  const s = useSettings();
  const q = useAsync(async () => (await import('../../data/sync')).queueSummary(), [s.cloudSyncEnabled]);
  return (
    <Section title="Cloud sync" icon={<RefreshCw size={13} />}>
      <div className="setting">
        <Cloud size={16} />
        <div className="grow"><div>Sync to Firestore</div><div className="faint">Off by default. Confidential and highly sensitive records are encrypted on this device before upload; the server can’t read them.</div></div>
        <Switch label="Cloud sync" disabled={!cloudConfigured} checked={s.cloudSyncEnabled} onChange={async (v) => { await updateSettings({ cloudSyncEnabled: v }); await audit('settings', { sync: v }); if (v) { const n = await (await import('../../data/sync')).enqueueExisting(); q.reload(); if (n) toast(`${n} existing records queued for sync`); } }} />
      </div>
      {s.cloudSyncEnabled && (
        <>
          <div className="chips" style={{ margin: '8px 0' }}>
            {(Object.keys(KIND_LABEL) as RecordKind[]).map((k) => (
              <button key={k} className="chip" aria-pressed={s.syncCategories[k]} onClick={() => void updateSettings({ syncCategories: { ...s.syncCategories, [k]: !s.syncCategories[k] } })}>{KIND_LABEL[k]}</button>
            ))}
          </div>
          <div className="row">
            <span className="faint grow">{q.data ? `${q.data.pending} pending · ${q.data.done} synced · ${q.data.waiting_vault} waiting for vault · ${q.data.conflict} conflicts · ${q.data.failed} failed${q.data.lastError ? ` · last error: ${q.data.lastError}` : ''}` : '…'}</span>
            <button className="btn sm" onClick={async () => { try { const m = await import('../../data/sync'); await m.enqueueExisting(); await m.processQueue(); const r = await m.pull(); q.reload(); toast(`Synced · ${r.applied} updates received${r.skippedLocked ? ` · ${r.skippedLocked} need vault unlock` : ''}`); } catch (e) { toast(errText(e), true); } }}>Sync now</button>
          </div>
        </>
      )}
    </Section>
  );
}

function VaultSettings() {
  const s = useSettings();
  const unlocked = useVaultUnlocked();
  return (
    <Section title="Vault" icon={<Lock size={13} />}>
      <div className="setting">
        <Lock size={16} />
        <div className="grow"><div>Auto-lock after inactivity</div><div className="faint">The key is held in memory only and is dropped on lock or when the panel closes.</div></div>
        <select className="select" style={{ width: 'auto' }} value={s.vaultAutoLockMinutes} onChange={(e) => void updateSettings({ vaultAutoLockMinutes: Number(e.target.value) })} aria-label="Auto-lock minutes">
          {[1, 5, 15, 30, 60].map((m) => <option key={m} value={m}>{m} min</option>)}
        </select>
      </div>
      {unlocked && <button className="btn sm" onClick={lockVault}><Lock size={13} /> Lock now</button>}
    </Section>
  );
}

function Data() {
  const toast = useToast();
  const confirm = useConfirm();
  const [kind, setKind] = useState<RecordKind>('saved');
  const demo = useAsync(hasDemoData, []);
  return (
    <Section title="Your data" icon={<ShieldCheck size={13} />}>
      <div className="setting">
        <Download size={16} /><div className="grow"><div>Export everything</div><div className="faint">JSON file with your records, links and privacy log. Unlock the vault first to include encrypted records in readable form.</div></div>
        <button className="btn sm" onClick={async () => { const blob = await exportData(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `daylife-export-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }}>Export</button>
      </div>
      <div className="setting">
        <Trash2 size={16} /><div className="grow"><div>Delete a category</div></div>
        <select className="select" style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value as RecordKind)} aria-label="Category to delete">{(Object.keys(KIND_LABEL) as RecordKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>
        <button className="btn sm danger" onClick={async () => { if (await confirm({ title: `Delete all ${KIND_LABEL[kind].toLowerCase()}?`, body: 'This permanently deletes them from this device (and queues deletion for cloud sync if enabled).', confirm: 'Delete', danger: true })) toast(`Deleted ${await deleteCategory(kind)} records`); }}>Delete</button>
      </div>
      <div className="setting">
        <Database size={16} /><div className="grow"><div>Demo data</div><div className="faint">Sample records clearly marked DEMO.</div></div>
        {demo.data ? <button className="btn sm" onClick={async () => { toast(`Removed ${await resetDemoData()} demo records`); demo.reload(); }}>Remove demo data</button> : <button className="btn sm" onClick={async () => { await loadDemoData(); demo.reload(); toast('Demo data loaded'); }}>Load demo data</button>}
      </div>
      <div className="setting">
        <Trash2 size={16} /><div className="grow"><div>Erase this device</div><div className="faint">Deletes every local record, vault key, cache and log.</div></div>
        <button className="btn sm danger" onClick={async () => { if (await confirm({ title: 'Erase all Day In Life data on this device?', body: 'This cannot be undone. Export first if you want a copy. Cloud data (if any) is not affected.', confirm: 'Erase device', danger: true })) { await wipeLocal(); location.reload(); } }}>Erase</button>
      </div>
      {cloudConfigured && (
        <div className="setting">
          <UserX size={16} /><div className="grow"><div>Delete account</div><div className="faint">Deletes your cloud records, files and Firebase account, then erases this device.</div></div>
          <button className="btn sm danger" onClick={async () => { if (await confirm({ title: 'Delete your Day In Life account?', body: 'All cloud data and your account will be permanently deleted, and this device will be erased.', confirm: 'Delete account', danger: true })) { try { await deleteAccount(); location.reload(); } catch (e) { toast(errText(e), true); } }}}>Delete</button>
        </div>
      )}
    </Section>
  );
}

function ActivityLog() {
  const log = useAsync(() => listAudit(60), []);
  return (
    <Section title="Privacy activity log" icon={<History size={13} />}>
      <div className="faint" style={{ marginBottom: 6 }}>What happened, never what was said: entries record categories and where AI ran, not content.</div>
      <div style={{ maxHeight: 260, overflowY: 'auto' }}>
        <table className="compare"><tbody>
          {log.data?.map((e) => (
            <tr key={e.id}><td className="faint" style={{ whiteSpace: 'nowrap' }}>{new Date(e.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td><b>{e.type}</b> <span className="faint">{Object.entries(e.detail).map(([k, v]) => `${k}=${v}`).join(' ')}</span></td></tr>
          ))}
        </tbody></table>
        {log.data?.length === 0 && <span className="faint">No activity yet.</span>}
      </div>
      <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={log.reload}>Refresh</button>
    </Section>
  );
}

function Appearance() {
  const s = useSettings();
  return (
    <Section title="Appearance" icon={<Moon size={13} />}>
      <div className="seg" role="group" aria-label="Theme">
        {(['system', 'light', 'dark'] as const).map((t) => <button key={t} aria-pressed={s.theme === t} onClick={() => void updateSettings({ theme: t })}>{t[0]!.toUpperCase() + t.slice(1)}</button>)}
      </div>
      <div className="faint" style={{ marginTop: 8 }}>Day In Life {chrome.runtime.getManifest().version}{isDevBuild ? ' · development build' : ''} · Shortcut <span className="kbd">Alt</span>+<span className="kbd">Shift</span>+<span className="kbd">D</span></div>
    </Section>
  );
}
