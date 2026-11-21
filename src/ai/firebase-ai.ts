/**
 * The ONLY module that talks to Firebase AI Logic. Loaded lazily (dynamic import) so the SDK is not
 * part of the initial side-panel bundle and nothing initialises on startup.
 *
 * On-device inference uses Firebase AI Logic hybrid inference (`getGenerativeModel` with an
 * InferenceMode); the SDK drives Chrome's built-in Gemini Nano via the Prompt API.
 *
 * Safety guard (verified against @firebase/ai 2.x source in firebase@13.4.0): when `globalThis.LanguageModel`
 * is absent the SDK creates NO on-device adapter and then sends every request to the cloud even
 * in ONLY_ON_DEVICE mode. We therefore refuse ONLY_ON_DEVICE calls ourselves when the Prompt API is
 * missing, and we double-check `inferenceSource` on every response.
 */
import type { GenerativeModel, HybridParams, Part, GenerateContentResult, ChatSession } from 'firebase/ai';
import { getFirebase } from '../firebase/app';
import type { SdkMode } from '../core/policy';
import { schemas, type SchemaName, type SchemaOutput } from './schemas';

const env = import.meta.env;
export const CLOUD_MODEL = (env.VITE_AI_CLOUD_MODEL as string | undefined) || 'gemini-3.5-flash-lite';
const BACKEND = ((env.VITE_AI_BACKEND as string | undefined) || 'googleai') as 'googleai' | 'agentplatform';
let cloudModelOverride: string | null = null;
/** Set from Remote Config (validated there). */
export function setCloudModel(name: string | null) {
  cloudModelOverride = name;
  models.clear();
}
export const activeCloudModel = () => cloudModelOverride ?? CLOUD_MODEL;

export type InputKind = 'text' | 'image';
export type LocalStatus = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available';
export type InferenceSourceValue = 'on_device' | 'in_cloud';

interface LanguageModelStatic {
  availability(options?: unknown): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
}
const languageModelApi = (): LanguageModelStatic | undefined =>
  (globalThis as unknown as { LanguageModel?: LanguageModelStatic }).LanguageModel;

export const promptApiPresent = () => languageModelApi() !== undefined;

function createOptions(kind: InputKind) {
  return {
    expectedInputs: kind === 'image' ? [{ type: 'image' as const }, { type: 'text' as const, languages: ['en'] }] : [{ type: 'text' as const, languages: ['en'] }],
    expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
  };
}

/** Status check only (no download, no session). Uses the same options the SDK will use. */
export async function localModelStatus(kind: InputKind = 'text'): Promise<LocalStatus> {
  const api = languageModelApi();
  if (!api) return 'unsupported';
  try {
    return await api.availability(createOptions(kind));
  } catch {
    return 'unavailable';
  }
}

// ---------- model cache ----------
const models = new Map<string, GenerativeModel>();
let aiPromise: Promise<{ mod: typeof import('firebase/ai'); ai: import('firebase/ai').AI }> | null = null;

async function sdk() {
  aiPromise ??= (async () => {
    const [{ app }, mod] = await Promise.all([getFirebase(), import('firebase/ai')]);
    const backend = BACKEND === 'agentplatform'
      ? new mod.AgentPlatformBackend((env.VITE_AI_AGENT_PLATFORM_LOCATION as string | undefined) || 'us-central1')
      : new mod.GoogleAIBackend();
    return { mod, ai: mod.getAI(app, { backend }) };
  })();
  return aiPromise;
}

/** Preloads the SDK chunk (no model download) so a later click keeps its transient user activation. */
export function preloadAiSdk(): void {
  void sdk();
}

interface ModelOptions {
  mode: SdkMode;
  schema?: SchemaName;
  kind?: InputKind;
  grounding?: boolean;
  maxOutputTokens?: number;
}

async function getModel(o: ModelOptions): Promise<GenerativeModel> {
  const key = JSON.stringify([o.mode, o.schema, o.kind, o.grounding, o.maxOutputTokens, activeCloudModel()]);
  const cached = models.get(key);
  if (cached) return cached;
  const { mod, ai } = await sdk();
  const json = o.schema ? schemas[o.schema].json : undefined;
  const params: HybridParams = {
    mode: o.mode,
    onDeviceParams: {
      createOptions: createOptions(o.kind ?? 'text'),
      ...(json ? { promptOptions: { responseConstraint: json } } : {}),
    },
    inCloudParams: {
      model: activeCloudModel(),
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: o.maxOutputTokens ?? 1024,
        ...(json ? { responseMimeType: 'application/json', responseJsonSchema: json } : {}),
      },
      ...(o.grounding ? { tools: [{ googleSearch: {} }] } : {}),
    },
  };
  const model = mod.getGenerativeModel(ai, params);
  models.set(key, model);
  return model;
}

/**
 * Downloads/initialises Gemini Nano through the SDK. MUST be called from a user gesture handler.
 * Never called automatically.
 */
export async function initializeDeviceModel(onProgress: (fraction: number) => void, kind: InputKind = 'text'): Promise<void> {
  if (!promptApiPresent()) throw new LocalModelUnavailableError('This Chrome does not expose the Prompt API (LanguageModel).');
  const model = await getModel({ mode: 'only_on_device', kind });
  await model.initializeDeviceModel(onProgress);
}

