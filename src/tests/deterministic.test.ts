import { describe, expect, it } from 'vitest';
import { deterministicEmail, deterministicInvoice, deterministicReminder, deterministicRisk, parseDateExpression, plausibleDate } from '../core/deterministic';
import { buildBriefing } from '../core/orchestrator';
import { keywordRetriever } from '../data/search';
import type { LifeRecord } from '../shared/types';

const NOW = new Date(2026, 10, 21, 10, 0); // Saturday 21 Nov 2026

describe('date parsing', () => {
  it('resolves common expressions', () => {
    expect(parseDateExpression('tomorrow at 5pm', NOW)).toMatchObject({ date: '2026-11-22', time: '17:00' });
    expect(parseDateExpression('in 3 days', NOW).date).toBe('2026-11-24');
    expect(parseDateExpression('on 5 December', NOW).date).toBe('2026-12-05');
    expect(parseDateExpression('March 3rd, 2027', NOW).date).toBe('2027-03-03');
    expect(parseDateExpression('2027-01-15', NOW).date).toBe('2027-01-15');
    expect(parseDateExpression('this evening', NOW).time).toBe('18:00');
  });
  it('rolls dates without a year into the future', () => {
    expect(parseDateExpression('on 3 January', NOW).date).toBe('2027-01-03');
  });
  it('flags ambiguous numeric dates', () => {
    const p = parseDateExpression('due 03/04/2027', NOW);
    expect(p.ambiguous).toBe(true);
    expect(p.note).toMatch(/2027-04-03|2027-03-04/);
  });
  it('recognises dates relative to an unknown event', () => {
    const p = parseDateExpression('Remind me to renew my car insurance one week before it expires', NOW);
    expect(p).toMatchObject({ offsetDays: -7, ambiguous: true });
    expect(p.relativeTo).toMatch(/expires/);
  });
  it('validates plausibility of model dates', () => {
    expect(plausibleDate('2026-02-30', NOW)).toBeUndefined();
    expect(plausibleDate('2099-01-01', NOW)).toBeUndefined();
    expect(plausibleDate('2026-12-01', NOW)).toBe('2026-12-01');
  });
});

describe('deterministic extractors', () => {
  it('builds a reminder from text', () => {
    const r = deterministicReminder('Remind me to call the dentist tomorrow at 9am', NOW);
    expect(r).toMatchObject({ date: '2026-11-22', time: '09:00', category: 'health' });
    expect(r.title.toLowerCase()).toContain('call the dentist');
  });
  it('extracts invoice fields', () => {
    const inv = deterministicInvoice('Demo Energy Ltd\nInvoice No: INV-2026-001\nInvoice date: 1 November 2026\nAmount due: £104.20\nDue date: 4 December 2026\nPaid monthly by direct debit', NOW);
    expect(inv).toMatchObject({ issuer: 'Demo Energy Ltd', invoiceNumber: 'INV-2026-001', totalAmount: 104.2, currency: 'GBP', dueDate: '2026-12-04', category: 'electricity', isRecurring: true });
  });
  it('classifies risk with explainable reasons', () => {
    const r = deterministicRisk('Your parcel could not be delivered. Pay the redelivery fee at http://dhl-redelivery.top/pay within 24 hours.');
    expect(r.result.riskLevel).toBe('high');
    expect(r.result.reasons.length).toBeGreaterThan(1);
    expect(deterministicRisk('See you at 7 for dinner!').result.riskLevel).toBe('low');
  });
  it('classifies emails', () => {
    expect(deterministicEmail('Your invoice is ready', 'Demo Energy <bills@demo.example>', 'Amount due: £50.00. Due date: 5 Dec 2026').category).toBe('bill');
    expect(deterministicEmail('Your order has shipped', 'Shop', 'Tracking number 123').category).toBe('delivery');
  });
});

const base = { classification: 'PERSONAL' as const, createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1, schemaVersion: 1 as const, source: { type: 'manual' as const }, provenance: { by: 'user' as const }, tags: [] };
const recs: LifeRecord[] = [
  { ...base, id: 'bill_00000001', kind: 'bill', title: 'Electricity bill', dueAt: '2026-11-23', data: { provider: 'Demo Energy', category: 'electricity', amount: 100, currency: 'GBP', dueDate: '2026-11-23', status: 'pending', recurrence: 'monthly' } },
  { ...base, id: 'task_0000001', kind: 'task', title: 'Water plants', dueAt: '2026-11-20', data: { status: 'open', priority: 'low', recurrence: 'none' } },
  { ...base, id: 'doc_00000001', kind: 'document', title: 'Car insurance policy', dueAt: '2026-12-10', data: { category: 'insurance', docType: 'Policy', expiryDate: '2026-12-10' } },
  { ...base, id: 'asset_000001', kind: 'asset', title: 'Laptop ThinkPad', data: { category: 'electronics', make: 'Lenovo', serviceHistory: [] } },
];

describe('briefing & search', () => {
  it('prioritises with explanations', () => {
    const b = buildBriefing(recs, NOW);
    expect(b.map((i) => i.record.id)).toEqual(expect.arrayContaining(['bill_00000001', 'task_0000001', 'doc_00000001']));
    expect(b.find((i) => i.record.id === 'task_0000001')!.group).toBe('overdue');
    expect(b.every((i) => i.why.length > 0)).toBe(true);
  });
  it('finds records by keywords and kind synonyms', () => {
    expect(keywordRetriever.search('what laptop did I buy', recs)[0]!.record.id).toBe('asset_000001');
    expect(keywordRetriever.search('which bills are due', recs)[0]!.record.id).toBe('bill_00000001');
    expect(keywordRetriever.search('', recs)).toHaveLength(0);
  });
});
