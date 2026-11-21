import { useState } from 'react';
import { BookOpen, Check, Globe, Sparkles } from 'lucide-react';
import { useNav } from '../../App';
import { useSettings, useUnlocked } from '../../hooks';
import { Banner, Empty, errText, Spinner, TransparencyBar, useToast } from '../../ui';
import { createRecord, updateRecord } from '../../../data/repository';
import { research, runAi, type Transparency } from '../../../ai/engine';
import { prompts } from '../../../ai/prompts';
import { getFlags } from '../../../firebase/remote-config';
import type { Citation } from '../../../ai/firebase-ai';

export default function Knowledge() {
  const nav = useNav();
  const toast = useToast();
  const settings = useSettings();
  const { records } = useUnlocked('saved');
  const { records: goals } = useUnlocked('goal');
  const reading = records.filter((r) => ['article', 'news', 'learning', 'text', 'link'].includes(r.data.subtype));
  const [filter, setFilter] = useState<'unread' | 'all'>('unread');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [topic, setTopic] = useState('');
  const [news, setNews] = useState<{ text: string; citations: Citation[]; t: Transparency; fetchedAt: string; q: string } | null>(null);
  const [lastT, setLastT] = useState<Transparency | null>(null);
  const [busyNews, setBusyNews] = useState(false);
  const shown = reading.filter((r) => filter === 'all' || r.data.status === 'unread');

  const summarise = async (r: (typeof reading)[number]) => {
    setBusyId(r.id);
    try {
      const out = await runAi({ op: 'summarize_selection', schema: 'summary', prompt: prompts.summary(r.data.excerpt ?? r.data.summary ?? r.title), dataClasses: [r.classification], payloadSummary: `Saved text “${r.title}”`, cacheContent: r.data.excerpt ?? r.title });
      await updateRecord(r, { data: { summary: [out.data.summary, ...out.data.keyPoints.map((k) => `• ${k}`)].join('\n').slice(0, 3000) } });
      setLastT(out.t);
      toast('Summary saved');
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusyId(null);
    }
  };
  const searchNews = async () => {
    setBusyNews(true);
    try {
      const r = await research('news_research', `Give a short, neutral briefing of the latest news about: ${topic}. Use 3-5 bullet points with dates where known. Cite sources.`);
      setNews({ ...r, q: topic });
    } catch (e) {
      toast(errText(e), true);
    } finally {
      setBusyNews(false);
    }
  };

  return (
    <div>
      <div className="section-title"><span className="grow">Reading list</span>
        <div className="seg"><button aria-pressed={filter === 'unread'} onClick={() => setFilter('unread')}>Unread</button><button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button></div>
      </div>
      <div className="card flush">
        {shown.length === 0 ? <Empty icon={<BookOpen size={20} />} title="Nothing to read">Right-click any page → Save to Day In Life → Save article.</Empty> : (
          <ul className="list">
            {shown.map((r) => (
              <li key={r.id} className="item">
                <div className="grow" style={{ cursor: 'pointer' }} onClick={() => nav.openRecord(r.id)}>
                  <div className="title">{r.title} {r.demo && <span className="badge outline">DEMO</span>}</div>
                  <div className="meta">{r.data.subtype}{r.data.topic ? ` · ${r.data.topic}` : ''}{r.data.url ? ` · ${new URL(r.data.url).hostname}` : ''}</div>
                  {r.data.summary && <div className="small muted" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{r.data.summary.slice(0, 280)}</div>}
                </div>
                <div className="end">
                  {r.data.excerpt && <button className="btn sm ghost" disabled={busyId !== null} onClick={() => void summarise(r)}>{busyId === r.id ? <span className="spinner" /> : <Sparkles size={13} />} Summarise</button>}
                  {r.data.status === 'unread' && <button className="btn sm ghost" onClick={() => void updateRecord(r, { data: { status: 'read' } })}><Check size={13} /> Read</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {lastT && <TransparencyBar t={lastT} stored />}

      {goals.length > 0 && (
        <>
          <div className="section-title">Learning goals</div>
          <div className="card stack">
            {goals.map((g) => (
              <div key={g.id}>
                <div className="row between"><b className="small">{g.title}</b><span className="faint">{g.data.progress}%</span></div>
                <div className="progress" style={{ marginTop: 4 }}><div style={{ width: `${g.data.progress}%`, background: 'var(--green)' }} /></div>
                <div className="row" style={{ marginTop: 4 }}><span className="faint grow">{g.data.target}</span><button className="btn sm ghost" onClick={() => void updateRecord(g, { data: { progress: Math.min(100, g.data.progress + 10) } })}>+10%</button></div>
              </div>
            ))}
          </div>
        </>
      )}

      {getFlags().feature_news_research && (
        <>
          <div className="section-title">News research</div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (topic.trim()) void searchNews(); }}>
            <input className="input grow" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} placeholder="A topic, e.g. UK energy price cap" aria-label="News topic" />
            <button className="btn" disabled={!topic.trim() || busyNews || !settings.cloudAiEnabled}><Globe size={14} /></button>
          </form>
          <div className="faint" style={{ marginTop: 4 }}>Current news uses cloud AI with Google Search. Only the topic you type is sent.</div>
          {busyNews && <div style={{ marginTop: 8 }}><Spinner label="Searching…" /></div>}
          {news && (
            <div className="card" style={{ marginTop: 10 }}>
              <Banner tone="blue">AI interpretation of web sources (fetched {new Date(news.fetchedAt).toLocaleString()}). Check the original sources for exact statements.</Banner>
              <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{news.text}</div>
              <div className="stack small" style={{ marginTop: 8 }}>
                <b>Sources</b>
                {news.citations.length ? news.citations.map((c, i) => <a key={i} href={c.uri} target="_blank" rel="noreferrer">{c.title ?? c.uri}</a>) : <span className="faint">No citations were returned — treat this summary with caution.</span>}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn sm" onClick={async () => { await createRecord({ kind: 'saved', title: `News: ${news.q}`.slice(0, 120), data: { subtype: 'news', summary: news.text.slice(0, 3000), url: news.citations[0]?.uri, status: 'unread', topic: news.q.slice(0, 80) } }); toast('Saved to reading list'); }}>Save to reading list</button>
              </div>
              <TransparencyBar t={news.t} stored={false} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
