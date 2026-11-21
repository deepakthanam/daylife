import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Globe, Plus, Search, ShoppingBag, ShoppingCart } from 'lucide-react';
import { useNav } from '../../App';
import { useSettings, useUnlocked } from '../../hooks';
import { Banner, Empty, errText, money, Spinner, TransparencyBar, useToast } from '../../ui';
import { createRecord } from '../../../data/repository';
import { research, type Transparency } from '../../../ai/engine';
import { getFlags } from '../../../firebase/remote-config';
import type { Citation } from '../../../ai/firebase-ai';
import { detectPii } from '../../../security/text-guards';
import { parseOffers } from '../../../core/offers';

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
      <PriceFinder cloudAiEnabled={settings.cloudAiEnabled} />
      <div className="section-title">Shopping list</div>
      <p className="page-sub">Right-click a product page → Save to Day In Life → <b>Save product</b>. Day In Life never buys anything.</p>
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
                <tr><th>specs</th>{chosen.map((p) => <td key={p.id}>{p.data.product?.specs?.join(', ') || '—'}</td>)}</tr>
                <tr><th>saved from</th>{chosen.map((p) => <td key={p.id}>{p.data.url ? <a href={p.data.url} target="_blank" rel="noreferrer">{hostOf(p.data.url)}</a> : '—'}<div className="faint">{new Date(p.createdAt).toLocaleDateString()}</div></td>)}</tr>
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

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url.slice(0, 40);
  }
}

/** Default market for price searches, from the browser locale (e.g. en-IN -> India). Editable by the user. */
function defaultRegion(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    return (region && new Intl.DisplayNames([navigator.language], { type: 'region' }).of(region)) || '';
  } catch {
    return '';
  }
}

/**
 * Free-text "where can I buy X cheapest" search. Cloud + Google Search grounding through Firebase AI Logic.
 * Only the product query (and optional country) is sent - never records. Clickable links come ONLY from the
 * search grounding metadata, never from model-written text, so the assistant cannot invent a URL.
 * Day In Life never buys anything; links open the retailer for the user to check.
 */
function PriceFinder({ cloudAiEnabled }: { cloudAiEnabled: boolean }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [region, setRegion] = useState(defaultRegion);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ query: string; text: string; citations: Citation[]; supports: import('../../../ai/firebase-ai').GroundingSupportRef[]; searchEntryHtml?: string; t: Transparency; fetchedAt: string } | null>(null);
  const offers = res ? parseOffers(res.text, res.citations, res.supports) : [];
  const pii = q.trim() ? detectPii(q) : [];

  const find = async () => {
    const query = q.trim();
    if (!query || pii.length) return;
    setBusy(true);
    setRes(null);
    try {
      const where = region.trim() ? ` in ${region.trim().slice(0, 60)}` : '';
      const r = await research(
        'product_research',
        `Find where to buy "${query.slice(0, 200)}"${where} at the lowest current price. ` +
          'List up to 6 reputable retailers, cheapest first, ONE PER LINE in exactly this format and nothing else:\n' +
          'Retailer | Price with currency | Condition (New / Refurbished / Used) | Short note (stock, bundle, offer)\n' +
          'Then optionally one final line starting with "Note:". No header row, no table borders, no URLs - sources are shown separately. ' +
          'Prefer official stores and well-known retailers; say "looks too good to be true" in the note for suspicious deals.',
      );
      setRes({ query, ...r });
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusy(false);
    }
  };

  const saveToList = async () => {
    if (!res) return;
    await createRecord({ kind: 'saved', title: res.query.slice(0, 200), data: { subtype: 'product', status: 'shortlisted', product: { name: res.query.slice(0, 200), specs: [] } } });
    toast('Added to your shopping list');
  };

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div className="card-head"><Search size={16} /><h3>Find the best price</h3></div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <input className="input" placeholder="e.g. iPhone 16 128GB" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Product to search for" maxLength={200} />
        <div className="row">
          <input className="input grow" placeholder="Country (optional)" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Country to search in" maxLength={60} />
          <button className="btn primary" disabled={busy || !q.trim() || pii.length > 0 || !cloudAiEnabled}>{busy ? <span className="spinner" /> : <Globe size={14} />} Search</button>
        </div>
      </form>
      {!cloudAiEnabled && <div style={{ marginTop: 8 }}><Banner tone="amber">Cloud AI is turned off in Settings. Price search needs Google Search through the cloud.</Banner></div>}
      {pii.length > 0 && <div style={{ marginTop: 8 }}><Banner tone="red">Your search looks like it contains personal information. Remove it — only the product name is needed.</Banner></div>}
      <div className="faint" style={{ marginTop: 6 }}>Sends only the product name and country to Gemini with Google Search. Day In Life never buys anything.</div>
      {busy && <div style={{ marginTop: 10 }}><Spinner label="Searching retailers…" /></div>}
      {res && (
        <div style={{ marginTop: 12 }}>
          <Banner tone="blue">Prices found by a web search at {new Date(res.fetchedAt).toLocaleString()}. They change often — confirm the final price, seller and returns policy on the retailer’s site before buying.</Banner>
          {offers.length > 0 ? (
            <ul className="list" style={{ marginTop: 8 }}>
              {offers.map((o, i) => (
                <li key={i} className="item" style={{ alignItems: 'center' }}>
                  <div className="grow">
                    <div className="title">{o.retailer} <b style={{ marginLeft: 6 }}>{o.price}</b></div>
                    <div className="meta">{[o.condition, o.note].filter(Boolean).join(' · ')}</div>
                    {o.link && <div className="faint small">Source: {o.link.title ?? hostOf(o.link.uri)}</div>}
                  </div>
                  {o.link && (
                    <div className="end">
                      <a className="btn sm primary" href={o.link.uri} target="_blank" rel="noreferrer noopener" title={`Opens ${o.link.title ?? 'the retailer'} in a new tab. Nothing is bought automatically.`}>
                        <ShoppingCart size={13} /> Purchase
                      </a>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{res.text}</div>
          )}
          {offers.length > 0 && /^\s*Note:/im.test(res.text) && <div className="faint" style={{ marginTop: 6 }}>{res.text.split('\n').find((l) => /^\s*Note:/i.test(l))}</div>}
          {res.citations.length > 0 ? (
            <div className="stack small" style={{ marginTop: 10 }}>
              <b>All search sources</b>
              {res.citations.map((c, i) => (
                <a key={i} href={c.uri} target="_blank" rel="noreferrer noopener" className="row" style={{ gap: 6 }}>
                  <ExternalLink size={13} /> {c.title ?? hostOf(c.uri)}
                </a>
              ))}
            </div>
          ) : (
            <div className="faint" style={{ marginTop: 8 }}>The search returned no source links, so no links are shown.</div>
          )}
          {res.searchEntryHtml && <SearchSuggestions html={res.searchEntryHtml} />}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn sm" onClick={() => void saveToList()}><Plus size={13} /> Add to shopping list</button>
          </div>
          <TransparencyBar t={res.t} stored={false} />
        </div>
      )}
    </div>
  );
}

/**
 * Google Search suggestions chip required by the Grounding with Google Search terms. The HTML comes from the
 * grounding metadata; it is static HTML/CSS rendered in an isolated shadow root (innerHTML never runs scripts,
 * and the extension CSP blocks inline script regardless).
 */
function SearchSuggestions({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = html;
    root.querySelectorAll('a').forEach((a) => { a.target = '_blank'; a.rel = 'noreferrer noopener'; });
  }, [html]);
  return <div ref={host} style={{ marginTop: 10 }} />;
}
