import { describe, expect, it } from 'vitest';
import { decide, type PolicyContext } from '../core/policy';

const full: PolicyContext = { cloudAiEnabled: true, cloudConfigured: true, localAvailable: true, online: true };
const noLocal: PolicyContext = { ...full, localAvailable: false };

describe('inference policy router', () => {
  it('runs local-capable tasks on device when the model is available', () => {
    const d = decide('extract_invoice', ['CONFIDENTIAL'], full);
    expect(d.route).toBe('local');
    expect(d.sdkMode).toBe('only_on_device'); // never let the SDK fall back on its own for non-public data
  });

  it('lets the SDK fall back automatically only for PUBLIC data', () => {
    expect(decide('classify_capture', ['PUBLIC'], full).sdkMode).toBe('prefer_on_device');
    expect(decide('classify_capture', ['PERSONAL'], full).sdkMode).toBe('only_on_device');
  });

  it('never routes HIGHLY_SENSITIVE data to the cloud', () => {
    for (const op of ['ask', 'extract_document', 'summarize_selection', 'classify_capture', 'ask_chat', 'analyze_pdf'] as const) {
      const d = decide(op, ['PERSONAL', 'HIGHLY_SENSITIVE'], noLocal);
      expect(d.route).not.toBe('cloud');
      expect(d.policy).toBe('LOCAL_ONLY');
      expect(d.cloudPermitted).toBe(false);
    }
  });

  it('keeps LOCAL_ONLY operations off the cloud even when local AI is missing', () => {
    for (const op of ['scam_check', 'parse_reminder', 'classify_email', 'pii_check'] as const) {
      const d = decide(op, ['PUBLIC'], noLocal);
      expect(d.route).toBe('deterministic');
      expect(d.cloudPermitted).toBe(false);
    }
    expect(decide('summarize_email', ['CONFIDENTIAL'], noLocal).route).toBe('blocked');
  });

  it('requires approval before personal data goes to the cloud', () => {
    const d = decide('ask', ['PERSONAL', 'CONFIDENTIAL'], noLocal);
    expect(d.route).toBe('cloud');
    expect(d.requiresApproval).toBe(true);
    expect(d.policy).toBe('USER_APPROVAL_REQUIRED');
  });

  it('does not require approval for public cloud research', () => {
    const d = decide('news_research', ['PUBLIC'], full);
    expect(d.route).toBe('cloud');
    expect(d.requiresApproval).toBe(false);
  });

  it('forces cloud for operations the on-device model cannot do', () => {
    expect(decide('ask_chat', ['PERSONAL'], full).route).toBe('cloud');
    expect(decide('analyze_pdf', ['CONFIDENTIAL'], full).sdkMode).toBe('only_in_cloud');
  });

  it('respects the master cloud switch, configuration and connectivity', () => {
    expect(decide('ask_chat', ['PERSONAL'], { ...full, cloudAiEnabled: false }).route).toBe('blocked');
    expect(decide('news_research', ['PUBLIC'], { ...full, cloudConfigured: false }).route).toBe('blocked');
    expect(decide('ask', ['PERSONAL'], { ...noLocal, online: false }).route).toBe('deterministic');
  });

  it('a forced policy can only tighten, never loosen', () => {
    expect(decide('scam_check', ['PUBLIC'], full, 'CLOUD_ALLOWED').policy).toBe('LOCAL_ONLY');
    expect(decide('classify_capture', ['PUBLIC'], noLocal, 'LOCAL_ONLY').route).toBe('deterministic');
  });
});
