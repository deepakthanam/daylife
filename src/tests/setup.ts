import 'fake-indexeddb/auto';
import { vi } from 'vitest';

// Minimal in-memory chrome.* stub for unit tests (no real extension APIs).
function area() {
  let data: Record<string, unknown> = {};
  return {
    get: vi.fn(async (k?: string | string[]) => {
      if (!k) return { ...data };
      const keys = Array.isArray(k) ? k : [k];
      return Object.fromEntries(keys.filter((x) => x in data).map((x) => [x, data[x]]));
    }),
    set: vi.fn(async (o: Record<string, unknown>) => {
      data = { ...data, ...o };
    }),
    remove: vi.fn(async (k: string | string[]) => {
      for (const x of Array.isArray(k) ? k : [k]) delete data[x];
    }),
    clear: vi.fn(async () => {
      data = {};
    }),
  };
}
const alarms = new Map<string, { name: string; scheduledTime: number }>();
(globalThis as unknown as { chrome: unknown }).chrome = {
  runtime: { id: 'testextensionid', getURL: (p: string) => `chrome-extension://testextensionid/${p}`, getManifest: () => ({ version: '0.0.0' }) },
  storage: { local: area(), session: area(), onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
  alarms: {
    create: vi.fn(async (name: string, info: { when: number }) => {
      alarms.set(name, { name, scheduledTime: info.when });
    }),
    clear: vi.fn(async (name: string) => alarms.delete(name)),
    clearAll: vi.fn(async () => alarms.clear()),
    getAll: vi.fn(async () => [...alarms.values()]),
  },
  tabs: { create: vi.fn(async () => ({})) },
};
