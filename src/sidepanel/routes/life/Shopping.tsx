import { useState } from 'react';
import { Globe, Plus, ShoppingBag } from 'lucide-react';
import { useNav } from '../../App';
import { useSettings, useUnlocked } from '../../hooks';
import { Banner, Empty, errText, money, Spinner, TransparencyBar, useToast } from '../../ui';
import { createRecord } from '../../../data/repository';
import { research, type Transparency } from '../../../ai/engine';
import { getFlags } from '../../../firebase/remote-config';
import type { Citation } from '../../../ai/firebase-ai';

export default function Shopping() {
  const nav = useNav();
  const toast = useToast();
  const settings = useSettings();
  const { records: saved } = useUnlocked('saved');
  const { records: assets } = useUnlocked('asset');
  const products = saved.filter((s) => s.data.subtype === 'product' && s.data.status !== 'archived');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [res, setRes] = useState<{ text: string; citations: Citation[]; t: Transparency; fetchedAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = products.filter((p) => sel.has(p.id));

  const researchPrices = async () => {
    const names = chosen.map((p) => p.data.product?.name ?? p.title);
    setBusy(true);
    try {
      // Only public product names are sent - never your records.
      const r = await research('product_research', `Compare current prices, availability and notable reviews for: ${names.join('; ')}. Cite sources. Be concise and neutral.`);
      setRes(r);
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="page-sub">Right-click a product page → Save to DAYLIFE → <b>Save product</b>. DAYLIFE never buys anything.</p>
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await createRecord({ kind: 'saved', title: name.trim(), data: { subtype: 'product', status: 'shortlisted', product: { name: name.trim(), specs: [] } } }); setName(''); toast('Added'); }}>
        <input className="input grow" placeholder="Add an item to your shopping list" value={name} onChange={(e) => setName(e.target.value)} aria-label="New shopping item" />
        <button className="btn" aria-label="Add item"><Plus size={15} /></button>
      </form>

      <div className="card flush" style={{ marginTop: 12 }}>
        {products.length === 0 ? <Empty icon={<ShoppingBag size={20} />} title="Your shopping list is empty" /> : (
          <ul className="list">
            {products.map((p) => {
              const prod = p.data.product;
              const owned = assets.find((a) => prod?.name && a.title.toLowerCase().includes(prod.name.toLowerCase().split(' ').slice(-1)[0] ?? '\u0000'));
              return (
                <li key={p.id} className="item">
                  <input type="checkbox" aria-label={`Compare ${p.title}`} checked={sel.has(p.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) { if (n.size < 3) n.add(p.id); } else n.delete(p.id); setSel(n); }} style={{ marginTop: 8, accentColor: 'var(--blue)' }} />
                  <div className="grow clickable" style={{ cursor: 'pointer' }} onClick={() => nav.openRecord(p.id)}>
                    <div className="title">{prod?.name ?? p.title} {p.demo && <span className="badge outline">DEMO</span>}</div>
                    <div className="meta">{[prod?.brand, prod?.merchant, p.data.status].filter(Boolean).join(' · ')}</div>
                    {owned && <div className="small" style={{ color: 'var(--amber)' }}>You may already own: {owned.title}</div>}
                  </div>
                  <div className="end"><b>{money(prod?.price, prod?.currency)}</b></div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {chosen.length >= 2 && (
        <>
          <div className="section-title">Comparison</div>
          <div className="card scroll-x">
            <table className="compare">
              <thead><tr><th />{chosen.map((p) => <th key={p.id}>{(p.data.product?.name ?? p.title).slice(0, 40)}</th>)}</tr></thead>
              <tbody>
                {(['price', 'brand', 'merchant', 'warranty', 'delivery'] as const).map((k) => (
                  <tr key={k}><th>{k}</th>{chosen.map((p) => <td key={p.id}>{k === 'price' ? money(p.data.product?.price, p.data.product?.currency) : (p.data.product?.[k] ?? '—')}</td>)}</tr>
                ))}
                <tr><th>specs</th>{chosen.map((p) => <td key={p.id}>{p.data.product?.specs.join(', ') || '—'}</td>)}</tr>
                <tr><th>saved from</th>{chosen.map((p) => <td key={p.id}>{p.data.url ? <a href={p.data.url} target="_blank" rel="noreferrer">{new URL(p.data.url).hostname}</a> : '—'}<div className="faint">{new Date(p.createdAt).toLocaleDateString()}</div></td>)}</tr>
              </tbody>
            </table>
            {getFlags().feature_product_research && (
              <div style={{ marginTop: 10 }}>
                <button className="btn sm" disabled={busy || !settings.cloudAiEnabled} onClick={() => void researchPrices()}>{busy ? <span className="spinner" /> : <Globe size={13} />} Research current prices (cloud + Google Search)</button>
                <div className="faint" style={{ marginTop: 4 }}>Sends only the product names above.</div>
              </div>
            )}
          </div>
        </>
      )}
      {busy && <div style={{ marginTop: 10 }}><Spinner label="Searching the web…" /></div>}
      {res && (
        <div className="card" style={{ marginTop: 10 }}>
          <Banner tone="blue">AI summary of web sources, fetched {new Date(res.fetchedAt).toLocaleString()}. Prices change. Check the merchant before buying.</Banner>
          <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{res.text}</div>
          {res.citations.length > 0 && <div className="stack small" style={{ marginTop: 8 }}><b>Sources</b>{res.citations.map((c, i) => <a key={i} href={c.uri} target="_blank" rel="noreferrer">{c.title ?? c.uri}</a>)}</div>}
          <TransparencyBar t={res.t} stored={false} />
        </div>
      )}
    </div>
  );
}
