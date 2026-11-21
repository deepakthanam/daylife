import { useMemo, useRef, useState } from 'react';
import { FilePlus2, FileText, ImageUp, KeyRound, Lock, LockOpen, Paperclip, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { useNav } from '../App';
import { useAsync, useRecords, useVaultUnlocked } from '../hooks';
import { Banner, ClassBadge, DueBadge, Empty, errText, Sheet, Spinner, TransparencyBar, useToast } from '../ui';
import { isVaultConfigured, lockVault, recoverVault, setupVault, unlockVault } from '../../data/crypto';
import { audit, classify, createRecord, isLocked, saveEncryptedBlob } from '../../data/repository';
import { keywordRetriever } from '../../data/search';
import { runAi, type Transparency } from '../../ai/engine';
import { prompts } from '../../ai/prompts';
import type { SchemaOutput } from '../../ai/schemas';
import { plausibleDate } from '../../core/deterministic';
import { DOC_CATEGORIES, type LifeRecord } from '../../shared/types';
import { b64 } from '../../data/crypto';

const CAT_LABEL: Record<(typeof DOC_CATEGORIES)[number], string> = {
  identity: 'Identity', financial: 'Financial', health: 'Health', property: 'Property', vehicle: 'Vehicle', insurance: 'Insurance',
  receipts: 'Shopping & receipts', education: 'Education', career: 'Career', travel: 'Travel', personal: 'Personal', other: 'Other',
};

export default function Vault() {
  const configured = useAsync(isVaultConfigured, []);
  const unlocked = useVaultUnlocked();
  if (configured.loading) return <Spinner />;
  return (
    <div>
      <div className="row between">
        <h1 className="page-title">Vault</h1>
        {unlocked && <button className="btn sm" onClick={lockVault}><Lock size={13} /> Lock</button>}
      </div>
      <p className="page-sub">Private documents and records. Highly sensitive items are encrypted on this device with your passphrase.</p>
      {!configured.data ? <Setup onDone={configured.reload} /> : !unlocked ? <Unlock /> : null}
      <Documents />
    </div>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (code) {
    return (
      <div className="card stack">
        <div className="card-head"><KeyRound size={16} /><h3>Save your recovery code</h3></div>
        <p className="muted small" style={{ margin: 0 }}>This is the only way to recover the vault if you forget your passphrase. Day In Life cannot recover it for you — no copy is stored anywhere else.</p>
        <div className="recovery" aria-label="Recovery code">{code}</div>
        <div className="row">
          <button className="btn sm" onClick={() => void navigator.clipboard.writeText(code)}>Copy</button>
          <label className="check small"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I’ve stored it somewhere safe (offline)</label>
        </div>
        <button className="btn primary" disabled={!saved} onClick={() => { setCode(null); onDone(); }}>Done</button>
      </div>
    );
  }
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault();
      setErr(null);
      if (p1 !== p2) return setErr('Passphrases don’t match');
      setBusy(true);
      try {
        const r = await setupVault(p1);
        await audit('vault.setup', {});
        setCode(r.recoveryCode);
      } catch (x) {
        setErr(errText(x));
      } finally {
        setBusy(false);
      }
    }}>
      <div className="card-head"><ShieldCheck size={16} /><h3>Create your private vault</h3></div>
      <p className="muted small" style={{ margin: 0 }}>Choose a passphrase (10+ characters). It encrypts identity, health and financial documents and file attachments with AES-256-GCM. It never leaves this device.</p>
      <label className="field"><span>Passphrase</span><input className="input" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></label>
      <label className="field"><span>Confirm passphrase</span><input className="input" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></label>
      {err && <Banner tone="red">{err}</Banner>}
      <button className="btn primary" disabled={p1.length < 10 || busy}>{busy ? <span className="spinner" /> : <Lock size={14} />} Create vault</button>
    </form>
  );
}

