/**
 * Day In Life background service worker (MV3). Event-driven and restart-safe:
 * no global state is relied upon between events, no timers/polling, no tab scanning.
 * Responsibilities: side panel behaviour, context menus, on-demand page reading after a user
 * gesture, reminder alarms -> notifications, and a validated message router.
 */
import { readProduct, readSelection, readVisibleText } from '../content/page-reader';
import { CAPTURE_KEY, isSensitiveUrl, isTrustedSender, zPanelMessage, type CaptureAction, type PendingCapture } from '../shared/capture';
import { dbByIndex, dbGet } from '../data/db';

const MAX_CHARS = 12_000;

type Ctx = 'page' | 'selection' | 'link';
const ctx = (c: Ctx[]) => c as unknown as [chrome.contextMenus.ContextType, ...chrome.contextMenus.ContextType[]];
const MENU: { id: CaptureAction; title: string; contexts: [Ctx, ...Ctx[]] }[] = [
  { id: 'save_selection', title: 'Save selected text', contexts: ['selection'] },
  { id: 'create_reminder', title: 'Create reminder from selection', contexts: ['selection'] },
  { id: 'save_invoice', title: 'Save invoice / bill details', contexts: ['selection'] },
  { id: 'save_event', title: 'Save as event', contexts: ['selection'] },
  { id: 'explain', title: 'Explain this', contexts: ['selection'] },
  { id: 'check_suspicious', title: 'Check if suspicious', contexts: ['selection', 'link'] },
  { id: 'save_article', title: 'Save article (read later)', contexts: ['page'] },
  { id: 'save_product', title: 'Save product', contexts: ['page', 'selection'] },
  { id: 'save_learning', title: 'Save learning material', contexts: ['page', 'selection'] },
  { id: 'save_news', title: 'Save news item', contexts: ['page', 'selection'] },
  { id: 'save_document_ref', title: 'Save document reference', contexts: ['page', 'link'] },
  { id: 'save_link', title: 'Save link', contexts: ['link'] },
];

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'daylife', title: 'Save to Day In Life', contexts: ctx(['page', 'selection', 'link']) });
    for (const m of MENU) chrome.contextMenus.create({ id: m.id, parentId: 'daylife', title: m.title, contexts: ctx(m.contexts) });
  });
  void resyncReminderAlarms();
});
chrome.runtime.onStartup.addListener(() => void resyncReminderAlarms());

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const action = MENU.find((m) => m.id === info.menuItemId)?.id;
  if (!action || !tab?.id || tab.id < 0) return;
  // Open first: sidePanel.open must run inside the user gesture, before any await.
  void chrome.sidePanel.open({ tabId: tab.id });
  void capture(action, tab, info);
});

async function capture(action: CaptureAction, tab: chrome.tabs.Tab, info: chrome.contextMenus.OnClickData): Promise<void> {
  const url = tab.url ?? info.pageUrl ?? '';
  const base: PendingCapture = {
    id: crypto.randomUUID(), action, text: '', url, title: tab.title?.slice(0, 300) ?? '', sensitivePage: isSensitiveUrl(url), truncated: false, at: new Date().toISOString(),
  };
  try {
    if (info.linkUrl && (action === 'save_link' || action === 'check_suspicious' || action === 'save_document_ref') && !info.selectionText) {
      await stash({ ...base, linkUrl: info.linkUrl.slice(0, 4000), text: info.linkUrl.slice(0, 4000) });
      return;
    }
    const target = { tabId: tab.id! };
    const wantsPage = ['save_article', 'save_product', 'save_learning', 'save_news', 'save_document_ref'].includes(action) && !info.selectionText;
    if (wantsPage && base.sensitivePage) {
      await stash({ ...base, error: 'Day In Life does not read sign-in, payment or banking pages. Select the text you want to save instead.' });
      return;
    }
    if (action === 'save_product') {
      const [res] = await chrome.scripting.executeScript({ target, func: readProduct, args: [MAX_CHARS] });
      const r = res?.result;
      if (!r) throw new Error('Could not read the page');
      if (r.hasPasswordField && !info.selectionText) throw new Error('This page contains a password field, so Day In Life will only read selected text.');
      await stash({ ...base, text: r.text, url: r.url, product: r.structured, truncated: r.truncated });
      return;
    }
    const [res] = await chrome.scripting.executeScript({ target, func: wantsPage ? readVisibleText : readSelection, args: [MAX_CHARS] });
    const r = res?.result;
    if (!r) throw new Error('Could not read the page');
    if (wantsPage && r.hasPasswordField) throw new Error('This page contains a password field, so Day In Life will only read selected text.');
    // Fallback to the menu's own selection text if the page returned nothing (e.g. selection in a PDF viewer).
    const text = r.text || info.selectionText?.slice(0, MAX_CHARS) || '';
    await stash({ ...base, text, url: r.url, title: r.title, truncated: r.truncated });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Could not read this page';
    const text = info.selectionText?.slice(0, MAX_CHARS) ?? '';
    await stash({ ...base, text, error: text ? undefined : /Cannot access|cannot be scripted|chrome:\/\//i.test(msg) ? 'Chrome does not allow extensions to read this page.' : msg.slice(0, 300) });
  }
}

async function stash(c: PendingCapture) {
  await chrome.storage.session.set({ [CAPTURE_KEY]: c });
}

// ---------------- Reminders ----------------
chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith('rem:')) return;
  void fireReminder(alarm.name.slice(4));
});

interface Row {
  id: string;
  kind: string;
  title?: string;
  sealed?: unknown;
  dueAt?: string;
  data?: { status?: string; notes?: string };
}

async function fireReminder(id: string) {
  const row = await dbGet<Row>('records', id);
  if (!row || row.kind !== 'reminder' || row.data?.status === 'dismissed') return;
  await chrome.notifications.create(`rem:${id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: 'Day In Life reminder',
    // Sealed (highly sensitive) reminders never show their content in OS notifications.
    message: row.sealed ? 'You have a private reminder. Open Day In Life to view it.' : (row.title ?? 'Reminder').slice(0, 200),
    priority: 1,
  });
}

chrome.notifications.onClicked.addListener((nid) => {
  if (!nid.startsWith('rem:')) return;
  void chrome.windows.getLastFocused().then((w) => (w.id !== undefined ? chrome.sidePanel.open({ windowId: w.id }) : undefined));
  void chrome.notifications.clear(nid);
});

async function resyncReminderAlarms() {
  const rows = await dbByIndex<Row>('records', 'kind', 'reminder');
  const existing = new Set((await chrome.alarms.getAll()).map((a) => a.name));
  for (const r of rows) {
    const when = r.dueAt ? Date.parse(r.dueAt) : NaN;
    if (Number.isFinite(when) && when > Date.now() && !existing.has(`rem:${r.id}`) && r.data?.status !== 'dismissed') {
      await chrome.alarms.create(`rem:${r.id}`, { when });
    }
  }
}

// ---------------- Message router ----------------
chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
  if (!isTrustedSender(sender, chrome.runtime.id, chrome.runtime.getURL(''))) return false;
  const parsed = zPanelMessage.safeParse(msg);
  if (!parsed.success) return false;
  switch (parsed.data.type) {
    case 'ping':
      sendResponse({ ok: true });
      return false;
    case 'reminders.resync':
      void resyncReminderAlarms().then(() => sendResponse({ ok: true }));
      return true;
  }
});
// Messages from web pages / other extensions are not accepted at all (no externally_connectable).
