import { useMemo, useState } from 'react';
import { EyeOff, Link2, MessageSquareWarning } from 'lucide-react';
import { Banner } from '../../ui';
import { SafetyCheck } from '../Capture';
import { analyzeUrl } from '../../../security/url-check';
import { detectPii, redactPii, summarizePii } from '../../../security/text-guards';

export default function Security() {
  const [tab, setTab] = useState<'message' | 'link' | 'pii'>('message');
  return (
    <div>
      <p className="page-sub">Checks run on this device. Day In Life never monitors your browsing — you choose what to check.</p>
      <div className="seg" role="group" aria-label="Safety tool">
        <button aria-pressed={tab === 'message'} onClick={() => setTab('message')}>Message</button>
        <button aria-pressed={tab === 'link'} onClick={() => setTab('link')}>Link</button>
        <button aria-pressed={tab === 'pii'} onClick={() => setTab('pii')}>Redact</button>
      </div>
      <div style={{ marginTop: 12 }}>{tab === 'message' ? <MessageCheck /> : tab === 'link' ? <LinkCheck /> : <Redact />}</div>
    </div>
  );
}

function MessageCheck() {
  const [text, setText] = useState('');
  const [run, setRun] = useState<{ id: string; text: string } | null>(null);
  return (
    <div className="stack">
      <label className="field"><span className="row"><MessageSquareWarning size={14} /> Paste a suspicious email, SMS or chat message</span>
        <textarea className="textarea" value={text} maxLength={6000} onChange={(e) => setText(e.target.value)} placeholder="e.g. “Your parcel is on hold. Pay the £1.99 redelivery fee at…”" /></label>
      <button className="btn primary" disabled={!text.trim()} onClick={() => setRun({ id: crypto.randomUUID(), text })}>Check message</button>
      {run && <div className="card"><SafetyCheck capture={run} cls="PERSONAL" /></div>}
    </div>
  );
}

function LinkCheck() {
  const [url, setUrl] = useState('');
  const res = useMemo(() => (url.trim() ? analyzeUrl(/^[a-z]+:/i.test(url.trim()) ? url : `https://${url.trim()}`) : null), [url]);
  const level = !res ? null : res.findings.some((f) => f.severity === 'high') ? 'high' : res.findings.some((f) => f.severity === 'medium') ? 'medium' : 'low';
  return (
    <div className="stack">
      <label className="field"><span className="row"><Link2 size={14} /> Link to check (it will not be opened)</span><input className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></label>
      {url.trim() && !res && <Banner tone="amber">That doesn’t look like a valid web address.</Banner>}
      {res && (
        <div className="card stack">
          <div><span className="faint">Real destination domain: </span><b className="mono">{res.host}</b></div>
          <Banner tone={level === 'high' ? 'red' : level === 'medium' ? 'amber' : 'green'}>
            {level === 'high' ? 'Strong warning signs.' : level === 'medium' ? 'Some warning signs.' : 'No common warning signs found.'} No check can guarantee a link is safe.
          </Banner>
          {res.findings.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{res.findings.map((f) => <li key={f.code}><span className={`badge ${f.severity === 'high' ? 'red' : f.severity === 'medium' ? 'amber' : ''}`}>{f.severity}</span> {f.message}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}

function Redact() {
  const [text, setText] = useState('');
  const matches = useMemo(() => detectPii(text), [text]);
  const summary = summarizePii(matches);
  const redacted = redactPii(text, matches);
  return (
    <div className="stack">
      <label className="field"><span className="row"><EyeOff size={14} /> Text to check for personal information</span><textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste text before sharing it with a website, chatbot or colleague" /></label>
      {text && (
        <div className="card stack">
          {matches.length === 0 ? <Banner tone="green">No emails, phone numbers, card numbers, bank or ID numbers detected.</Banner> : <Banner tone="amber">Found: {Object.entries(summary).map(([k, n]) => `${n} ${k}`).join(', ')}</Banner>}
          <div className="faint">Redacted version</div>
          <div className="recovery" style={{ whiteSpace: 'pre-wrap' }}>{redacted}</div>
          <button className="btn sm" onClick={() => void navigator.clipboard.writeText(redacted)}>Copy redacted text</button>
        </div>
      )}
    </div>
  );
}
