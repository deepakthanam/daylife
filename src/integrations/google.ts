/**
 * Google Workspace integrations (Gmail, Calendar, Tasks) via official REST APIs.
 *
 * - Authorization is separate from Firebase identity and incremental: each feature requests only its
 *   own scopes when the user enables it (chrome.identity.getAuthToken with `scopes`).
 * - Chrome's identity cache holds tokens; Day In Life never persists them and they never enter prompts.
 * - Queries are bounded (time window + maxResults). No mailbox crawling. Gmail bodies are not fetched:
 *   only Subject/From/Date headers and Google's short snippet.
 * - Write operations (create event/task) exist only behind explicit user confirmation in the UI.
 */
import { audit } from '../data/repository';

export type Integration = 'gmail' | 'calendar' | 'tasks';
export const SCOPES: Record<Integration, { read: string[]; write?: string[] }> = {
  gmail: { read: ['https://www.googleapis.com/auth/gmail.readonly'] },
  calendar: { read: ['https://www.googleapis.com/auth/calendar.readonly'], write: ['https://www.googleapis.com/auth/calendar.events'] },
  tasks: { read: ['https://www.googleapis.com/auth/tasks.readonly'], write: ['https://www.googleapis.com/auth/tasks'] },
};
const BASE_SCOPES = ['openid', 'email', 'profile'];

interface ConnState {
  connectedAt: string;
  write?: boolean;
}
const KEY = 'integrations';

export async function connections(): Promise<Partial<Record<Integration, ConnState>>> {
  return ((await chrome.storage.local.get(KEY))[KEY] as Partial<Record<Integration, ConnState>> | undefined) ?? {};
}

async function token(service: Integration, interactive: boolean, write = false): Promise<string> {
  const scopes = [...BASE_SCOPES, ...SCOPES[service].read, ...(write ? (SCOPES[service].write ?? []) : [])];
  let result: chrome.identity.GetAuthTokenResult;
  try {
    result = await chrome.identity.getAuthToken({ interactive, scopes });
  } catch (e) {
    throw new IntegrationError(service, interactive ? `Google did not grant access: ${(e as Error).message}` : 'Reconnect required', !interactive);
  }
  if (!result.token) throw new IntegrationError(service, 'No token returned', true);
  return result.token;
}

export class IntegrationError extends Error {
  constructor(public service: Integration, msg: string, public needsReconnect = false) {
    super(msg);
    this.name = 'IntegrationError';
  }
}

export async function connect(service: Integration, write = false): Promise<void> {
  await token(service, true, write);
  const c = await connections();
  c[service] = { connectedAt: new Date().toISOString(), write: write || c[service]?.write };
  await chrome.storage.local.set({ [KEY]: c });
  await audit('integration.connect', { service, write });
}

/**
 * Disconnect: drop the cached token and revoke the grant at Google. Note: Google revokes the whole
 * grant for this OAuth client, so other connected Google features need reconnecting.
 */
export async function disconnect(service: Integration): Promise<void> {
  try {
    const t = await token(service, false);
    await chrome.identity.removeCachedAuthToken({ token: t });
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(t)}` });
  } catch {
    /* already disconnected */
  }
  const c = await connections();
  delete c[service];
  await chrome.storage.local.set({ [KEY]: c });
  await audit('integration.disconnect', { service });
}

async function api<T>(service: Integration, url: string, init: RequestInit = {}, write = false): Promise<T> {
  let t = await token(service, false, write);
  const go = () => fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' } });
  let res = await go();
  if (res.status === 401) {
    // Expired/revoked: drop from cache and retry once silently.
    await chrome.identity.removeCachedAuthToken({ token: t });
    t = await token(service, false, write);
    res = await go();
  }
  if (res.status === 401 || res.status === 403) throw new IntegrationError(service, 'Access was revoked or not granted. Reconnect to continue.', true);
  if (!res.ok) throw new IntegrationError(service, `Google API error ${res.status}`);
  return (await res.json()) as T;
}

// ---------------- Gmail ----------------
export interface EmailRef {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  link: string;
}

const GMAIL_QUERY =
  'newer_than:21d -in:chats -category:promotions -category:social ' +
  '(invoice OR bill OR receipt OR statement OR "payment due" OR "order confirmation" OR "your order" OR shipped OR delivery OR appointment OR booking OR reservation OR warranty OR renewal)';

export async function fetchImportantEmails(max = 15): Promise<EmailRef[]> {
  const base = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
  const list = await api<{ messages?: { id: string; threadId: string }[] }>('gmail', `${base}?maxResults=${Math.min(max, 25)}&q=${encodeURIComponent(GMAIL_QUERY)}`);
  const out: EmailRef[] = [];
  for (const m of list.messages ?? []) {
    const msg = await api<{ id: string; threadId: string; snippet: string; payload: { headers: { name: string; value: string }[] } }>(
      'gmail',
      `${base}/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
    );
    const h = (n: string) => msg.payload.headers.find((x) => x.name.toLowerCase() === n.toLowerCase())?.value ?? '';
    out.push({
      id: msg.id, threadId: msg.threadId, subject: h('Subject').slice(0, 300), from: h('From').slice(0, 200), date: h('Date'),
      snippet: decodeEntities(msg.snippet ?? '').slice(0, 300), link: `https://mail.google.com/mail/u/0/#all/${msg.threadId}`,
    });
  }
  return out;
}

