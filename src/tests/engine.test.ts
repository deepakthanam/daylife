/**
 * AI engine routing tests with a MOCKED Firebase AI module. These verify Day In Life's routing, consent and
 * fallback logic only. They are not evidence of real inference; real local/cloud inference is demonstrated
 * in the extension's Hybrid AI Lab (see docs/local-development.md).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { mode: string }[] = [];
let localStatus = 'available';
let localFails = false;
let reportedSource: 'on_device' | 'in_cloud' = 'on_device';

vi.mock('../ai/firebase-ai', () => ({
  localModelStatus: vi.fn(async () => localStatus),
  activeCloudModel: () => 'mock-model',
  generateStructured: vi.fn(async (a: { mode: string }) => {
    calls.push({ mode: a.mode });
    if (a.mode === 'only_on_device' && localFails) throw new Error('local failure');
    const source = a.mode === 'only_in_cloud' ? 'in_cloud' : reportedSource;
    return { data: { sentiment: 'neutral', topic: a.mode }, source };
  }),
}));
vi.mock('../firebase/app', () => ({ cloudConfigured: true, firebaseConfigured: true, isDevBuild: true, appCheckAvailable: true, getFirebase: vi.fn() }));

const { runAi, refreshLocalStatus, setConsentHandler, AiBlockedError, ConsentDeclinedError } = await import('../ai/engine');
const { prompts } = await import('../ai/prompts');
const { _setSettingsForTests } = await import('../shared/settings');

const args = (op: Parameters<typeof runAi>[0]['op'], cls: Parameters<typeof runAi>[0]['dataClasses'], fallback?: () => { sentiment: 'neutral'; topic: string }) => ({
  op, schema: 'labCheck' as const, prompt: prompts.lab('hello'), dataClasses: cls, payloadSummary: 'test', fallback,
});

describe('AI engine (mocked SDK)', () => {
  beforeEach(async () => {
    calls.length = 0;
    localStatus = 'available';
    localFails = false;
    reportedSource = 'on_device';
    _setSettingsForTests({ cloudAiEnabled: true });
    setConsentHandler(async () => false);
    await refreshLocalStatus(true);
  });

  it('runs on-device and reports the SDK inference source', async () => {
    const r = await runAi(args('extract_invoice', ['CONFIDENTIAL']));
    expect(calls).toEqual([{ mode: 'only_on_device' }]);
    expect(r.t.route).toBe('on_device');
  });

  it('local-only operations never call the cloud when local AI is missing', async () => {
    localStatus = 'unsupported';
    await refreshLocalStatus(true);
    const r = await runAi(args('scam_check', ['PERSONAL'], () => ({ sentiment: 'neutral', topic: 'rules' })));
    expect(calls).toHaveLength(0);
    expect(r.t.route).toBe('deterministic');
  });

  it('highly sensitive data does not fall back to cloud when the local model fails', async () => {
    localFails = true;
    setConsentHandler(async () => true); // even with consent
    await expect(runAi(args('extract_document', ['HIGHLY_SENSITIVE']))).rejects.toBeInstanceOf(AiBlockedError);
    expect(calls.map((c) => c.mode)).toEqual(['only_on_device']);
  });

  it('asks consent before sending personal data to the cloud, and respects a refusal', async () => {
    localStatus = 'unavailable';
    await refreshLocalStatus(true);
    const consent = vi.fn(async () => false);
    setConsentHandler(consent);
    await expect(runAi(args('ask', ['PERSONAL']))).rejects.toBeInstanceOf(ConsentDeclinedError);
    expect(consent).toHaveBeenCalledOnce();
    expect(calls).toHaveLength(0);
  });

  it('uses the cloud after approval and labels it', async () => {
    localStatus = 'unavailable';
    await refreshLocalStatus(true);
    setConsentHandler(async () => true);
    const r = await runAi(args('ask', ['PERSONAL']));
    expect(calls).toEqual([{ mode: 'only_in_cloud' }]);
    expect(r.t.route).toBe('in_cloud');
  });

  it('public data may use prefer_on_device and an SDK fallback is labelled as fallback', async () => {
    reportedSource = 'in_cloud';
    const r = await runAi(args('classify_capture', ['PUBLIC']));
    expect(calls).toEqual([{ mode: 'prefer_on_device' }]);
    expect(r.t).toMatchObject({ route: 'in_cloud', fellBack: true });
  });

  it('cloud AI switched off: personal tasks use rules, no network call', async () => {
    _setSettingsForTests({ cloudAiEnabled: false });
    localStatus = 'unavailable';
    await refreshLocalStatus(true);
    const r = await runAi(args('ask', ['PERSONAL'], () => ({ sentiment: 'neutral', topic: 'rules' })));
    expect(r.t.route).toBe('deterministic');
    expect(calls).toHaveLength(0);
  });
});
