/**
 * Hybrid AI Lab - the Phase 1 engineering gate made visible. Runs REAL Firebase AI Logic hybrid inference
 * in each mode and shows the SDK-reported `inferenceSource`, so local vs cloud is proven, not asserted.
 */
import { useEffect, useRef, useState } from 'react';
import { Cloud, Cpu, Download, FlaskConical, ShieldCheck, Split } from 'lucide-react';
import { Banner, errText, Spinner } from '../ui';
import { useLocalModel, useOnline, useSettings } from '../hooks';
import { refreshLocalStatus } from '../../ai/engine';
import { cloudConfigured, firebaseConfigured, isDevBuild, appCheckAvailable } from '../../firebase/app';
import { audit } from '../../data/repository';
import type { SdkMode } from '../../core/policy';
import type { LocalStatus } from '../../ai/firebase-ai';

interface RunResult {
  mode: SdkMode;
  ok: boolean;
  source?: string;
  output?: string;
  error?: string;
  ms: number;
}

function chromeVersion(): string {
  const m = navigator.userAgent.match(/Chrome\/(\d+)/);
  return m ? m[1]! : 'unknown';
}

export default function AiLab() {
  const local = useLocalModel();
  const online = useOnline();
  const settings = useSettings();
  const [imageStatus, setImageStatus] = useState<LocalStatus | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [text, setText] = useState('The new library that opened in our town is wonderful — the children’s section is bright and the staff were so helpful.');
  const [busy, setBusy] = useState<SdkMode | null>(null);
  const [results, setResults] = useState<RunResult[]>([]);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    // Preload the SDK chunk (no model download) so the Enable click keeps its user activation.
    void import('../../ai/firebase-ai').then((m) => {
      m.preloadAiSdk();
      void m.localModelStatus('image').then(setImageStatus);
    });
  }, []);

  const enable = async () => {
    setInitError(null);
    setProgress(0);
    try {
      const { initializeDeviceModel } = await import('../../ai/firebase-ai');
      await initializeDeviceModel((f) => setProgress(f));
      setProgress(1);
      await audit('settings', { localModel: 'initialized' });
    } catch (e) {
      setInitError(errText(e));
      setProgress(null);
    } finally {
      void refreshLocalStatus(true);
    }
  };

  const run = async (mode: SdkMode) => {
    setBusy(mode);
    ctrl.current = new AbortController();
    const t0 = performance.now();
    try {
      const { generateStructured } = await import('../../ai/firebase-ai');
      const { prompts } = await import('../../ai/prompts');
      const r = await generateStructured({ mode, schema: 'labCheck', prompt: prompts.lab(text).text, signal: ctrl.current.signal, timeoutMs: 90_000 });
      setResults((rs) => [{ mode, ok: true, source: r.source, output: JSON.stringify(r.data), ms: Math.round(performance.now() - t0) }, ...rs].slice(0, 8));
      await audit('ai.inference', { op: 'lab_test', route: r.source, policy: mode, maxClass: 'PUBLIC', fellBack: false, cached: false });
    } catch (e) {
      setResults((rs) => [{ mode, ok: false, error: `${e instanceof Error ? e.name : 'Error'}: ${errText(e)}`, ms: Math.round(performance.now() - t0) }, ...rs].slice(0, 8));
    } finally {
      setBusy(null);
    }
  };

  const cloudReason = !firebaseConfigured ? 'Firebase project not configured' : !appCheckAvailable ? 'App Check unavailable in this build' : !settings.cloudAiEnabled ? 'Cloud AI is off in Privacy Centre' : !online ? 'Offline' : null;
  const promptApi = typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== 'undefined';
  const rows: [string, string, 'ok' | 'warn' | 'bad'][] = [
    ['Chrome version', chromeVersion(), Number(chromeVersion()) >= 139 ? 'ok' : 'bad'],
    ['Prompt API (LanguageModel)', promptApi ? 'present' : 'missing', promptApi ? 'ok' : 'bad'],
    ['Gemini Nano (text)', local, local === 'available' ? 'ok' : local === 'unsupported' || local === 'unavailable' ? 'bad' : 'warn'],
    ['Gemini Nano (image input)', imageStatus ?? '…', imageStatus === 'available' ? 'ok' : 'warn'],
    ['Firebase project', firebaseConfigured ? 'configured' : 'not configured (on-device only)', firebaseConfigured ? 'ok' : 'warn'],
    ['App Check', appCheckAvailable ? (isDevBuild ? 'debug provider (dev build)' : 'enabled') : 'not available', appCheckAvailable ? 'ok' : 'warn'],
    ['Cloud inference', cloudConfigured && settings.cloudAiEnabled ? 'allowed' : (cloudReason ?? 'off'), cloudReason ? 'warn' : 'ok'],
    ['Network', online ? 'online' : 'offline', online ? 'ok' : 'warn'],
  ];
  const tone = { ok: 'green', warn: 'amber', bad: 'red' } as const;

  return (
    <div className="stack">
      <div>
        <h1 className="page-title row"><FlaskConical size={20} /> Hybrid AI Lab</h1>
        <p className="page-sub">Proves real Firebase AI Logic hybrid inference. The source label comes from the SDK’s <span className="mono">inferenceSource</span>, not from Day In Life.</p>
      </div>

      <div className="card">
        <div className="card-head"><h3>Environment</h3><button className="btn sm ghost" onClick={() => void refreshLocalStatus(true)}>Recheck</button></div>
        <table className="compare">
          <tbody>
            {rows.map(([k, v, s]) => (
              <tr key={k}><th style={{ width: '48%' }}>{k}</th><td><span className={`badge ${tone[s]}`}>{v}</span></td></tr>
            ))}
          </tbody>
        </table>
        {!promptApi && (
          <div style={{ marginTop: 10 }}>
            <Banner tone="amber">
              On-device AI needs Chrome Desktop 139+ with the Prompt API. Open <span className="mono">chrome://flags/#prompt-api-for-gemini-nano-multimodal-input</span>, set it to <b>Enabled</b> and restart Chrome. Check hardware support at <span className="mono">chrome://on-device-internals</span>.
            </Banner>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head"><Download size={16} /><h3>Offline AI model</h3></div>
        {local === 'available' ? (
          <Banner tone="green" icon={<ShieldCheck size={16} />}>Gemini Nano is ready. Private tasks run on this device.</Banner>
        ) : (
          <>
            <p className="muted small" style={{ marginTop: 0 }}>
              Day In Life never downloads the model automatically. The first download can take several minutes and needs free disk space. You can postpone it; local-only features then use built-in rules.
            </p>
            <button className="btn primary" onClick={() => void enable()} disabled={progress !== null && progress < 1 || local === 'unsupported' || local === 'unavailable'}>
              <Cpu size={15} /> {local === 'downloading' ? 'Resume / track download' : 'Enable offline AI'}
            </button>
          </>
        )}
        {progress !== null && progress < 1 && (
          <div style={{ marginTop: 10 }}>
            <div className="progress" aria-label="Model download progress"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            <div className="faint" style={{ marginTop: 4 }}>{(progress * 100).toFixed(1)}% · Chrome continues the download if you close this panel.</div>
          </div>
        )}
        {local === 'downloading' && (
          <div style={{ marginTop: 10 }}>
            <Banner tone="blue">
              Chrome reports the model as <span className="mono">downloading</span>. Gemini Nano is several GB and progress
              can sit at 0% for a while before updating. Detailed status: <span className="mono">chrome://on-device-internals</span> → Model status.
              Press <b>Recheck</b> above when it finishes.
            </Banner>
          </div>
        )}
        {initError && <div style={{ marginTop: 10 }}><Banner tone="red">{initError}</Banner></div>}
      </div>

      <div className="card">
        <div className="card-head"><Split size={16} /><h3>Run a structured inference</h3></div>
        <label className="field">
          <span>Test text (treated as public — don’t paste personal information)</span>
          <textarea className="textarea" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="row wrap" style={{ marginTop: 10 }}>
          <button className="btn" disabled={!!busy || !text.trim()} onClick={() => void run('only_on_device')}><Cpu size={14} /> On-device only</button>
          <button className="btn" disabled={!!busy || !text.trim() || !!cloudReason} title={cloudReason ?? ''} onClick={() => void run('only_in_cloud')}><Cloud size={14} /> Cloud only</button>
          <button className="btn" disabled={!!busy || !text.trim() || !!cloudReason} title={cloudReason ?? ''} onClick={() => void run('prefer_on_device')}><Split size={14} /> Prefer on-device</button>
          {busy && <button className="btn ghost sm" onClick={() => ctrl.current?.abort()}>Cancel</button>}
        </div>
        {busy && <div style={{ marginTop: 8 }}><Spinner label={`Running ${busy.replace(/_/g, ' ')}…`} /></div>}
        <p className="faint" style={{ marginBottom: 0 }}>Schema: <span className="mono">{'{ sentiment: positive|neutral|negative, topic }'}</span> — enforced as <span className="mono">responseConstraint</span> on-device and <span className="mono">responseJsonSchema</span> in the cloud, then validated with Zod.</p>
      </div>

      {results.length > 0 && (
        <div className="card flush">
          <ul className="list">
            {results.map((r, i) => (
              <li className="item" key={i}>
                <div className="ico">{r.source === 'on_device' ? <Cpu size={15} /> : r.source === 'in_cloud' ? <Cloud size={15} /> : <FlaskConical size={15} />}</div>
                <div className="grow">
                  <div className="row wrap">
                    <span className="mono">mode={r.mode}</span>
                    {r.ok ? <span className={`badge ${r.source === 'on_device' ? 'green' : 'blue'}`}>inferenceSource={r.source}</span> : <span className="badge red">failed</span>}
                    <span className="faint">{r.ms} ms</span>
                  </div>
                  <div className="mono" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{r.ok ? r.output : r.error}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Banner icon={<ShieldCheck size={16} />}>
        Safety guard: Firebase AI Logic sends requests to the cloud when Chrome has no Prompt API, even in <span className="mono">ONLY_ON_DEVICE</span> mode. Day In Life checks for the Prompt API itself first, and discards any local-only response that doesn’t report <span className="mono">on_device</span>.
      </Banner>
    </div>
  );
}