function decodeEntities(s: string): string {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

// ---------------- Calendar ----------------
export interface CalendarEvent {
  id: string;
  summary: string;
  start: string;
  end?: string;
  location?: string;
  htmlLink?: string;
  allDay: boolean;
}

export async function fetchUpcomingEvents(days = 7): Promise<CalendarEvent[]> {
  const now = new Date();
  const max = new Date(now.getTime() + days * 86_400_000);
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=${encodeURIComponent(now.toISOString())}&timeMax=${encodeURIComponent(max.toISOString())}`;
  const r = await api<{ items?: { id: string; summary?: string; start: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; location?: string; htmlLink?: string }[] }>('calendar', url);
  return (r.items ?? []).map((e) => ({
    id: e.id, summary: (e.summary ?? '(no title)').slice(0, 300), start: e.start.dateTime ?? e.start.date ?? '', end: e.end?.dateTime ?? e.end?.date,
    location: e.location?.slice(0, 300), htmlLink: e.htmlLink, allDay: !e.start.dateTime,
  }));
}

export function findConflicts(events: CalendarEvent[]): [CalendarEvent, CalendarEvent][] {
  const timed = events.filter((e) => !e.allDay && e.end).sort((a, b) => a.start.localeCompare(b.start));
  const out: [CalendarEvent, CalendarEvent][] = [];
  for (let i = 0; i < timed.length; i++)
    for (let j = i + 1; j < timed.length && Date.parse(timed[j]!.start) < Date.parse(timed[i]!.end!); j++) out.push([timed[i]!, timed[j]!]);
  return out;
}

/** Only called after an explicit confirmation dialog. */
export async function createCalendarEvent(e: { summary: string; start: string; end: string; description?: string }): Promise<CalendarEvent> {
  const c = await connections();
  if (!c.calendar?.write) await connect('calendar', true);
  const r = await api<{ id: string; htmlLink: string }>(
    'calendar', 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    { method: 'POST', body: JSON.stringify({ summary: e.summary.slice(0, 300), description: e.description?.slice(0, 2000), start: { dateTime: e.start }, end: { dateTime: e.end } }) },
    true,
  );
  await audit('action.execute', { action: 'calendar.create', external: true, origin: 'user' });
  return { id: r.id, summary: e.summary, start: e.start, end: e.end, htmlLink: r.htmlLink, allDay: false };
}

// ---------------- Tasks ----------------
export interface GTask {
  id: string;
  title: string;
  due?: string;
  notes?: string;
}
export async function fetchGoogleTasks(): Promise<GTask[]> {
  const r = await api<{ items?: { id: string; title: string; due?: string; notes?: string }[] }>(
    'tasks', 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?showCompleted=false&maxResults=30',
  );
  return (r.items ?? []).filter((t) => t.title).map((t) => ({ id: t.id, title: t.title.slice(0, 300), due: t.due, notes: t.notes?.slice(0, 500) }));
}
export async function createGoogleTask(title: string, due?: string): Promise<GTask> {
  const c = await connections();
  if (!c.tasks?.write) await connect('tasks', true);
  const r = await api<{ id: string; title: string; due?: string }>(
    'tasks', 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
    { method: 'POST', body: JSON.stringify({ title: title.slice(0, 300), ...(due ? { due: new Date(`${due}T00:00:00Z`).toISOString() } : {}) }) },
    true,
  );
  await audit('action.execute', { action: 'tasks.create', external: true, origin: 'user' });
  return { id: r.id, title: r.title, due: r.due };
}
