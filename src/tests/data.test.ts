import { beforeEach, describe, expect, it } from 'vitest';
import { dbAll, dbClear } from '../data/db';
import { lockVault, setupVault } from '../data/crypto';
import { ConflictError, createRecord, getRecord, isLocked, link, listRecords, relationsOf, updateRecord } from '../data/repository';
import { backoffMs, fromRemote, toRemote } from '../data/sync';
import { ActionRejectedError, executeAction } from '../core/actions';
import { parseAndValidate, ModelOutputError } from '../ai/firebase-ai';

async function reset() {
  lockVault();
  for (const s of ['records', 'relations', 'meta', 'audit', 'syncQueue'] as const) await dbClear(s);
}

describe('repository & Life Graph', () => {
  beforeEach(reset);

  it('seals HIGHLY_SENSITIVE records at rest (no plaintext title or fields)', async () => {
    await setupVault('correct horse battery', 1000);
    const rec = await createRecord({ kind: 'document', title: 'Passport', data: { category: 'identity', docType: 'Passport', referenceNumber: 'P1234567' } });
    expect(rec.classification).toBe('HIGHLY_SENSITIVE');
    const raw = JSON.stringify(await dbAll('records'));
    expect(raw).not.toContain('Passport');
    expect(raw).not.toContain('P1234567');
    lockVault();
    const locked = await getRecord(rec.id);
    expect(locked && isLocked(locked)).toBe(true);
  });

  it('refuses to create sensitive records while the vault is locked', async () => {
    await expect(createRecord({ kind: 'document', title: 'Medical letter', data: { category: 'health', docType: 'Letter' } })).rejects.toThrow('locked');
  });

  it('never lowers classification below the kind default', async () => {
    const r = await createRecord({ kind: 'bill', title: 'Water', classification: 'PUBLIC', data: { provider: 'W', category: 'water', status: 'pending', recurrence: 'monthly' } });
    expect(r.classification).toBe('CONFIDENTIAL');
  });

  it('links records and detects edit conflicts', async () => {
    const a = await createRecord({ kind: 'asset', title: 'Car', data: { category: 'vehicle', serviceHistory: [] } });
    const d = await createRecord({ kind: 'document', title: 'Car insurance', data: { category: 'insurance', docType: 'Policy', expiryDate: '2027-01-01' } });
    await link(d.id, a.id, 'insurance_of_asset');
    expect((await relationsOf(a.id))[0]).toMatchObject({ from: d.id, to: a.id, type: 'insurance_of_asset' });
    expect(d.dueAt).toBe('2027-01-01');
    const v2 = await updateRecord(d, { title: 'Car insurance 2027' });
    expect(v2.version).toBe(2);
    await expect(updateRecord(d, { title: 'stale edit' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('validates records strictly', async () => {
    await expect(createRecord({ kind: 'bill', title: 'X', data: { provider: 'X', category: 'water', status: 'pending', recurrence: 'monthly', amount: -5 } })).rejects.toThrow();
    expect((await listRecords()).length).toBe(0);
  });
});

describe('sync payloads', () => {
  beforeEach(reset);

  it('encrypts CONFIDENTIAL records before upload: no plaintext reaches Firestore', async () => {
    await setupVault('correct horse battery', 1000);
    const bill = await createRecord({ kind: 'bill', title: 'Credit card statement', data: { provider: 'Demo Bank', category: 'credit_card', amount: 1234.56, currency: 'GBP', status: 'pending', recurrence: 'monthly' } });
    const remote = await toRemote(bill, 'uid123');
    const s = JSON.stringify(remote);
    expect(remote.data).toBeUndefined();
    expect(s).not.toContain('Demo Bank');
    expect(s).not.toContain('1234.56');
    expect(Object.keys(remote).sort()).toEqual(['classification', 'deleted', 'enc', 'kind', 'schemaVersion', 'updatedAt', 'version']);
    expect(await fromRemote(bill.id, remote, 'uid123')).toEqual(bill);
    await expect(fromRemote(bill.id, remote, 'other-user')).rejects.toThrow(); // bound to owner + record id
  });

  it('keeps PERSONAL records readable for sync (not secret, user opted in)', async () => {
    const t = await createRecord({ kind: 'task', title: 'Buy milk', data: { status: 'open', priority: 'normal', recurrence: 'none' } });
    expect((await toRemote(t, 'u')).data?.title).toBe('Buy milk');
  });

  it('uses bounded exponential backoff with jitter', () => {
    expect(backoffMs(1, () => 0.5)).toBe(4000);
    expect(backoffMs(20, () => 0.5)).toBe(600_000);
    expect(backoffMs(3, () => 0)).toBe(8000);
  });
});

describe('action registry', () => {
  beforeEach(reset);

  it('rejects unknown actions, unconfirmed actions and model-proposed consequential actions', async () => {
    await expect(executeAction('run_code', {}, { origin: 'user', confirmed: true })).rejects.toBeInstanceOf(ActionRejectedError);
    await expect(executeAction('create_task', { title: 'x' }, { origin: 'model', confirmed: false })).rejects.toThrow('confirmation');
    await expect(executeAction('delete_record', { id: 'abcdefgh' }, { origin: 'model', confirmed: true })).rejects.toThrow('may not propose');
    await expect(executeAction('open_payment_page', { url: 'https://pay.example' }, { origin: 'user', confirmed: false })).rejects.toThrow('confirmation');
    await expect(executeAction('open_payment_page', { url: 'http://pay.example' }, { origin: 'user', confirmed: true })).rejects.toThrow('Invalid parameters');
    await expect(executeAction('__proto__', {}, { origin: 'user', confirmed: true })).rejects.toBeInstanceOf(ActionRejectedError);
  });

  it('validates parameters independently of the model', async () => {
    await expect(executeAction('create_reminder', { title: 'x', remindAt: '2001-01-01T00:00:00Z' }, { origin: 'model', confirmed: true })).rejects.toThrow('Invalid parameters');
    const ok = await executeAction('create_task', { title: 'Renew passport', dueDate: '2027-02-01' }, { origin: 'model', confirmed: true });
    expect(ok.record?.kind).toBe('task');
  });
});

describe('model output validation', () => {
  it('accepts valid JSON (even fenced) and rejects malformed or off-schema output', () => {
    expect(parseAndValidate('labCheck', '```json\n{"sentiment":"positive","topic":"library"}\n```')).toEqual({ sentiment: 'positive', topic: 'library' });
    expect(() => parseAndValidate('labCheck', 'Sure! Here you go')).toThrow(ModelOutputError);
    expect(() => parseAndValidate('labCheck', '{"sentiment":"ecstatic","topic":"x"}')).toThrow(ModelOutputError);
    expect(() => parseAndValidate('risk', '{"riskLevel":"low"}')).toThrow(ModelOutputError);
  });
  it('normalises unsafe values from the model', () => {
    const inv = parseAndValidate('invoice', '{"issuer":"A","totalAmount":"£1,204.50","currency":"gbp","dueDate":"not a date","category":"bogus"}');
    expect(inv).toMatchObject({ totalAmount: 1204.5, currency: 'GBP', dueDate: undefined, category: 'other' });
  });
});