function Unlock() {
  const [p, setP] = useState('');
  const [mode, setMode] = useState<'unlock' | 'recover'>('unlock');
  const [code, setCode] = useState('');
  const [np, setNp] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (mode === 'unlock') await unlockVault(p);
      else await recoverVault(code, np);
      await audit('vault.unlock', { method: mode });
    } catch (x) {
      setErr(errText(x));
    } finally {
      setBusy(false);
      setP('');
    }
  };
  return (
    <form className="card stack" onSubmit={(e) => void go(e)}>
      <div className="card-head"><Lock size={16} /><h3>{mode === 'unlock' ? 'Vault locked' : 'Recover vault'}</h3></div>
      {mode === 'unlock' ? (
        <label className="field"><span>Passphrase</span><input className="input" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} autoFocus /></label>
      ) : (
        <>
          <label className="field"><span>Recovery code</span><input className="input mono" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <label className="field"><span>New passphrase</span><input className="input" type="password" autoComplete="new-password" value={np} onChange={(e) => setNp(e.target.value)} /></label>
        </>
      )}
      {err && <Banner tone="red">{err}</Banner>}
      <div className="row between">
        <button type="button" className="btn ghost sm" onClick={() => setMode(mode === 'unlock' ? 'recover' : 'unlock')}>{mode === 'unlock' ? 'Forgot passphrase?' : 'Back to unlock'}</button>
        <button className="btn primary" disabled={busy || (mode === 'unlock' ? !p : !code || np.length < 10)}>{busy ? <span className="spinner" /> : <LockOpen size={14} />} {mode === 'unlock' ? 'Unlock' : 'Recover'}</button>
      </div>
      <div className="faint">The vault locks automatically after inactivity and whenever this panel closes.</div>
    </form>
  );
}

