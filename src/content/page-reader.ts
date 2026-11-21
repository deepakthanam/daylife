/**
 * Functions injected on demand with chrome.scripting.executeScript({ func }) after a user gesture
 * (context menu / toolbar). They must be self-contained (serialised into the page's isolated world),
 * read only what is needed, bound output size, and never touch form fields or passwords.
 * Page content is untrusted: callers treat results as data only.
 */
export interface PageCapture {
  text: string;
  url: string;
  title: string;
  hasPasswordField: boolean;
  truncated: boolean;
}

export function readSelection(maxChars: number): PageCapture {
  const sel = window.getSelection();
  let text = sel ? sel.toString() : '';
  // Selections inside editable fields are not read (could be drafts, credentials, payment data).
  const active = document.activeElement;
  if (active && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active as HTMLElement).isContentEditable)) text = '';
  const truncated = text.length > maxChars;
  return {
    text: text.slice(0, maxChars),
    url: location.href,
    title: document.title.slice(0, 300),
    hasPasswordField: !!document.querySelector('input[type="password"]'),
    truncated,
  };
}

export function readVisibleText(maxChars: number): PageCapture {
  const hasPasswordField = !!document.querySelector('input[type="password"]');
  const root = document.querySelector('article') ?? document.querySelector('main') ?? document.querySelector('[role="main"]') ?? document.body;
  const skip = 'nav,footer,aside,header nav,script,style,noscript,form,input,textarea,select,button,iframe,svg,[aria-hidden="true"],[hidden]';
  const parts: string[] = [];
  let total = 0;
  const nodes = root.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,td,th,dd,dt,figcaption,pre');
  for (const el of Array.from(nodes)) {
    if (el.closest(skip)) continue;
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const t = ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim();
    if (t.length < 2) continue;
    parts.push(t);
    total += t.length + 1;
    if (total > maxChars) break;
  }
  const text = parts.join('\n');
  return { text: text.slice(0, maxChars), url: location.href, title: document.title.slice(0, 300), hasPasswordField, truncated: total > maxChars };
}

export interface ProductCapture extends PageCapture {
  structured: { name?: string; brand?: string; price?: number; currency?: string; merchant?: string; warranty?: string; specs: string[] };
}

export function readProduct(maxChars: number): ProductCapture {
  const out: ProductCapture['structured'] = { specs: [] };
  const meta = (p: string) => document.querySelector<HTMLMetaElement>(`meta[property="${p}"],meta[name="${p}"],meta[itemprop="${p}"]`)?.content?.trim();
  // schema.org JSON-LD
  for (const s of Array.from(document.querySelectorAll('script[type="application/ld+json"]')).slice(0, 10)) {
    try {
      const data = JSON.parse(s.textContent || 'null');
      const items: unknown[] = Array.isArray(data) ? data : data && data['@graph'] ? data['@graph'] : [data];
      for (const it of items as Record<string, unknown>[]) {
        const type = it?.['@type'];
        if (!(type === 'Product' || (Array.isArray(type) && type.includes('Product')))) continue;
        out.name ??= String(it.name ?? '').slice(0, 300) || undefined;
        const brand = it.brand as { name?: string } | string | undefined;
        out.brand ??= (typeof brand === 'string' ? brand : brand?.name)?.slice(0, 120);
        const offers = (Array.isArray(it.offers) ? it.offers[0] : it.offers) as Record<string, unknown> | undefined;
        const price = Number(offers?.price ?? (offers?.priceSpecification as Record<string, unknown> | undefined)?.price);
        if (Number.isFinite(price)) out.price ??= price;
        if (typeof offers?.priceCurrency === 'string') out.currency ??= offers.priceCurrency.slice(0, 3).toUpperCase();
        const seller = offers?.seller as { name?: string } | undefined;
        if (seller?.name) out.merchant ??= seller.name.slice(0, 200);
        const props = it.additionalProperty as { name?: string; value?: string }[] | undefined;
        if (Array.isArray(props)) for (const p of props.slice(0, 12)) if (p?.name) out.specs.push(`${p.name}: ${p.value ?? ''}`.slice(0, 150));
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  out.name ??= meta('og:title') ?? document.querySelector('h1')?.textContent?.trim().slice(0, 300);
  const metaPrice = Number(meta('product:price:amount') ?? meta('og:price:amount') ?? meta('price'));
  if (Number.isFinite(metaPrice) && metaPrice > 0) out.price ??= metaPrice;
  out.currency ??= meta('product:price:currency') ?? meta('og:price:currency') ?? meta('priceCurrency');
  out.merchant ??= meta('og:site_name') ?? location.hostname.replace(/^www\./, '');
  const sel = window.getSelection()?.toString() ?? '';
  const base = readVisibleTextInline(Math.min(maxChars, 6000));
  return {
    text: (sel ? `Selected: ${sel}\n` : '') + base,
    url: location.href.split('#')[0]!,
    title: document.title.slice(0, 300),
    hasPasswordField: !!document.querySelector('input[type="password"]'),
    truncated: false,
    structured: out,
  };

  // Inline copy (executeScript serialises only this function, so helpers must be nested).
  function readVisibleTextInline(max: number): string {
    const root = document.querySelector('main') ?? document.body;
    const t: string[] = [];
    let n = 0;
    for (const el of Array.from(root.querySelectorAll('h1,h2,h3,p,li,td,th,dd,dt'))) {
      if (el.closest('nav,footer,aside,script,style,form,iframe')) continue;
      const s = ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim();
      if (s.length < 2) continue;
      t.push(s);
      n += s.length;
      if (n > max) break;
    }
    return t.join('\n').slice(0, max);
  }
}
