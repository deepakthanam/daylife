/**
 * Deterministic URL risk heuristics. These are indicators, not verdicts:
 * no rule set (or model) can guarantee that a URL is safe.
 */
export interface Finding {
  code: string;
  severity: 'low' | 'medium' | 'high';
  message: string;
}

const SUSPICIOUS_TLDS = new Set(['zip', 'mov', 'xyz', 'top', 'click', 'country', 'gq', 'tk', 'ml', 'cf', 'ga', 'work', 'support', 'rest', 'cam', 'quest', 'icu']);
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'ow.ly', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'rb.gy']);
const BRANDS = ['paypal', 'google', 'apple', 'microsoft', 'amazon', 'netflix', 'facebook', 'instagram', 'whatsapp', 'bank', 'hdfc', 'icici', 'sbi', 'chase', 'wellsfargo', 'hsbc', 'barclays', 'fedex', 'dhl', 'ups', 'usps', 'irs', 'hmrc', 'gov', 'coinbase', 'binance', 'outlook', 'office365', 'linkedin'];
const BRAND_DOMAINS: Record<string, string[]> = {
  paypal: ['paypal.com'], google: ['google.com', 'google.co.in', 'google.co.uk', 'googleapis.com', 'gstatic.com', 'youtube.com'],
  apple: ['apple.com', 'icloud.com'], microsoft: ['microsoft.com', 'live.com', 'office.com', 'outlook.com'],
  amazon: ['amazon.com', 'amazon.in', 'amazon.co.uk', 'amazon.de'], netflix: ['netflix.com'], facebook: ['facebook.com', 'fb.com'],
  instagram: ['instagram.com'], whatsapp: ['whatsapp.com'], linkedin: ['linkedin.com'], fedex: ['fedex.com'], dhl: ['dhl.com'],
  ups: ['ups.com'], usps: ['usps.com'], coinbase: ['coinbase.com'], binance: ['binance.com'], outlook: ['outlook.com', 'live.com'],
};
const CONFUSABLES: Record<string, string> = { '0': 'o', '1': 'l', '3': 'e', '5': 's', '7': 't', '@': 'a', rn: 'm', vv: 'w' };

function registrableDomain(host: string): string {
  const parts = host.split('.');
  const twoLevel = ['co.uk', 'co.in', 'com.au', 'co.jp', 'com.br', 'org.uk', 'gov.uk', 'ac.uk', 'gov.in', 'net.in'];
  const last2 = parts.slice(-2).join('.');
  return twoLevel.includes(last2) ? parts.slice(-3).join('.') : last2;
}

function deconfuse(s: string): string {
  let out = s.toLowerCase();
  for (const [k, v] of Object.entries(CONFUSABLES)) out = out.split(k).join(v);
  return out;
}

export function analyzeUrl(raw: string): { url: string; host: string; findings: Finding[] } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const findings: Finding[] = [];
  const host = u.hostname.toLowerCase();
  const reg = registrableDomain(host);
  const tld = host.split('.').pop() ?? '';

  if (!['http:', 'https:'].includes(u.protocol)) {
    findings.push({ code: 'scheme', severity: u.protocol === 'javascript:' || u.protocol === 'data:' ? 'high' : 'medium', message: `Uses the unusual "${u.protocol}" scheme.` });
  }
  if (u.protocol === 'http:') findings.push({ code: 'no_tls', severity: 'medium', message: 'Not encrypted (http). Never enter credentials or payment details here.' });
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) findings.push({ code: 'ip_host', severity: 'high', message: 'Points to a raw IP address instead of a domain name.' });
  if (host.split('.').some((l) => l.startsWith('xn--'))) findings.push({ code: 'punycode', severity: 'high', message: 'Uses internationalised (punycode) characters that can imitate other domains.' });
  if (u.username || u.password) {
    findings.push({ code: 'userinfo', severity: 'high', message: 'Contains "@" before the domain, a trick to hide the real destination.' });
  }
  if (SUSPICIOUS_TLDS.has(tld)) findings.push({ code: 'tld', severity: 'medium', message: `The ".${tld}" domain ending is frequently abused.` });
  if (SHORTENERS.has(reg)) findings.push({ code: 'shortener', severity: 'medium', message: 'A link shortener hides the final destination.' });
  if (host.split('.').length > 4) findings.push({ code: 'deep_subdomain', severity: 'medium', message: 'Unusually many subdomains, often used to fake a familiar domain.' });
  if ((host.match(/-/g) ?? []).length >= 3) findings.push({ code: 'hyphens', severity: 'low', message: 'Many hyphens in the domain name.' });
  if (raw.length > 200) findings.push({ code: 'long', severity: 'low', message: 'Very long URL.' });

  // Brand impersonation: brand name (or a confusable spelling) in host but registrable domain is not the brand's.
  const flatHost = deconfuse(host.replace(/[.-]/g, ''));
  for (const brand of BRANDS) {
    if (!flatHost.includes(brand)) continue;
    const legit = BRAND_DOMAINS[brand];
    const regBase = reg.split('.')[0] ?? '';
    const isLegit = legit ? legit.includes(reg) : regBase === brand;
    if (!isLegit) {
      findings.push({ code: 'brand', severity: 'high', message: `Mentions "${brand}" but the actual domain is ${reg}.` });
      break;
    }
  }
  if (/(login|signin|verify|account|secure|update|wallet|unlock|password)/i.test(u.pathname + host) && findings.length > 0) {
    findings.push({ code: 'credential_lure', severity: 'medium', message: 'Login/verification wording combined with other risk signals.' });
  }
  return { url: u.toString(), host, findings };
}

export function extractUrls(text: string, max = 20): string[] {
  const re = /\b(?:https?:\/\/|www\.)[^\s<>"'()]+/gi;
  const out = new Set<string>();
  for (const m of text.matchAll(re)) {
    const u = m[0].replace(/[.,;:!?]+$/, '');
    out.add(u.startsWith('www.') ? `http://${u}` : u);
    if (out.size >= max) break;
  }
  return [...out];
}
