/**
 * Turns a grounded price-search answer into retailer offers with a purchase link.
 *
 * Links are NEVER taken from model-written text. Each offer line is matched to the Google Search grounding
 * sources that Gemini reports as supporting that line (`groundingSupports`), and the link is one of those
 * grounding sources. If no source supports a line, the offer has no link.
 */
import type { Citation, GroundingSupportRef } from '../ai/firebase-ai';

export interface Offer {
  retailer: string;
  price: string;
  condition: string;
  note: string;
  link?: Citation;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function hostOf(uri: string): string {
  try {
    return new URL(uri).hostname;
  } catch {
    return '';
  }
}

/** Strips list markers and markdown emphasis from a line. */
function clean(line: string): string {
  return line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\*\*|__|`/g, '').trim();
}

function cells(line: string): string[] {
  return clean(line).replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

/** A support "belongs" to a line when either text contains the other (whitespace-insensitive). */
function supportsLine(supportText: string, line: string, retailer: string): boolean {
  const a = norm(supportText);
  const b = norm(line);
  if (!a || !b) return false;
  return b.includes(a) || a.includes(b) || (norm(retailer).length >= 3 && a.includes(norm(retailer)));
}

export function parseOffers(text: string, citations: Citation[], supports: GroundingSupportRef[]): Offer[] {
  const byChunk = new Map<number, Citation>();
  for (const c of citations) if (c.chunkIndex !== undefined && /^https:\/\//i.test(c.uri)) byChunk.set(c.chunkIndex, c);

  const offers: Offer[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.includes('|')) continue;
    const parts = cells(raw);
    if (parts.length < 2) continue;
    const [retailer = '', price = '', condition = '', ...rest] = parts;
    if (!retailer || /^-+$/.test(retailer.replace(/[:\s]/g, '')) || /^retailer$/i.test(retailer)) continue; // header / separator
    if (!/\d/.test(price)) continue; // an offer must carry a price

    const indices: number[] = [];
    for (const s of supports) if (supportsLine(s.text, raw, retailer)) for (const i of s.chunkIndices) if (!indices.includes(i)) indices.push(i);
    const candidates = indices.map((i) => byChunk.get(i)).filter((c): c is Citation => Boolean(c));
    const key = norm(retailer).slice(0, 12);
    const matching = key.length >= 3 ? candidates.find((c) => norm(c.title ?? '').includes(key) || norm(hostOf(c.uri)).includes(key)) : undefined;

    offers.push({
      retailer: retailer.slice(0, 80),
      price: price.slice(0, 40),
      condition: condition.slice(0, 40),
      note: rest.join(' · ').slice(0, 160),
      link: matching ?? candidates[0],
    });
  }
  return offers.slice(0, 8);
}
