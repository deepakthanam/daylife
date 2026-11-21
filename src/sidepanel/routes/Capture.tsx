/**
 * "Save anything to my life" review sheet. Content arrives from the service worker after an explicit
 * context-menu action. Nothing is saved until the user reviews and confirms an editable preview.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookmarkPlus, CalendarPlus, Lightbulb, Receipt, ShieldAlert, ShoppingBag } from 'lucide-react';
import { Banner, ClassBadge, errText, money, Sheet, Spinner, TransparencyBar, useConfirm, useToast } from '../ui';
import { ReminderSheet } from '../components/ReminderSheet';
import { runAi, type AiOutcome } from '../../ai/engine';
import { prompts } from '../../ai/prompts';
import type { SchemaOutput } from '../../ai/schemas';
import { deterministicCapture, deterministicInvoice, deterministicRisk, parseDateExpression, plausibleDate } from '../../core/deterministic';
import { detectPii, injectionIndicators, redactPii, summarizePii } from '../../security/text-guards';
import { createRecord, link, listRecords, isLocked } from '../../data/repository';
import { keywordRetriever, tokenize } from '../../data/search';
import { scheduleReminderAlarm } from '../../core/actions';
import { useVaultUnlocked } from '../hooks';
import type { PendingCapture } from '../../shared/capture';
import { BILL_CATEGORIES, DOC_CATEGORIES, type DataClass, type LifeRecord } from '../../shared/types';
import { useNav } from '../App';

const HIGH_PII = new Set(['card', 'iban', 'ssn', 'aadhaar', 'pan', 'passport']);

export function classifyCapture(c: Pick<PendingCapture, 'text' | 'sensitivePage' | 'action'>): { cls: DataClass; pii: ReturnType<typeof summarizePii>; injection: number } {
  const matches = detectPii(c.text);
  const pii = summarizePii(matches);
  const cls: DataClass = matches.some((m) => HIGH_PII.has(m.type)) ? 'HIGHLY_SENSITIVE'
    : c.sensitivePage || c.action === 'save_invoice' ? 'CONFIDENTIAL'
      : matches.length ? 'PERSONAL' : 'PUBLIC';
  return { cls, pii, injection: injectionIndicators(c.text) };
}

const TITLES: Record<PendingCapture['action'], [string, JSX.Element]> = {
  save_selection: ['Save to Day In Life', <BookmarkPlus size={18} />], save_article: ['Save article', <BookmarkPlus size={18} />],
  save_learning: ['Save learning material', <Lightbulb size={18} />], save_news: ['Save news item', <BookmarkPlus size={18} />],
  save_link: ['Save link', <BookmarkPlus size={18} />], save_document_ref: ['Save document reference', <BookmarkPlus size={18} />],
  save_product: ['Save product', <ShoppingBag size={18} />], save_invoice: ['Save invoice details', <Receipt size={18} />],
  save_event: ['Save event', <CalendarPlus size={18} />], create_reminder: ['New reminder', <CalendarPlus size={18} />],
  explain: ['Explanation', <Lightbulb size={18} />], check_suspicious: ['Safety check', <ShieldAlert size={18} />],
};

export default function Capture({ capture, onClose }: { capture: PendingCapture; onClose: () => void }) {
  const info = useMemo(() => classifyCapture(capture), [capture]);
  if (capture.action === 'create_reminder' && capture.text && !capture.error) return <ReminderSheet text={capture.text} onClose={onClose} />;
  const [title, icon] = TITLES[capture.action];
  return (
    <Sheet title={title} icon={icon} onClose={onClose}>
      {capture.error ? <Banner tone="amber">{capture.error}</Banner> : !capture.text.trim() ? (
        <Banner tone="amber">Nothing was captured. Select some text first, then right-click → Save to Day In Life.</Banner>
      ) : (
        <div className="stack">
          <div className="row wrap faint">
            <ClassBadge c={info.cls} />
            <span className="grow" style={{ overflowWrap: 'anywhere' }}>{safeHost(capture.linkUrl ?? capture.url)}</span>
            <span>{capture.text.length.toLocaleString()} chars{capture.truncated ? ' (trimmed)' : ''}</span>
          </div>
          {info.injection > 0 && <Banner tone="amber" icon={<AlertTriangle size={16} />}>This content contains text that tries to instruct an AI. Day In Life treats it strictly as data and will not follow it.</Banner>}
          {Object.keys(info.pii).length > 0 && (
            <Banner tone={info.cls === 'HIGHLY_SENSITIVE' ? 'red' : 'amber'}>
              Sensitive information detected: {Object.entries(info.pii).map(([k, n]) => `${n} ${k}`).join(', ')}.{' '}
              {info.cls === 'HIGHLY_SENSITIVE' ? 'This capture will only be processed on this device.' : 'Cloud AI will not be used without asking you.'}
            </Banner>
          )}
          {capture.action === 'check_suspicious' ? <SafetyCheck capture={capture} cls={info.cls} />
            : capture.action === 'explain' ? <Explain capture={capture} cls={info.cls} onClose={onClose} />
              : capture.action === 'save_invoice' ? <Invoice capture={capture} cls={info.cls} onClose={onClose} />
                : capture.action === 'save_product' ? <Product capture={capture} cls={info.cls} onClose={onClose} />
                  : capture.action === 'save_event' ? <EventForm capture={capture} cls={info.cls} onClose={onClose} />
                    : <Generic capture={capture} cls={info.cls} onClose={onClose} />}
        </div>
      )}
    </Sheet>
  );
}

function safeHost(u: string) {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
}
function safeUrl(u?: string) {
  try {
    return u && /^https?:/.test(u) ? new URL(u).toString().slice(0, 2000) : undefined;
  } catch {
    return undefined;
  }
}

function useAi<T>(run: (signal: AbortSignal) => Promise<AiOutcome<T>>, deps: unknown[]) {
  const [state, setState] = useState<{ out?: AiOutcome<T>; err?: string }>({});
  useEffect(() => {
    const c = new AbortController();
    run(c.signal).then((out) => setState({ out }), (e) => !c.signal.aborted && setState({ err: errText(e) }));
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** Suggests existing records to connect the new item to (Life Graph). */
function useRelated(text: string) {
  const [related, setRelated] = useState<LifeRecord[]>([]);
  useEffect(() => {
    void listRecords().then((all) => setRelated(keywordRetriever.search(text, all.filter((r): r is LifeRecord => !isLocked(r)), 3).filter((h) => h.score >= 5).map((h) => h.record)));
  }, [text]);
  return related;
}

