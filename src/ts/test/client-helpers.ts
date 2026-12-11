import { act } from 'preact/test-utils';
import { EMPTY_STATUS } from '../src/web/client/lib/store.js';
import type { DockUi } from '../src/web/client/ui-types.js';

export const root = document.createElement('div');
document.body.appendChild(root);
export const results: string[] = [];
export const noop = (): void => {};

export function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
  results.push(message);
}

export async function click(selector: string): Promise<void> {
  const button = root.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`Missing button: ${selector}`);
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
}

export function elementText(selector: string): string {
  return root.querySelector(selector)?.textContent ?? '';
}

/** Base64 JPEG body of a solid w×h block. */
export function solidJpeg(w: number, h: number, color: string): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return c.toDataURL('image/jpeg', 1).split(',')[1]!;
}

export const idle = (ms = 150) => new Promise((res) => setTimeout(res, ms));

export interface StubCall {
  url: string;
  method: string;
  body: unknown;
}

/** Install a stub fetch; returns the recorded calls and a restore function. */
export function stubFetch(handler: (url: string, init?: RequestInit) => unknown): {
  calls: StubCall[];
  restore: () => void;
} {
  const calls: StubCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const result = (await handler(url, init)) as { status?: number; payload?: unknown };
    const status = result.status ?? 200;
    return {
      ok: status < 400,
      status,
      json: () => Promise.resolve(result.payload ?? {}),
      text: () => Promise.resolve(JSON.stringify(result.payload ?? {})),
    };
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

/** Let the panel's mount-time fetch chain settle before asserting. */
export async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

/** Minimum status the learn-mode grid prompts need. */
export const baseStatus = {
  ...EMPTY_STATUS,
  driverConnected: true,
  elgatoConnected: true,
  docks: [] as DockUi[],
};
