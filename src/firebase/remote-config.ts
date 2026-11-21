/**
 * Remote Config: feature flags and safe model configuration only. Never secrets or user data.
 * Every value is validated; invalid values fall back to built-in defaults.
 */
import { z } from 'zod';
import { cloudConfigured, getFirebase } from './app';

export const RC_DEFAULTS = {
  cloud_model: '',
  feature_news_research: true,
  feature_product_research: true,
  feature_cloud_chat: true,
  max_local_input_chars: 12000,
};
export type Flags = typeof RC_DEFAULTS;

const zFlags = z.object({
  cloud_model: z.string().regex(/^$|^gemini-[a-z0-9.-]{1,40}$/),
  feature_news_research: z.boolean(),
  feature_product_research: z.boolean(),
  feature_cloud_chat: z.boolean(),
  max_local_input_chars: z.number().int().min(1000).max(30000),
});

let flags: Flags = RC_DEFAULTS;
export const getFlags = () => flags;

export async function fetchFlags(): Promise<Flags> {
  if (!cloudConfigured || (typeof navigator !== 'undefined' && !navigator.onLine)) return flags;
  try {
    const [{ app }, rc] = await Promise.all([getFirebase(), import('firebase/remote-config')]);
    const remote = rc.getRemoteConfig(app);
    remote.settings.minimumFetchIntervalMillis = 12 * 3600_000;
    remote.defaultConfig = RC_DEFAULTS;
    await rc.fetchAndActivate(remote);
    const candidate = {
      cloud_model: rc.getString(remote, 'cloud_model'),
      feature_news_research: rc.getBoolean(remote, 'feature_news_research'),
      feature_product_research: rc.getBoolean(remote, 'feature_product_research'),
      feature_cloud_chat: rc.getBoolean(remote, 'feature_cloud_chat'),
      max_local_input_chars: rc.getNumber(remote, 'max_local_input_chars'),
    };
    const parsed = zFlags.safeParse(candidate);
    if (parsed.success) {
      flags = parsed.data;
      const { setCloudModel } = await import('../ai/firebase-ai');
      setCloudModel(flags.cloud_model || null);
    }
  } catch {
    /* offline or not configured: keep defaults */
  }
  return flags;
}