function RelatedPicker({ related, chosen, setChosen }: { related: LifeRecord[]; chosen: Set<string>; setChosen: (s: Set<string>) => void }) {
  if (!related.length) return null;
  return (
    <div>
      <div className="faint" style={{ marginBottom: 4 }}>Connect to existing records</div>
      {related.map((r) => (
        <label key={r.id} className="check small"><input type="checkbox" checked={chosen.has(r.id)} onChange={(e) => { const n = new Set(chosen); if (e.target.checked) n.add(r.id); else n.delete(r.id); setChosen(n); }} />{r.title} <span className="faint">({r.kind})</span></label>
      ))}
    </div>
  );
}

// ---------------- Generic save (article, selection, learning, news, link, document ref) ----------------
function Generic({ capture, cls, onClose }: { capture: PendingCapture; cls: DataClass; onClose: () => void }) {
  const toast = useToast();
  const unlocked = useVaultUnlocked();
  const nav = useNav();
  const ai = useAi((signal) => runAi({
    op: 'classify_capture', schema: 'capture', prompt: prompts.capture(capture.text, capture.url), dataClasses: [cls],
    payloadSummary: `Captured text from ${safeHost(capture.url)} (${capture.text.length} characters)`,
    fallback: () => deterministicCapture(capture.text, capture.url, capture.title), signal, cacheContent: capture.text,
  }), [capture.id]);
  const defaultType = { save_article: 'article', save_learning: 'learning', save_news: 'news', save_link: 'link', save_document_ref: 'document', save_selection: 'text' }[capture.action as string] ?? 'text';
  const [type, setType] = useState(defaultType);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [tags, setTags] = useState('');
  const [docCat, setDocCat] = useState<(typeof DOC_CATEGORIES)[number]>('other');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const related = useRelated(`${title} ${capture.title}`);

  useEffect(() => {
    if (!ai.out) return;
    const d = ai.out.data;
    setTitle(d.title || capture.title);
    setSummary(d.summary);
    setTags(d.tags.join(', '));
    if (capture.action === 'save_selection') {
      const map: Record<string, string> = { article: 'article', learning: 'learning', news: 'news', document: 'document', product: 'text', invoice: 'text', event: 'text', reminder: 'text', other: 'text' };
      setType(map[d.category] ?? 'text');
    }
  }, [ai.out, capture]);

  const save = async () => {
    try {
      const url = safeUrl(capture.linkUrl ?? capture.url);
      const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);
      const provenance = { by: ai.out?.t.route === 'deterministic' ? ('deterministic' as const) : (ai.out?.t.route ?? 'user') } as LifeRecord['provenance'];
      let rec: LifeRecord;
      if (cls === 'HIGHLY_SENSITIVE' && !unlocked) {
        toast('Unlock the vault to save highly sensitive content', true);
        nav.go('vault');
        return;
      }
      if (type === 'document') {
        rec = await createRecord({ kind: 'document', title, classification: cls, tags: tagList, provenance, source: { type: 'capture', url, capturedAt: capture.at }, data: { category: docCat, docType: 'Reference', notes: [summary, url].filter(Boolean).join('\n') } });
      } else {
        const subtype = type as 'article' | 'learning' | 'news' | 'text' | 'link';
        rec = await createRecord({ kind: 'saved', title, classification: cls, tags: tagList, provenance, source: { type: 'capture', url, capturedAt: capture.at }, data: { subtype, url, summary, excerpt: capture.text.slice(0, 6000), status: 'unread' } });
      }
      for (const id of chosen) await link(rec.id, id, 'related');
      toast('Saved to Day In Life');
      onClose();
    } catch (e) {
      toast(errText(e), true);
    }
  };

  if (ai.err) return <Banner tone="amber">{ai.err}</Banner>;
  if (!ai.out) return <Spinner label="Reading and classifying…" />;
  return (
    <div className="stack">
      <div className="form-grid">
        <label className="field full"><span>Title</span><input className="input" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field"><span>Save as</span>
          <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="article">Article (read later)</option><option value="learning">Learning material</option><option value="news">News item</option>
            <option value="text">Saved text</option><option value="link">Link</option><option value="document">Document reference (Vault)</option>
          </select>
        </label>
        {type === 'document' ? (
          <label className="field"><span>Vault category</span><select className="select" value={docCat} onChange={(e) => setDocCat(e.target.value as typeof docCat)}>{DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        ) : <label className="field"><span>Tags</span><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comma separated" /></label>}
        <label className="field full"><span>Summary</span><textarea className="textarea" value={summary} maxLength={3000} onChange={(e) => setSummary(e.target.value)} /></label>
      </div>
      <RelatedPicker related={related} chosen={chosen} setChosen={setChosen} />
      <TransparencyBar t={ai.out.t} stored={false} />
      <div className="sheet-actions"><button className="btn" onClick={onClose}>Discard</button><button className="btn primary" disabled={!title.trim()} onClick={() => void save()}>Save</button></div>
    </div>
  );
}

// ---------------- Invoice -> bill + vault document + reminder ----------------
function Invoice({ capture, cls, onClose }: { capture: PendingCapture; cls: DataClass; onClose: () => void }) {
  const toast = useToast();
  const ai = useAi((signal) => runAi({
    op: 'extract_invoice', schema: 'invoice', prompt: prompts.invoice(capture.text), dataClasses: [cls],
    payloadSummary: `Selected invoice text (${capture.text.length} characters)`, fallback: () => deterministicInvoice(capture.text), signal,
  }), [capture.id]);
  const [f, setF] = useState<SchemaOutput<'invoice'> | null>(null);
  const [bill, setBill] = useState(true);
  const [doc, setDoc] = useState(true);
  const [remind, setRemind] = useState(true);
  useEffect(() => {
    if (ai.out) setF({ ...ai.out.data, dueDate: plausibleDate(ai.out.data.dueDate), issueDate: plausibleDate(ai.out.data.issueDate) });
  }, [ai.out]);

  // Deterministic validation: the amount must literally appear in the source text.
  const amountFound = f?.totalAmount === undefined || capture.text.replace(/[,\s]/g, '').includes(String(f.totalAmount).replace(/\.0+$/, '')) || capture.text.includes(f.totalAmount.toFixed(2));
  const dueOk = !f?.dueDate || Boolean(plausibleDate(f.dueDate, new Date(), 400, 400));

  const save = async () => {
    if (!f) return;
    try {
      const src = { type: 'capture' as const, url: safeUrl(capture.url), capturedAt: capture.at };
      const provenance = { by: ai.out?.t.route === 'deterministic' ? ('deterministic' as const) : (ai.out?.t.route ?? 'user') } as LifeRecord['provenance'];
      let billRec: LifeRecord | undefined;
      if (bill) billRec = await createRecord({ kind: 'bill', title: `${f.issuer}${f.description ? ` — ${f.description}` : ''}`.slice(0, 120), source: src, provenance, data: { provider: f.issuer, category: f.category, amount: f.totalAmount, currency: f.currency, dueDate: f.dueDate, status: 'pending', recurrence: f.isRecurring ? 'monthly' : 'none' } });
      if (doc) {
        const d = await createRecord({ kind: 'document', title: `Invoice — ${f.issuer}`, classification: cls, source: src, provenance, data: { category: 'receipts', docType: 'Invoice', issuer: f.issuer, issueDate: f.issueDate, referenceNumber: f.invoiceNumber, amount: f.totalAmount, currency: f.currency, notes: redactPii(capture.text).slice(0, 8000) } });
        if (billRec) await link(d.id, billRec.id, 'related');
      }
      if (remind && f.dueDate) {
        const when = new Date(`${f.dueDate}T09:00:00`);
        when.setDate(when.getDate() - 2);
        if (when.getTime() < Date.now()) when.setTime(Date.now() + 3600_000);
        const r = await createRecord({ kind: 'reminder', title: `Pay ${f.issuer}${f.totalAmount ? ` (${money(f.totalAmount, f.currency)})` : ''}`, data: { remindAt: when.toISOString(), status: 'scheduled' } });
        await scheduleReminderAlarm(r);
        if (billRec) await link(r.id, billRec.id, 'reminder_for');
      }
      toast('Invoice saved');
      onClose();
    } catch (e) {
      toast(errText(e), true);
    }
  };

  if (ai.err) return <Banner tone="amber">{ai.err}</Banner>;
  if (!ai.out || !f) return <Spinner label="Extracting invoice details…" />;
  const set = <K extends keyof SchemaOutput<'invoice'>>(k: K, v: SchemaOutput<'invoice'>[K]) => setF({ ...f, [k]: v });
  return (
    <div className="stack">
      {!amountFound && <Banner tone="amber">The extracted amount doesn’t appear in the selected text. Please check it.</Banner>}
      {!dueOk && <Banner tone="amber">The due date looks implausible. Please check it.</Banner>}
      <div className="form-grid">
        <label className="field full"><span>Issuer</span><input className="input" value={f.issuer} onChange={(e) => set('issuer', e.target.value)} /></label>
        <label className="field"><span>Amount</span><input className="input" type="number" min={0} step="0.01" value={f.totalAmount ?? ''} onChange={(e) => set('totalAmount', e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))} /></label>
        <label className="field"><span>Currency</span><input className="input" value={f.currency ?? ''} maxLength={3} onChange={(e) => set('currency', e.target.value.toUpperCase() || undefined)} /></label>
        <label className="field"><span>Due date</span><input className="input" type="date" value={f.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value || undefined)} /></label>
        <label className="field"><span>Category</span><select className="select" value={f.category} onChange={(e) => set('category', e.target.value as typeof f.category)}>{BILL_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace('_', ' ')}</option>)}</select></label>
        <label className="field"><span>Invoice no.</span><input className="input" value={f.invoiceNumber ?? ''} onChange={(e) => set('invoiceNumber', e.target.value || undefined)} /></label>
        <label className="field"><span>Issued</span><input className="input" type="date" value={f.issueDate ?? ''} onChange={(e) => set('issueDate', e.target.value || undefined)} /></label>
      </div>
      <div>
        <label className="check"><input type="checkbox" checked={bill} onChange={(e) => setBill(e.target.checked)} /> Track as a bill</label>
        <label className="check"><input type="checkbox" checked={doc} onChange={(e) => setDoc(e.target.checked)} /> Save the invoice to the Vault (receipts)</label>
        <label className="check"><input type="checkbox" checked={remind} disabled={!f.dueDate} onChange={(e) => setRemind(e.target.checked)} /> Remind me 2 days before it’s due</label>
      </div>
      <TransparencyBar t={ai.out.t} stored={false} />
      <div className="sheet-actions"><button className="btn" onClick={onClose}>Discard</button><button className="btn primary" disabled={!f.issuer.trim() || (!bill && !doc)} onClick={() => void save()}>Save</button></div>
    </div>
  );
}

