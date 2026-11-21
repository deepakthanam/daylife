import { describe, expect, it } from 'vitest';
import { parseOffers } from '../core/offers';

const citations = [
  { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/aaa', title: 'amazon.in', chunkIndex: 0 },
  { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/bbb', title: 'flipkart.com', chunkIndex: 1 },
  { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/ccc', title: 'apple.com', chunkIndex: 2 },
  { uri: 'http://insecure.example/x', title: 'insecure.example', chunkIndex: 3 },
];

const text = [
  'Retailer | Price | Condition | Note',
  '--- | --- | --- | ---',
  '1. **Flipkart** | ₹69,999 | New | Bank offer applies',
  '- Amazon | ₹71,499 | New | In stock',
  'Apple Store | ₹79,900 | New | Official',
  'Insecure Shop | ₹10,000 | Used | Too good to be true',
  'Note: prices change frequently.',
].join('\n');

const supports = [
  { text: 'Flipkart | ₹69,999 | New', chunkIndices: [0, 1] },
  { text: 'Amazon | ₹71,499 | New | In stock', chunkIndices: [0] },
  { text: 'Insecure Shop | ₹10,000', chunkIndices: [3] },
];

describe('parseOffers', () => {
  const offers = parseOffers(text, citations, supports);

  it('parses offer rows and skips header, separator and prose lines', () => {
    expect(offers.map((o) => o.retailer)).toEqual(['Flipkart', 'Amazon', 'Apple Store', 'Insecure Shop']);
    expect(offers[0]).toMatchObject({ price: '₹69,999', condition: 'New', note: 'Bank offer applies' });
  });

  it('prefers the supporting source whose site matches the retailer', () => {
    expect(offers[0]!.link?.title).toBe('flipkart.com');
    expect(offers[1]!.link?.title).toBe('amazon.in');
  });

  it('gives no link when no grounding source supports the line (never invents one)', () => {
    expect(offers[2]!.link).toBeUndefined();
  });

  it('never uses non-https sources', () => {
    expect(offers[3]!.link).toBeUndefined();
  });

  it('ignores URLs written by the model in the text', () => {
    const r = parseOffers('Evil | ₹1 | New | https://evil.example/buy', [], []);
    expect(r[0]!.link).toBeUndefined();
  });
});