function Documents() {
  const nav = useNav();
  const { records } = useRecords('document');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [adding, setAdding] = useState(false);
  const unlocked = useVaultUnlocked();
  const docs = records.filter((r): r is Extract<LifeRecord, { kind: 'document' }> => !isLocked(r));
  const locked = records.length - docs.length;
  const shown = useMemo(() => {
    const byCat = docs.filter((d) => cat === 'all' || d.data.category === cat);
    return q.trim() ? keywordRetriever.search(q, byCat, 50).map((h) => h.record as (typeof docs)[number]) : byCat.sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  }, [docs, q, cat]);
  const counts = new Map<string, number>();
  for (const d of docs) counts.set(d.data.category, (counts.get(d.data.category) ?? 0) + 1);

  return (
    <>
      <div className="row" style={{ marginTop: 14 }}>
        <div className="grow" style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-3)' }} />
          <input className="input" style={{ paddingLeft: 30 }} placeholder="Search documents" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" />
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}><FilePlus2 size={15} /> Add</button>
      </div>
      <div className="chips" style={{ marginTop: 10 }}>
        <button className="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>All {docs.length}</button>
        {DOC_CATEGORIES.filter((c) => counts.get(c)).map((c) => <button key={c} className="chip" aria-pressed={cat === c} onClick={() => setCat(c)}>{CAT_LABEL[c]} {counts.get(c)}</button>)}
      </div>
      {locked > 0 && <div style={{ marginTop: 10 }}><Banner icon={<Lock size={16} />}>{locked} encrypted record{locked > 1 ? 's' : ''} hidden. Unlock to view.</Banner></div>}
      <div className="card flush" style={{ marginTop: 10 }}>
        {shown.length === 0 ? (
          <Empty icon={<FileText size={20} />} title={docs.length ? 'No matches' : 'No documents yet'} action={!docs.length && <button className="btn" onClick={() => setAdding(true)}>Add your first document</button>}>
            {!docs.length && 'Add policies, receipts, warranties or IDs. Day In Life tracks expiry dates and links them to your assets.'}
          </Empty>
        ) : (
          <ul className="list">
            {shown.map((d) => (
              <li key={d.id} className="item clickable" onClick={() => nav.openRecord(d.id)}>
                <div className="ico">{d.data.file ? <Paperclip size={15} /> : <FileText size={15} />}</div>
                <div className="grow">
                  <div className="title">{d.title} {d.demo && <span className="badge outline">DEMO</span>}</div>
                  <div className="meta">{CAT_LABEL[d.data.category]} · {d.data.docType}{d.data.issuer ? ` · ${d.data.issuer}` : ''}</div>
                </div>
                <div className="end">{d.data.expiryDate && <DueBadge iso={d.data.expiryDate} prefix="Expires " />}{d.classification === 'HIGHLY_SENSITIVE' && <ClassBadge c={d.classification} />}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {adding && <AddDocument onClose={() => setAdding(false)} unlocked={unlocked} />}
    </>
  );
}

type DocForm = SchemaOutput<'document'> & { title: string; notes?: string };

function AddDocument({ onClose, unlocked }: { onClose: () => void; unlocked: boolean }) {
  const toast = useToast();
  const [f, setF] = useState<DocForm>({ title: '', docType: '', category: 'other' });
  const [file, setFile] = useState<File | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [t, setT] = useState<Transparency | null>(null);
  const [by, setBy] = useState<LifeRecord['provenance']['by']>('user');
  const fileRef = useRef<HTMLInputElement>(null);
  const cls = classify('document', { category: f.category });
  const needsVault = cls === 'HIGHLY_SENSITIVE' || !!file;

  const apply = (d: SchemaOutput<'document'>, tr: Transparency) => {
    setF((old) => ({ ...old, ...d, title: old.title || `${d.docType}${d.issuer ? ` — ${d.issuer}` : ''}`, expiryDate: plausibleDate(d.expiryDate), issueDate: plausibleDate(d.issueDate) }));
    setT(tr);
    setBy(tr.route === 'deterministic' ? 'deterministic' : tr.route);
  };
  const fromText = async () => {
    setBusy('text');
    try {
      const r = await runAi({ op: 'extract_document', schema: 'document', prompt: prompts.document(paste), dataClasses: [cls === 'HIGHLY_SENSITIVE' ? cls : 'CONFIDENTIAL'], payloadSummary: `Pasted document text (${paste.length} characters)` });
      apply(r.data, r.t);
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusy(null);
    }
  };
  const fromFile = async (fl: File) => {
    const isImg = fl.type === 'image/png' || fl.type === 'image/jpeg';
    const isPdf = fl.type === 'application/pdf';
    if (!isImg && !isPdf) return toast('Details can be read from JPEG, PNG or (with cloud consent) PDF files', true);
    if (fl.size > 8 * 1024 * 1024) return toast('File too large to analyse (max 8 MB)', true);
    setBusy('file');
    try {
      const base64 = b64.encode(new Uint8Array(await fl.arrayBuffer()));
      const r = await runAi({
        op: isPdf ? 'analyze_pdf' : 'extract_image', schema: 'document', prompt: prompts.image(), image: { mimeType: fl.type as 'image/png', base64 },
        dataClasses: [cls === 'HIGHLY_SENSITIVE' ? cls : 'CONFIDENTIAL'], payloadSummary: `The file “${fl.name}” (${Math.round(fl.size / 1024)} KB)`,
      });
      apply(r.data, r.t);
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    setBusy('save');
    try {
      let fileMeta: { blobId: string; name: string; mime: string; size: number } | undefined;
      if (file) fileMeta = { blobId: await saveEncryptedBlob(new Uint8Array(await file.arrayBuffer())), name: file.name.slice(0, 255), mime: file.type.slice(0, 100) || 'application/octet-stream', size: file.size };
      const { title, notes, ...data } = f;
      await createRecord({ kind: 'document', title: title || f.docType || 'Document', provenance: { by }, data: { ...data, notes, docType: f.docType || 'Document', file: fileMeta } });
      toast('Document saved');
      onClose();
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusy(null);
    }
  };
  const set = <K extends keyof DocForm>(k: K, v: DocForm[K]) => setF({ ...f, [k]: v });

  return (
    <Sheet title="Add document" icon={<FilePlus2 size={18} />} onClose={onClose} actions={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!(f.title || f.docType) || busy !== null || (needsVault && !unlocked)} onClick={() => void save()}>Save document</button>
    </>}>
      <div className="stack">
        {needsVault && !unlocked && <Banner tone="amber">{file ? 'Attachments are always encrypted.' : `${CAT_LABEL[f.category]} documents are highly sensitive.`} Unlock or create the vault first.</Banner>}
        <div className="card soft stack">
          <div className="row"><Sparkles size={14} /><b className="small">Fill in automatically</b></div>
          <textarea className="textarea" placeholder="Paste text from the document…" value={paste} onChange={(e) => setPaste(e.target.value)} style={{ minHeight: 60 }} />
          <div className="row wrap">
            <button className="btn sm" disabled={!paste.trim() || busy !== null} onClick={() => void fromText()}>{busy === 'text' ? <span className="spinner" /> : <Sparkles size={13} />} Extract from text</button>
            <button className="btn sm" disabled={busy !== null} onClick={() => fileRef.current?.click()}>{busy === 'file' ? <span className="spinner" /> : <ImageUp size={13} />} From photo / PDF</button>
            <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg,application/pdf" onChange={(e) => { const fl = e.target.files?.[0]; if (fl) { setFile(fl); void fromFile(fl); } e.target.value = ''; }} />
          </div>
          <div className="faint">Photos (JPEG/PNG) are read on-device. PDFs can’t be read on-device, so they need cloud AI and your approval; identity, health and financial PDFs are never sent.</div>
          {t && <TransparencyBar t={t} stored={false} />}
        </div>
        <div className="form-grid">
          <label className="field full"><span>Title</span><input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></label>
          <label className="field"><span>Category</span><select className="select" value={f.category} onChange={(e) => set('category', e.target.value as DocForm['category'])}>{DOC_CATEGORIES.map((c) => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}</select></label>
          <label className="field"><span>Type</span><input className="input" value={f.docType} placeholder="e.g. Passport, Policy" onChange={(e) => set('docType', e.target.value)} /></label>
          <label className="field"><span>Issuer</span><input className="input" value={f.issuer ?? ''} onChange={(e) => set('issuer', e.target.value || undefined)} /></label>
          <label className="field"><span>Owner</span><input className="input" value={f.owner ?? ''} onChange={(e) => set('owner', e.target.value || undefined)} /></label>
          <label className="field"><span>Issued</span><input className="input" type="date" value={f.issueDate ?? ''} onChange={(e) => set('issueDate', e.target.value || undefined)} /></label>
          <label className="field"><span>Expires</span><input className="input" type="date" value={f.expiryDate ?? ''} onChange={(e) => set('expiryDate', e.target.value || undefined)} /></label>
          <label className="field"><span>Reference no.</span><input className="input" value={f.referenceNumber ?? ''} onChange={(e) => set('referenceNumber', e.target.value || undefined)} /></label>
          <label className="field"><span>Amount</span><input className="input" type="number" min={0} value={f.amount ?? ''} onChange={(e) => set('amount', e.target.value === '' ? undefined : Number(e.target.value))} /></label>
          <label className="field full"><span>Notes (e.g. where the original is kept)</span><textarea className="textarea" value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} style={{ minHeight: 60 }} /></label>
        </div>
        {file && <div className="row small"><Paperclip size={14} /> {file.name} · {Math.round(file.size / 1024)} KB · encrypted on save <button className="btn sm ghost" onClick={() => setFile(null)}>Remove</button></div>}
        {!file && <button className="btn sm" onClick={() => { const i = document.createElement('input'); i.type = 'file'; i.onchange = () => i.files?.[0] && setFile(i.files[0]); i.click(); }}><Paperclip size={13} /> Attach a file (any type, encrypted)</button>}
        <div className="row faint"><span>Classification:</span><ClassBadge c={cls} /></div>
      </div>
    </Sheet>
  );
}