// ---------------- Product ----------------
function nameSimilarity(a: string, b: string) {
  const A = new Set(tokenize(a));
  const B = new Set(tokenize(b));
  if (!A.size || !B.size) return 0;
  return [...A].filter((x) => B.has(x)).length / Math.min(A.size, B.size);
}

function Product({ capture, cls, onClose }: { capture: PendingCapture; cls: DataClass; onClose: () => void }) {
  const toast = useToast();
  const nav = useNav();
  const s = capture.product;
  const ai = useAi((signal) => runAi({
    op: 'extract_product', schema: 'product', prompt: prompts.product(capture.text, capture.url), dataClasses: [cls],
    payloadSummary: `Product page text from ${safeHost(capture.url)}`, signal, cacheContent: capture.text,
    fallback: () => ({ name: s?.name || capture.title, brand: s?.brand, price: s?.price, currency: s?.currency, merchant: s?.merchant, specs: s?.specs ?? [], warranty: s?.warranty, delivery: undefined }),
  }), [capture.id]);
  const [p, setP] = useState<SchemaOutput<'product'> | null>(null);
  const [dupes, setDupes] = useState<LifeRecord[]>([]);
  useEffect(() => {
    if (!ai.out) return;
    // Structured page data (JSON-LD/meta) is deterministic and wins over model output for name/price.
    const m = ai.out.data;
    setP({ ...m, name: s?.name || m.name, price: s?.price ?? m.price, currency: s?.currency ?? m.currency, brand: s?.brand ?? m.brand, merchant: s?.merchant ?? m.merchant, specs: m.specs.length ? m.specs : (s?.specs ?? []) });
  }, [ai.out, s]);
  useEffect(() => {
    if (!p?.name) return;
    void listRecords().then((all) => setDupes(all.filter((r): r is LifeRecord => !isLocked(r) && (r.kind === 'asset' || (r.kind === 'saved' && r.data.subtype === 'product'))).filter((r) => nameSimilarity(p.name, r.kind === 'saved' ? (r.data.product?.name ?? r.title) : `${r.title} ${r.kind === 'asset' ? `${r.data.make ?? ''} ${r.data.model ?? ''}` : ''}`) >= 0.6)));
  }, [p?.name]);

  const save = async () => {
    if (!p) return;
    try {
      await createRecord({ kind: 'saved', title: p.name.slice(0, 120), source: { type: 'capture', url: safeUrl(capture.url), capturedAt: capture.at }, provenance: { by: ai.out?.t.route === 'deterministic' ? 'deterministic' : (ai.out?.t.route ?? 'user') }, data: { subtype: 'product', url: safeUrl(capture.url), status: 'shortlisted', product: p } });
      toast('Added to your shopping list');
      onClose();
      nav.go('life', 'shopping');
    } catch (e) {
      toast(errText(e), true);
    }
  };
  if (ai.err) return <Banner tone="amber">{ai.err}</Banner>;
  if (!ai.out || !p) return <Spinner label="Reading product details…" />;
  return (
    <div className="stack">
      {dupes.length > 0 && <Banner tone="amber">You may already have this: {dupes.map((d) => `${d.title} (${d.kind === 'asset' ? 'owned' : 'saved'})`).join(', ')}.</Banner>}
      <div className="form-grid">
        <label className="field full"><span>Product</span><input className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <label className="field"><span>Brand</span><input className="input" value={p.brand ?? ''} onChange={(e) => setP({ ...p, brand: e.target.value || undefined })} /></label>
        <label className="field"><span>Merchant</span><input className="input" value={p.merchant ?? ''} onChange={(e) => setP({ ...p, merchant: e.target.value || undefined })} /></label>
        <label className="field"><span>Price</span><input className="input" type="number" min={0} step="0.01" value={p.price ?? ''} onChange={(e) => setP({ ...p, price: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
        <label className="field"><span>Currency</span><input className="input" maxLength={3} value={p.currency ?? ''} onChange={(e) => setP({ ...p, currency: e.target.value.toUpperCase() || undefined })} /></label>
        <label className="field"><span>Warranty</span><input className="input" value={p.warranty ?? ''} onChange={(e) => setP({ ...p, warranty: e.target.value || undefined })} /></label>
        <label className="field"><span>Delivery</span><input className="input" value={p.delivery ?? ''} onChange={(e) => setP({ ...p, delivery: e.target.value || undefined })} /></label>
        <label className="field full"><span>Key specs (one per line)</span><textarea className="textarea" value={p.specs.join('\n')} onChange={(e) => setP({ ...p, specs: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12) })} /></label>
      </div>
      <div className="faint">Price captured {new Date(capture.at).toLocaleString()} from {safeHost(capture.url)}. Day In Life never buys anything.</div>
      <TransparencyBar t={ai.out.t} stored={false} />
      <div className="sheet-actions"><button className="btn" onClick={onClose}>Discard</button><button className="btn primary" disabled={!p.name.trim()} onClick={() => void save()}>Add to shopping list</button></div>
    </div>
  );
}

// ---------------- Event ----------------
function EventForm({ capture, cls, onClose }: { capture: PendingCapture; cls: DataClass; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const parsed = useMemo(() => parseDateExpression(capture.text), [capture.text]);
  const ai = useAi((signal) => runAi({
    op: 'classify_capture', schema: 'capture', prompt: prompts.capture(capture.text, capture.url), dataClasses: [cls],
    payloadSummary: `Selected event text (${capture.text.length} characters)`, fallback: () => deterministicCapture(capture.text, capture.url, capture.title), signal,
  }), [capture.id]);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(parsed.date ?? '');
  const [time, setTime] = useState(parsed.time ?? '09:00');
  const [location, setLocation] = useState('');
  const [toGoogle, setToGoogle] = useState(false);
  useEffect(() => {
    if (ai.out) {
      setTitle(ai.out.data.title);
      if (!parsed.date && ai.out.data.date) setDate(plausibleDate(ai.out.data.date) ?? '');
    }
  }, [ai.out, parsed.date]);

  const save = async () => {
    try {
      const start = new Date(`${date}T${time}:00`);
      const end = new Date(start.getTime() + 3600_000);
      await createRecord({ kind: 'event', title, source: { type: 'capture', url: safeUrl(capture.url), capturedAt: capture.at }, data: { startAt: start.toISOString(), endAt: end.toISOString(), location: location || undefined } });
      if (toGoogle && (await confirm({ title: 'Add to Google Calendar?', body: <>“{title}” on {start.toLocaleString()} will be created in your primary Google Calendar.</>, confirm: 'Create event' }))) {
        await (await import('../../integrations/google')).createCalendarEvent({ summary: title, start: start.toISOString(), end: end.toISOString() });
        toast('Saved and added to Google Calendar');
      } else toast('Event saved');
      onClose();
    } catch (e) {
      toast(errText(e), true);
    }
  };
  if (!ai.out && !ai.err) return <Spinner label="Reading event details…" />;
  return (
    <div className="stack">
      {parsed.ambiguous && <Banner tone="amber">{parsed.note ?? 'Please confirm the date.'}</Banner>}
      {!parsed.date && <Banner>No date found in the selection — please choose one.</Banner>}
      <div className="form-grid">
        <label className="field full"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="field"><span>Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field"><span>Time</span><input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="field full"><span>Location</span><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={toGoogle} onChange={(e) => setToGoogle(e.target.checked)} /> Also add to Google Calendar (asks to confirm)</label>
      {ai.out && <TransparencyBar t={ai.out.t} stored={false} />}
      <div className="sheet-actions"><button className="btn" onClick={onClose}>Discard</button><button className="btn primary" disabled={!title.trim() || !date} onClick={() => void save()}>Save event</button></div>
    </div>
  );
}

// ---------------- Explain ----------------
function Explain({ capture, cls, onClose }: { capture: PendingCapture; cls: DataClass; onClose: () => void }) {
  const toast = useToast();
  const ai = useAi((signal) => runAi({ op: 'explain_selection', schema: 'summary', prompt: prompts.explain(capture.text), dataClasses: [cls], payloadSummary: `Selected text (${capture.text.length} characters)`, signal }), [capture.id]);
  if (ai.err) return <Banner tone="amber">{ai.err} Explanations need on-device AI or cloud AI.</Banner>;
  if (!ai.out) return <Spinner label="Explaining…" />;
  return (
    <div className="stack">
      <p style={{ margin: 0 }}>{ai.out.data.summary}</p>
      {ai.out.data.keyPoints.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{ai.out.data.keyPoints.map((k, i) => <li key={i}>{k}</li>)}</ul>}
      <div className="faint">AI interpretation of the selected text — not a verified source.</div>
      <TransparencyBar t={ai.out.t} stored={false} />
      <div className="sheet-actions">
        <button className="btn" onClick={onClose}>Close</button>
        <button className="btn primary" onClick={async () => { await createRecord({ kind: 'note', title: capture.title || 'Explanation', classification: cls, source: { type: 'capture', url: safeUrl(capture.url) }, data: { text: `${ai.out!.data.summary}\n\n— Original —\n${capture.text.slice(0, 6000)}` } }); toast('Saved as a note'); onClose(); }}>Save as note</button>
      </div>
    </div>
  );
}

// ---------------- Safety check (local only) ----------------
export function SafetyCheck({ capture, cls }: { capture: Pick<PendingCapture, 'id' | 'text'>; cls: DataClass }) {
  const rules = useMemo(() => deterministicRisk(capture.text), [capture.text]);
  const ai = useAi((signal) => runAi({
    op: 'scam_check', schema: 'risk', prompt: prompts.risk(capture.text, rules.findings.map((f) => f.message).slice(0, 6)), dataClasses: [cls],
    payloadSummary: 'Message text', fallback: () => rules.result, signal,
  }), [capture.id]);
  if (!ai.out) return ai.err ? <Banner tone="amber">{ai.err}</Banner> : <Spinner label="Checking on this device…" />;
  const order = { low: 0, medium: 1, high: 2 } as const;
  const level = order[ai.out.data.riskLevel] >= order[rules.result.riskLevel] ? ai.out.data.riskLevel : rules.result.riskLevel;
  const tone = level === 'high' ? 'red' : level === 'medium' ? 'amber' : 'green';
  const reasons = [...new Set([...ai.out.data.reasons, ...rules.result.reasons])].slice(0, 8);
  return (
    <div className="stack">
      <Banner tone={tone} icon={<ShieldAlert size={16} />}>
        <b>{level === 'high' ? 'High risk' : level === 'medium' ? 'Some warning signs' : 'No common scam signs found'}</b>
        {ai.out.data.scamType !== 'none' && ` · likely ${ai.out.data.scamType.replace(/_/g, ' ')}`}
      </Banner>
      {reasons.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
      <div className="card soft"><b>What to do: </b>{level === 'low' ? rules.result.recommendedAction : ai.out.data.recommendedAction || rules.result.recommendedAction}</div>
      <div className="faint">Combines built-in rules ({rules.findings.length} signal{rules.findings.length === 1 ? '' : 's'}) with on-device AI. No tool can guarantee a message or link is safe. This text was not sent to the cloud.</div>
      <TransparencyBar t={ai.out.t} stored={false} />
    </div>
  );
}
