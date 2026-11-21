/**
 * Guard against a verified SDK behaviour: without `globalThis.LanguageModel`, Firebase AI Logic creates no
 * on-device adapter and routes ONLY_ON_DEVICE requests to the cloud. Day In Life must refuse before the SDK is touched.
 */
import { describe, expect, it, vi } from 'vitest';

const getGenerativeModel = vi.fn();
vi.mock('firebase/ai', () => ({ getGenerativeModel, getAI: vi.fn(), GoogleAIBackend: vi.fn(), AgentPlatformBackend: vi.fn() }));
vi.mock('../firebase/app', () => ({ getFirebase: vi.fn(async () => ({ app: {} })), cloudConfigured: false }));

const { generateStructured, generateText, LocalModelUnavailableError, localModelStatus } = await import('../ai/firebase-ai');

describe('on-device guard', () => {
  it('refuses ONLY_ON_DEVICE without the Prompt API and never reaches the SDK', async () => {
    expect('LanguageModel' in globalThis).toBe(false);
    await expect(generateStructured({ mode: 'only_on_device', schema: 'labCheck', prompt: 'x' })).rejects.toBeInstanceOf(LocalModelUnavailableError);
    await expect(generateText('only_on_device', 'x')).rejects.toBeInstanceOf(LocalModelUnavailableError);
    expect(getGenerativeModel).not.toHaveBeenCalled();
    expect(await localModelStatus()).toBe('unsupported');
  });

  it('discards a local-only response that reports cloud inference', async () => {
    (globalThis as { LanguageModel?: unknown }).LanguageModel = { availability: async () => 'available' };
    getGenerativeModel.mockReturnValue({
      generateContent: async () => ({ response: { text: () => '{"sentiment":"neutral","topic":"x"}', inferenceSource: 'in_cloud' } }),
    });
    await expect(generateStructured({ mode: 'only_on_device', schema: 'labCheck', prompt: 'x' })).rejects.toThrow('did not report on-device');
    delete (globalThis as { LanguageModel?: unknown }).LanguageModel;
  });
});
