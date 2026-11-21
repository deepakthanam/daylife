/**
 * Deterministic inference policy router.
 *
 * Given an AI operation, the classifications of the data it would touch, user settings and the
 * runtime environment, decide WHERE inference may run. This is plain code, evaluated before any
 * model is called; model output can never influence it.
 *
 * Key rule: for any non-PUBLIC data we never hand fallback control to the SDK (no PREFER_ON_DEVICE).
 * We use ONLY_ON_DEVICE or ONLY_IN_CLOUD explicitly so a cloud hop is always a decision we made,
 * after consent where required.
 */
import { DATA_CLASS_ORDER, type DataClass } from '../shared/types';

export type InferencePolicy = 'LOCAL_ONLY' | 'PREFER_LOCAL' | 'CLOUD_ALLOWED' | 'USER_APPROVAL_REQUIRED';
/** Mirrors firebase/ai InferenceMode values (kept as literals so this module stays SDK-free and testable). */
export type SdkMode = 'only_on_device' | 'prefer_on_device' | 'only_in_cloud';

export type AiOperation =
  | 'summarize_selection' | 'classify_capture' | 'extract_invoice' | 'extract_document' | 'extract_product'
  | 'extract_image' | 'parse_reminder' | 'scam_check' | 'pii_check' | 'classify_email' | 'summarize_email'
  | 'ask' | 'ask_chat' | 'daily_briefing' | 'news_research' | 'product_research' | 'analyze_pdf' | 'explain_selection'
  | 'lab_test';

interface OpSpec {
  label: string;
  base: InferencePolicy;
  /** Capabilities the on-device model does not support (forces cloud). */
  needsCloud?: 'multi_turn' | 'grounding' | 'pdf';
  /** A deterministic implementation exists when no model may/can run. */
  deterministic?: boolean;
}

export const OPERATIONS: Record<AiOperation, OpSpec> = {
  summarize_selection: { label: 'Summarise selected content', base: 'PREFER_LOCAL' },
  explain_selection: { label: 'Explain selected content', base: 'PREFER_LOCAL' },
  classify_capture: { label: 'Classify captured content', base: 'PREFER_LOCAL', deterministic: true },
  extract_invoice: { label: 'Extract invoice details', base: 'PREFER_LOCAL', deterministic: true },
  extract_document: { label: 'Extract document metadata', base: 'PREFER_LOCAL', deterministic: true },
  extract_product: { label: 'Extract product details', base: 'PREFER_LOCAL', deterministic: true },
  extract_image: { label: 'Extract details from image', base: 'PREFER_LOCAL' },
  parse_reminder: { label: 'Create reminder from text', base: 'LOCAL_ONLY', deterministic: true },
  scam_check: { label: 'Suspicious message check', base: 'LOCAL_ONLY', deterministic: true },
  pii_check: { label: 'Sensitive information check', base: 'LOCAL_ONLY', deterministic: true },
  classify_email: { label: 'Classify email', base: 'LOCAL_ONLY', deterministic: true },
  summarize_email: { label: 'Summarise private email', base: 'LOCAL_ONLY' },
  ask: { label: 'Ask Day In Life (single question)', base: 'PREFER_LOCAL', deterministic: true },
  ask_chat: { label: 'Ask Day In Life (conversation)', base: 'CLOUD_ALLOWED', needsCloud: 'multi_turn' },
  daily_briefing: { label: 'Daily briefing', base: 'PREFER_LOCAL', deterministic: true },
  news_research: { label: 'Current news research', base: 'CLOUD_ALLOWED', needsCloud: 'grounding' },
  product_research: { label: 'Product research with current prices', base: 'CLOUD_ALLOWED', needsCloud: 'grounding' },
  analyze_pdf: { label: 'Analyse a PDF', base: 'CLOUD_ALLOWED', needsCloud: 'pdf' },
  lab_test: { label: 'Hybrid inference test', base: 'CLOUD_ALLOWED' },
};

export interface PolicyContext {
  cloudAiEnabled: boolean;
  cloudConfigured: boolean;
  /** `LanguageModel.availability()` reported 'available' for our options. */
  localAvailable: boolean;
  online: boolean;
}