export class LocalModelUnavailableError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'LocalModelUnavailableError';
  }
}
export class InferenceSourceViolation extends Error {
  constructor() {
    super('A local-only request did not report on-device inference. The result was discarded.');
    this.name = 'InferenceSourceViolation';
  }
}
export class ModelOutputError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'ModelOutputError';
  }
}

export interface GenerateArgs<N extends SchemaName> {
  mode: SdkMode;
  schema: N;
  prompt: string;
  image?: { mimeType: 'image/png' | 'image/jpeg' | 'application/pdf'; base64: string };
  signal?: AbortSignal;
  timeoutMs?: number;
}
export interface GenerateResult<T> {
  data: T;
  source: InferenceSourceValue;
}

/** Single-turn structured generation, validated against the schema's Zod contract. */
export async function generateStructured<N extends SchemaName>(a: GenerateArgs<N>): Promise<GenerateResult<SchemaOutput<N>>> {
  if (a.mode === 'only_on_device' && !promptApiPresent()) {
    // Without this guard the SDK would route to the cloud (no adapter is created).
    throw new LocalModelUnavailableError('On-device model is not available in this browser.');
  }
  const model = await getModel({ mode: a.mode, schema: a.schema, kind: a.image ? 'image' : 'text' });
  const parts: Part[] = a.image ? [{ type: 'inlineData', inlineData: { mimeType: a.image.mimeType, data: a.image.base64 } }, { type: 'text', text: a.prompt }] : [{ type: 'text', text: a.prompt }];
  const result: GenerateContentResult = await model.generateContent(parts, { signal: a.signal, timeout: a.timeoutMs ?? 60_000 });
  const source = checkSource(a.mode, result);
  return { data: parseAndValidate(a.schema, result.response.text()), source };
}

function checkSource(mode: SdkMode, result: GenerateContentResult): InferenceSourceValue {
  const reported = result.response.inferenceSource as InferenceSourceValue | undefined;
  if (mode === 'only_on_device') {
    if (reported !== 'on_device') throw new InferenceSourceViolation();
    return 'on_device';
  }
  if (mode === 'only_in_cloud') return reported ?? 'in_cloud';
  // prefer_on_device: trust only what the SDK reports; unknown is treated as cloud (the less private assumption).
  return reported ?? 'in_cloud';
}

export function parseAndValidate<N extends SchemaName>(schema: N, text: string): SchemaOutput<N> {
  let raw: unknown;
  try {
    // Some models wrap JSON in a code fence despite the constraint.
    raw = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new ModelOutputError('The model returned malformed JSON.');
  }
  const parsed = schemas[schema].zod.safeParse(raw);
  if (!parsed.success) throw new ModelOutputError(`The model response did not match the ${schema} schema.`);
  return parsed.data as SchemaOutput<N>;
}

/** Plain text generation (e.g. AI Lab demonstration). */
export async function generateText(mode: SdkMode, prompt: string, signal?: AbortSignal): Promise<{ text: string; source: InferenceSourceValue }> {
  if (mode === 'only_on_device' && !promptApiPresent()) throw new LocalModelUnavailableError('On-device model is not available in this browser.');
  const model = await getModel({ mode, maxOutputTokens: 400 });
  const result = await model.generateContent(prompt, { signal, timeout: 60_000 });
  return { text: result.response.text(), source: checkSource(mode, result) };
}

export interface Citation {
  uri: string;
  title?: string;
  /** Index of the grounding chunk this came from (to resolve groundingSupports). */
  chunkIndex?: number;
}
/** Cloud-only research with Google Search grounding. Returns citations from grounding metadata. */
/** Which part of the answer a set of grounding sources supports (indices into `citations` by chunkIndex). */
export interface GroundingSupportRef {
  text: string;
  chunkIndices: number[];
}

export async function groundedResearch(prompt: string, signal?: AbortSignal): Promise<{
  text: string;
  citations: Citation[];
  supports: GroundingSupportRef[];
  /** Google Search suggestions HTML (static HTML/CSS, no script) that the grounding terms require apps to display. */
  searchEntryHtml?: string;
  source: InferenceSourceValue;
}> {
  const model = await getModel({ mode: 'only_in_cloud', grounding: true, maxOutputTokens: 1200 });
  const result = await model.generateContent(prompt, { signal, timeout: 45_000 });
  const meta = result.response.candidates?.[0]?.groundingMetadata;
  const citations: Citation[] = [];
  (meta?.groundingChunks ?? []).forEach((c, chunkIndex) => {
    if (c.web?.uri) citations.push({ uri: c.web.uri, title: c.web.title, chunkIndex });
  });
  const supports = (meta?.groundingSupports ?? [])
    .filter((s) => s.segment?.text && s.groundingChunkIndices?.length)
    .map((s) => ({ text: s.segment!.text, chunkIndices: s.groundingChunkIndices! }));
  return { text: result.response.text(), citations, supports, searchEntryHtml: meta?.searchEntryPoint?.renderedContent, source: 'in_cloud' };
}

/** Multi-turn cloud chat. History lives in the returned session (memory only). */
export async function startCloudChat(systemText: string): Promise<ChatSession> {
  const model = await getModel({ mode: 'only_in_cloud', maxOutputTokens: 800 });
  return model.startChat({ history: [{ role: 'user', parts: [{ type: 'text', text: systemText }] }, { role: 'model', parts: [{ type: 'text', text: 'Understood.' }] }] });
}
