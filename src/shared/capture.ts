/** Capture hand-off between the service worker and side panel (chrome.storage.session, trusted contexts only). */
import { z } from 'zod';

export const CAPTURE_ACTIONS = [
  'save_selection', 'save_article', 'save_product', 'save_link', 'save_invoice', 'save_event', 'save_learning',
  'save_news', 'save_document_ref', 'create_reminder', 'explain', 'check_suspicious',
] as const;
export type CaptureAction = (typeof CAPTURE_ACTIONS)[number];

export const zPendingCapture = z.object({
  id: z.string().max(64),
  action: z.enum(CAPTURE_ACTIONS),
  text: z.string().max(20000),
  url: z.string().max(4000),
  title: z.string().max(300),
  linkUrl: z.string().max(4000).optional(),
  product: z
    .object({
      name: z.string().max(300).optional(), brand: z.string().max(120).optional(), price: z.number().optional(),
      currency: z.string().max(3).optional(), merchant: z.string().max(200).optional(), warranty: z.string().max(200).optional(),
      specs: z.array(z.string().max(150)).max(12),
    })
    .optional(),
  sensitivePage: z.boolean(),
  truncated: z.boolean(),
  at: z.string(),
  error: z.string().max(300).optional(),
});
export type PendingCapture = z.infer<typeof zPendingCapture>;
export const CAPTURE_KEY = 'pendingCapture';

/** Pages where Day In Life will not read page content (only explicit selections). */
export function isSensitiveUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      /(^|\.)(accounts\.google\.com|login\.|signin\.|auth\.|secure\.|pay\.|checkout\.|paypal\.com|stripe\.com)/i.test(u.hostname) ||
      /\/(login|signin|sign-in|auth|checkout|payment|pay|billing|password|account\/security)(\/|$)/i.test(u.pathname) ||
      /(bank|banking)/i.test(u.hostname)
    );
  } catch {
    return true;
  }
}

/** Messages the service worker accepts from extension pages. */
export const zPanelMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reminders.resync') }),
  z.object({ type: z.literal('ping') }),
]);
export type PanelMessage = z.infer<typeof zPanelMessage>;

/** Only our own extension pages (never content scripts / web pages / other extensions) may message the SW. */
export function isTrustedSender(sender: chrome.runtime.MessageSender, extensionId: string, extensionOrigin: string): boolean {
  return sender.id === extensionId && !sender.tab && typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin);
}