export interface Decision {
  op: AiOperation;
  policy: InferencePolicy;
  route: 'local' | 'cloud' | 'deterministic' | 'blocked';
  sdkMode: SdkMode | null;
  requiresApproval: boolean;
  cloudPermitted: boolean;
  maxClass: DataClass;
  dataClasses: DataClass[];
  reason: string;
  /** For forced-local routes: alternative if the user explicitly asks to try cloud (never automatic). */
  cloudAlternative?: { requiresApproval: true } | undefined;
}

export function maxClassOf(classes: DataClass[]): DataClass {
  return classes.reduce<DataClass>((m, c) => (DATA_CLASS_ORDER.indexOf(c) > DATA_CLASS_ORDER.indexOf(m) ? c : m), 'PUBLIC');
}

export function decide(op: AiOperation, dataClasses: DataClass[], ctx: PolicyContext, forcePolicy?: InferencePolicy): Decision {
  const spec = OPERATIONS[op];
  const classes = [...new Set(dataClasses.length ? dataClasses : (['PUBLIC'] as DataClass[]))];
  const maxClass = maxClassOf(classes);

  // 1. Effective policy: operation base, tightened by data sensitivity. Never loosened.
  let policy: InferencePolicy = forcePolicy && rank(forcePolicy) > rank(spec.base) ? forcePolicy : spec.base;
  if (maxClass === 'HIGHLY_SENSITIVE') policy = 'LOCAL_ONLY';
  const cloudNeedsApproval = maxClass !== 'PUBLIC' || policy === 'USER_APPROVAL_REQUIRED';

  const cloudPermitted = policy !== 'LOCAL_ONLY' && ctx.cloudAiEnabled && ctx.cloudConfigured && ctx.online;
  const base = { op, maxClass, dataClasses: classes, cloudPermitted };

  const cloudBlockReason = (): string =>
    policy === 'LOCAL_ONLY'
      ? maxClass === 'HIGHLY_SENSITIVE'
        ? 'Highly sensitive data is processed on this device only.'
        : `${spec.label} is a local-only operation.`
      : !ctx.cloudAiEnabled
        ? 'Cloud AI is turned off in the Privacy Centre.'
        : !ctx.cloudConfigured
          ? 'Cloud AI is not configured (Firebase project missing).'
          : 'You are offline.';

  // 2. Operations the on-device model cannot perform.
  if (spec.needsCloud) {
    if (!cloudPermitted) {
      return { ...base, policy, route: spec.deterministic ? 'deterministic' : 'blocked', sdkMode: null, requiresApproval: false, reason: `${capabilityText(spec.needsCloud)} needs cloud AI. ${cloudBlockReason()}` };
    }
    return { ...base, policy: cloudNeedsApproval ? 'USER_APPROVAL_REQUIRED' : policy, route: 'cloud', sdkMode: 'only_in_cloud', requiresApproval: cloudNeedsApproval, reason: `${capabilityText(spec.needsCloud)} is not supported on-device.` };
  }

  // 3. Local-capable operations.
  if (ctx.localAvailable) {
    // Only public data may let the SDK fall back to cloud on its own.
    const sdkMode: SdkMode = maxClass === 'PUBLIC' && cloudPermitted && policy !== 'LOCAL_ONLY' ? 'prefer_on_device' : 'only_on_device';
    return { ...base, policy, route: 'local', sdkMode, requiresApproval: false, reason: 'Runs on this device with Gemini Nano.', cloudAlternative: undefined };
  }
  if (policy !== 'LOCAL_ONLY' && cloudPermitted) {
    return { ...base, policy: cloudNeedsApproval ? 'USER_APPROVAL_REQUIRED' : policy, route: 'cloud', sdkMode: 'only_in_cloud', requiresApproval: cloudNeedsApproval, reason: 'On-device model is not available.' };
  }
  return {
    ...base,
    policy,
    route: spec.deterministic ? 'deterministic' : 'blocked',
    sdkMode: null,
    requiresApproval: false,
    reason: `On-device model is not available. ${cloudBlockReason()}${spec.deterministic ? ' Using built-in rules instead.' : ''}`,
  };
}

function rank(p: InferencePolicy): number {
  return { CLOUD_ALLOWED: 0, PREFER_LOCAL: 1, USER_APPROVAL_REQUIRED: 2, LOCAL_ONLY: 3 }[p];
}

function capabilityText(c: NonNullable<OpSpec['needsCloud']>): string {
  return { multi_turn: 'Multi-turn conversation', grounding: 'Live web research', pdf: 'PDF analysis' }[c];
}
