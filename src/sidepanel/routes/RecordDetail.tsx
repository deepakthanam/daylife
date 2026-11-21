import { useEffect, useState } from 'react';
import { BellPlus, CheckCircle2, ExternalLink, Link2, Lock, Paperclip, ShoppingCart, Trash2 } from 'lucide-react';
import { useNav } from '../App';
import { useAsync, useRecords } from '../hooks';
import { Banner, ClassBadge, DueBadge, errText, fmtDate, money, Sheet, Spinner, useConfirm, useToast } from '../ui';
import { ReminderSheet } from '../components/ReminderSheet';
import { createRecord, getRecord, isLocked, link, readEncryptedBlob, relationsOf, updateRecord } from '../../data/repository';
import { executeAction } from '../../core/actions';
import type { LifeRecord, Relation } from '../../shared/types';

const REL_LABEL: Record<Relation['type'], string> = {
  document_of_asset: 'Document for', bill_of_subscription: 'Bill of', purchase_created_asset: 'Purchase of', reminder_for: 'Reminder for',
  event_with_person: 'Event with', email_references: 'Email about', insurance_of_asset: 'Insurance for', warranty_of_asset: 'Warranty for',
  resource_for_goal: 'Resource for', related: 'Related to',
};

export default function RecordDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const nav = useNav();
  const toast = useToast();
  const confirm = useConfirm();
  const { records } = useRecords();
  const rec = records.find((r) => r.id === id);
  const rels = useAsync(() => relationsOf(id), [id, rec && !isLocked(rec) ? rec.version : 0]);
  const [reminder, setReminder] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);

  if (!rec) return <Sheet title="Record" onClose={onClose}><Spinner /></Sheet>;
  if (isLocked(rec)) return <Sheet title="Locked record" onClose={onClose} icon={<Lock size={18} />}><Banner>This record is encrypted. Unlock the vault to view it.</Banner><div className="sheet-actions"><button className="btn primary" onClick={() => { onClose(); nav.go('vault'); }}>Go to Vault</button></div></Sheet>;

  const del = async () => {
    if (!(await confirm({ title: 'Delete this record?', body: <>“{rec.title}” and its links will be permanently deleted from this device{rec.syncEnabled !== false ? ' (and from cloud sync if enabled)' : ''}.</>, confirm: 'Delete', danger: true }))) return;
    try {
      toast((await executeAction('delete_record', { id: rec.id }, { origin: 'user', confirmed: true })).message);
      onClose();
    } catch (e) {
      toast(errText(e), true);
    }
  };
  const openFile = async () => {
    if (rec.kind !== 'document' || !rec.data.file) return;
    try {
      const bytes = await readEncryptedBlob(rec.data.file.blobId);
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: rec.data.file.mime }));
      setFileUrl(url);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      toast(errText(e), true);
    }
  };
  const pay = async () => {
    if (rec.kind !== 'bill' || !rec.data.paymentUrl) return;
    const host = new URL(rec.data.paymentUrl).hostname;
    if (!(await confirm({ title: 'Open payment provider?', body: <>Day In Life will open <b>{host}</b> in a new tab. It never makes payments or fills in payment details. Check the address before paying.</>, confirm: `Open ${host}` }))) return;
    try {
      toast((await executeAction('open_payment_page', { url: rec.data.paymentUrl }, { origin: 'user', confirmed: true })).message);
    } catch (e) {
      toast(errText(e), true);
    }
  };
  const markPurchased = async () => {
    if (rec.kind !== 'saved' || !rec.data.product) return;
    const p = rec.data.product;
    const today = new Date().toISOString().slice(0, 10);
    const asset = await createRecord({ kind: 'asset', title: p.name.slice(0, 120), data: { category: 'electronics', make: p.brand, purchaseDate: today, price: p.price, currency: p.currency, serviceHistory: [] } });
    const purchase = await createRecord({ kind: 'purchase', title: `${p.name}`.slice(0, 120), data: { merchant: p.merchant, amount: p.price, currency: p.currency, date: today } });
    await link(purchase.id, asset.id, 'purchase_created_asset');
    await updateRecord(rec, { data: { status: 'decided' } });
    toast('Recorded purchase and added it to your assets');
  };

  const fields = Object.entries(rec.data as Record<string, unknown>).filter(([k, v]) => v !== undefined && v !== '' && k !== 'file' && k !== 'serviceHistory' && k !== 'product' && k !== 'excerpt' && !(Array.isArray(v) && v.length === 0));
  const fmt = (k: string, v: unknown): string => {
    if (typeof v === 'number' && /amount|price/i.test(k)) return money(v, (rec.data as { currency?: string }).currency);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return fmtDate(v, v.length > 10);
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    return String(v);
  };

  return (
    <Sheet title={rec.title} onClose={onClose}>
      <div className="stack">
        <div className="row wrap">
          <span className="badge">{rec.kind}</span>
          <ClassBadge c={rec.classification} />
          {rec.demo && <span className="badge outline">DEMO DATA</span>}
          <DueBadge iso={rec.dueAt} />
        </div>
        <table className="compare"><tbody>
          {fields.map(([k, v]) => <tr key={k}><th style={{ width: '38%' }}>{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</th><td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{fmt(k, v)}</td></tr>)}
          {rec.kind === 'saved' && rec.data.product && Object.entries(rec.data.product).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)).map(([k, v]) => <tr key={k}><th>{k}</th><td>{Array.isArray(v) ? v.join(', ') : k === 'price' ? money(v as number, rec.data.product?.currency) : String(v)}</td></tr>)}
          {rec.kind === 'asset' && rec.data.serviceHistory.map((s, i) => <tr key={i}><th>service {fmtDate(s.date)}</th><td>{s.note}</td></tr>)}
        </tbody></table>
        <div className="faint">
          Source: {rec.source.type}{rec.source.url && <> · <a href={rec.source.url} target="_blank" rel="noreferrer">{new URL(rec.source.url).hostname}</a></>}
          {rec.source.type === 'gmail' && rec.source.ref && <> · <a href={`https://mail.google.com/mail/u/0/#all/${rec.source.ref}`} target="_blank" rel="noreferrer">open email</a></>}
          {' '}· Values by: {rec.provenance.by.replace('_', '-')} · Updated {fmtDate(rec.updatedAt, true)}
        </div>

        <div>
          <div className="section-title" style={{ marginTop: 6 }}><span className="grow">Connected records</span><button className="btn sm ghost" onClick={() => setLinking(true)}><Link2 size={13} /> Link</button></div>
          {rels.data?.length ? (
            <ul className="list card flush">
              {rels.data.map((r) => {
                const otherId = r.from === id ? r.to : r.from;
                const other = records.find((x) => x.id === otherId);
                return (
                  <li key={r.id} className="item clickable" onClick={() => nav.openRecord(otherId)}>
                    <div className="ico"><Link2 size={14} /></div>
                    <div className="grow"><div className="title">{other && !isLocked(other) ? other.title : 'Locked record'}</div><div className="meta">{r.from === id ? REL_LABEL[r.type] : `${REL_LABEL[r.type]} this`}</div></div>
                  </li>
                );
              })}
            </ul>
          ) : <div className="faint">No connections yet.</div>}
        </div>

        <div className="row wrap">
          {rec.kind === 'bill' && rec.data.status === 'pending' && <button className="btn sm" onClick={() => void updateRecord(rec, { data: { status: 'paid', paidOn: new Date().toISOString().slice(0, 10) } }).then(() => toast('Marked as paid'))}><CheckCircle2 size={13} /> Mark paid</button>}
          {rec.kind === 'bill' && rec.data.paymentUrl && rec.data.status === 'pending' && <button className="btn sm" onClick={() => void pay()}><ExternalLink size={13} /> Pay with provider</button>}
          {rec.kind === 'document' && rec.data.file && <button className="btn sm" onClick={() => void openFile()}><Paperclip size={13} /> Open {rec.data.file.name.slice(0, 24)}</button>}
          {rec.kind === 'reminder' && rec.data.status === 'scheduled' && <button className="btn sm" onClick={() => void updateRecord(rec, { data: { status: 'dismissed' } }).then(() => chrome.alarms.clear(`rem:${rec.id}`))}>Dismiss</button>}
          {rec.kind === 'saved' && rec.data.subtype === 'product' && rec.data.status !== 'decided' && <button className="btn sm" onClick={() => void markPurchased()}><ShoppingCart size={13} /> I bought this</button>}
          {rec.kind === 'saved' && rec.data.url && <a className="btn sm" href={rec.data.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>}
          {rec.dueAt && rec.kind !== 'reminder' && <button className="btn sm" onClick={() => setReminder(`Remind me about ${rec.title} on ${rec.dueAt!.slice(0, 10)}`)}><BellPlus size={13} /> Remind me</button>}
          <button className="btn sm danger" onClick={() => void del()}><Trash2 size={13} /> Delete</button>
        </div>
      </div>
      {reminder && <ReminderSheet text={reminder} onClose={() => setReminder(null)} />}
      {linking && <LinkPicker rec={rec} onClose={() => { setLinking(false); rels.reload(); }} />}
    </Sheet>
  );
}

function LinkPicker({ rec, onClose }: { rec: LifeRecord; onClose: () => void }) {
  const { records } = useRecords();
  const toast = useToast();
  const [target, setTarget] = useState('');
  const options = records.filter((r): r is LifeRecord => !isLocked(r) && r.id !== rec.id);
  const type: Relation['type'] =
    rec.kind === 'document' && options.find((o) => o.id === target)?.kind === 'asset' ? (rec.data.category === 'insurance' ? 'insurance_of_asset' : 'document_of_asset')
      : rec.kind === 'bill' && options.find((o) => o.id === target)?.kind === 'subscription' ? 'bill_of_subscription'
        : 'related';
  return (
    <Sheet title="Link to another record" onClose={onClose} actions={<>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!target} onClick={async () => { await link(rec.id, target, type); toast('Linked'); onClose(); }}>Link</button>
    </>}>
      <select className="select" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Record to link">
        <option value="">Choose a record…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.kind}: {o.title}</option>)}
      </select>
      {target && <div className="faint" style={{ marginTop: 6 }}>Relationship: {REL_LABEL[type].toLowerCase()}</div>}
    </Sheet>
  );
}

export { getRecord };
