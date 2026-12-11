import { render } from 'preact';
import { act } from 'preact/test-utils';
import {
  addServerLogs,
  addCommLogs,
  subscribe,
  getSnapshot,
  patch,
  EMPTY_STATUS,
  EMPTY_PAGE_STATE,
} from '../src/web/client/lib/store.js';
import { DOCK_IDENTITY } from './helpers/dock-fixture.js';
import { hydrate } from '../src/web/client/lib/hydrate.js';
import { LogConsolePanel } from '../src/web/client/advanced/log-panel.js';
import { runWslHydrateRace } from './client-wsl.js';
import { KeyGridPreview } from '../src/web/client/components/KeyGridPreview.js';
import {
  applyTouchImage,
  attachTouchCanvas,
  resetTouchStrip,
} from '../src/web/client/touch-strip-preview.js';
import {
  applyStripWrite,
  attachZoneCanvas,
  resetStripZones,
} from '../src/web/client/strip-zone-preview.js';
import type { WidgetDisplayInfo } from '../src/web/client/ui-types.js';
import { root, check, solidJpeg, idle } from './client-helpers.js';

// B4: WS reconnect used to re-apply only images, leaving extraKeys/encoders/
// touchStripMode/brightnessOverride/updateInfo stale after an app restart.
// hydrate() is now the single entry point for both first load and reconnect.
export async function runHydrateRegression(): Promise<void> {
  patch({
    extraKeys: {},
    touchStripMode: 'elgato',
    brightnessOverride: true,
    updateInfo: undefined,
  });
  const state: Parameters<typeof hydrate>[0] = {
    ...EMPTY_STATUS,
    driverConnected: true,
    elgatoConnected: true,
    keyEvents: [],
    stats: { uptimeMs: 1, imagesSent: 0 },
    mockConfig: { ...DOCK_IDENTITY },
    deviceModels: [],
    deviceIdentity: { ...DOCK_IDENTITY },
    extraKeys: { '11': { widget: 'command', param: 'date' } },
    pages: [],
    pageState: EMPTY_PAGE_STATE,
    touchStripMode: 'deckbridge-repaint',
    touchStripRepaintMs: 5000,
    encoders: {},
    brightnessOverride: false,
    logLevel: 'info',
    logFilePath: '',
    multiDeck: false,
    keyPressEnabled: false,
    keepLastIcons: true,
    updateInfo: {
      enabled: true,
      current: '0.14.1',
      updateAvailable: true,
      latest: '0.15.0',
      canInstall: false,
    },
    elgatoAutoRestart: { enabled: true, delayS: 10, supported: true },
    extensions: { dir: '/ext', extensions: [] },
  };
  hydrate(state);
  const snap = getSnapshot();
  check(
    JSON.stringify(snap.extraKeys) ===
      JSON.stringify({ '11': { widget: 'command', param: 'date' } }),
    'hydrate() re-applies extraKeys',
  );
  check(snap.touchStripMode === 'deckbridge-repaint', 'hydrate() re-applies touchStripMode');
  check(!snap.brightnessOverride, 'hydrate() re-applies brightnessOverride');
  check(snap.updateInfo?.latest === '0.15.0', 'hydrate() re-applies updateInfo');
  check(snap.extensions.dir === '/ext', 'hydrate() re-applies extensions');
  await runWslHydrateRace(() => hydrate(state), check);
  patch({
    extraKeys: {},
    touchStripMode: 'elgato',
    brightnessOverride: true,
    updateInfo: undefined,
  });
}

/** Red channel at (x, y) once the async paint chain has drawn it. */
async function stripRed(x: number, y: number, want: (r: number) => boolean): Promise<number> {
  let r = -1;
  for (let i = 0; i < 50; i++) {
    const canvas = root.querySelector<HTMLCanvasElement>('canvas.touch-strip-preview');
    r = canvas?.getContext('2d')?.getImageData(x, y, 1, 1).data[0] ?? -1;
    if (want(r)) return r;
    await new Promise((res) => setTimeout(res, 10));
  }
  return r;
}

export async function runTouchStripPreview(): Promise<void> {
  await act(() => render(<KeyGridPreview keyCount={8} columns={4} dimmed={false} />, root));
  check(!root.querySelector('canvas.touch-strip-preview'), 'No strip canvas without a strip');

  applyTouchImage({ data: solidJpeg(40, 10, '#ff0000') });
  await act(() =>
    render(
      <KeyGridPreview
        keyCount={8}
        columns={4}
        dimmed={false}
        touchStrip={{ width: 40, height: 10 }}
      />,
      root,
    ),
  );
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.touch-strip-preview');
  check(canvas?.width === 40 && canvas.height === 10, 'Strip canvas uses the advertised size');
  check((await stripRed(5, 5, (r) => r > 200)) > 200, 'A frame seen before mount is painted');

  applyTouchImage({ data: solidJpeg(20, 10, '#0000ff'), region: { x: 20, y: 0, w: 20, h: 10 } });
  check((await stripRed(30, 5, (r) => r < 50)) < 50, 'A partial window lands at its region');
  check((await stripRed(5, 5, (r) => r > 200)) > 200, 'A partial window leaves the rest');

  resetTouchStrip();
  const alpha = canvas!.getContext('2d')!.getImageData(5, 5, 1, 1).data[3];
  check(alpha === 0, 'Dock switch clears the strip');
  await act(() => render(null, root));
}

/** Base64 JPEG of a black w×h block with coloured rects `[x, y, w, h, color]`. */
function rectsJpeg(w: number, h: number, rects: Array<[number, number, number, number, string]>) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  for (const [x, y, rw, rh, color] of rects) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, rw, rh);
  }
  return c.toDataURL('image/jpeg', 1).split(',')[1]!;
}

type Rgba = readonly [number, number, number, number];
const isRed = ([r, g, b]: Rgba) => r > 200 && g < 60 && b < 60;
const isBlue = ([r, g, b]: Rgba) => b > 200 && r < 60 && g < 60;
const isBlack = ([r, g, b, a]: Rgba) => a > 200 && r < 40 && g < 40 && b < 40;
const isBlank = ([, , , a]: Rgba) => a === 0;

/** Pixel at (x, y) once the async zone paint chain has drawn what `want` expects. */
async function zonePixel(
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
  want: (p: Rgba) => boolean,
) {
  let p: Rgba = [0, 0, 0, 0];
  for (let i = 0; i < 50; i++) {
    const d = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data;
    p = [d[0]!, d[1]!, d[2]!, d[3]!];
    if (want(p)) return true;
    await new Promise((res) => setTimeout(res, 10));
  }
  return false;
}

export function zone(wireId: number, stripX: number, rotate: 0 | 180 = 0): WidgetDisplayInfo {
  const label = `Zone ${wireId}`;
  return { wireId, label, width: 176, height: 112, stripX, rotate, flipH: false, flipV: false };
}

function zoneCanvas(z: WidgetDisplayInfo): { canvas: HTMLCanvasElement; detach: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = z.width;
  canvas.height = z.height;
  return { canvas, detach: attachZoneCanvas(canvas, z) };
}

// Device strip mirror (strip-zone-preview.ts): what each zone shows is exactly what
// the device received — slots, full-strip uploads sliced at stripX, orientation undone.
export async function runStripZonePreview(): Promise<void> {
  resetStripZones();
  const z1 = zoneCanvas(zone(1, 0));
  const z2 = zoneCanvas(zone(2, 204));
  check(z2.canvas.dataset.empty === 'true', 'A zone with no device write is marked empty');

  applyStripWrite({ wireId: 2, data: solidJpeg(176, 112, '#ff0000') });
  check(await zonePixel(z2.canvas, 88, 56, isRed), 'A slot write paints its zone');
  check(z2.canvas.dataset.empty === undefined, 'A painted zone is not marked empty');
  check(z1.canvas.dataset.empty === 'true', 'A slot write leaves other zones alone');

  const z3 = zoneCanvas(zone(3, 406, 180));
  const topRed = rectsJpeg(176, 112, [
    [0, 0, 176, 56, '#ff0000'],
    [0, 56, 176, 56, '#0000ff'],
  ]);
  applyStripWrite({ wireId: 3, data: topRed });
  check(
    (await zonePixel(z3.canvas, 88, 100, isRed)) && (await zonePixel(z3.canvas, 88, 10, isBlue)),
    'A rotate-180 zone is drawn upright (device top half lands at the bottom)',
  );

  applyStripWrite({ wireId: 1, data: solidJpeg(176, 112, '#0000ff') });
  check(await zonePixel(z1.canvas, 88, 56, isBlue), 'Slot 1 write paints zone 1');
  const full = rectsJpeg(800, 112, [[204, 0, 176, 112, '#ff0000']]);
  applyStripWrite({ wireId: 1, data: full, full: true });
  check(await zonePixel(z2.canvas, 88, 56, isRed), 'A full write is sliced at the zone stripX');
  check(
    await zonePixel(z1.canvas, 88, 56, isBlack),
    'A full write replaces an earlier slot write (zone 1 shows the strip, not the slot)',
  );
  applyStripWrite({ wireId: 2, data: solidJpeg(176, 112, '#0000ff') });
  check(await zonePixel(z2.canvas, 88, 56, isBlue), 'A slot write after a full write overrides it');

  applyStripWrite({ clear: true });
  check(
    (await zonePixel(z2.canvas, 88, 56, isBlank)) && z2.canvas.dataset.empty === 'true',
    'A clear blanks the zones and marks them empty',
  );

  applyStripWrite({ wireId: 4, data: solidJpeg(176, 112, '#ff0000') });
  const z4 = zoneCanvas(zone(4, 610));
  check(await zonePixel(z4.canvas, 88, 56, isRed), 'A canvas attached after a write paints it');
  resetStripZones();
  check(
    (await zonePixel(z4.canvas, 88, 56, isBlank)) && z4.canvas.dataset.empty === 'true',
    'Dock switch blanks the zones',
  );
  for (const z of [z1, z2, z3, z4]) z.detach();
}

/** Count Image.decode calls (the expensive step) while `fn` runs. */
async function countDecodes(fn: () => Promise<void>): Promise<number> {
  const proto = HTMLImageElement.prototype;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- re-called with the right this
  const origDecode = proto.decode;
  let n = 0;
  proto.decode = function (this: HTMLImageElement) {
    n++;
    return origDecode.call(this);
  };
  try {
    await fn();
  } finally {
    proto.decode = origDecode;
  }
  return n;
}

// F10: queued preview work stays bounded and obsolete work is never decoded.
export async function runPreviewBacklog(): Promise<void> {
  resetTouchStrip();
  const canvas = document.createElement('canvas');
  canvas.width = 40;
  canvas.height = 10;
  const red = solidJpeg(40, 10, '#ff0000');
  const detach = attachTouchCanvas(canvas);
  await idle();

  let decodes = await countDecodes(async () => {
    for (let i = 0; i < 100; i++) applyTouchImage({ data: red });
    await idle();
  });
  check(decodes <= 3, `A burst of 100 full frames decodes a bounded number (${decodes})`);

  decodes = await countDecodes(async () => {
    for (let i = 0; i < 100; i++) applyTouchImage({ data: red });
    resetTouchStrip();
    await idle();
  });
  check(decodes <= 1, `A reset during a backlog decodes no obsolete frames (${decodes})`);

  // Distinct partial windows keep their order: the later patch lands on top.
  const blue = solidJpeg(20, 10, '#0000ff');
  const green = solidJpeg(20, 10, '#00ff00');
  applyTouchImage({ data: solidJpeg(40, 10, '#000000') });
  applyTouchImage({ data: blue, region: { x: 0, y: 0, w: 20, h: 10 } });
  applyTouchImage({ data: green, region: { x: 10, y: 0, w: 20, h: 10 } });
  await idle();
  const px = (x: number) => canvas.getContext('2d')!.getImageData(x, 5, 1, 1).data;
  check(px(5)[2]! > 200 && px(25)[1]! > 200, 'Queued partial patches composite in order');
  check(px(15)[1]! > 200, 'The later overlapping patch lands on top');

  // Detach: nothing is painted to (or decoded for) a canvas that left.
  detach();
  const before = canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data.join();
  decodes = await countDecodes(async () => {
    applyTouchImage({ data: red });
    await idle();
  });
  check(decodes === 0, 'No decode while no canvas is attached');
  check(
    canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data.join() === before,
    'A detached canvas is not painted',
  );
  const again = attachTouchCanvas(canvas);
  check(await stripRed(5, 5, (r) => r > 200).then(() => true), 'Reattach repaints from cache');
  again();

  // Zone previews: reset during a backlog decodes nothing obsolete.
  resetStripZones();
  const z = zoneCanvas(zone(2, 204));
  const slotRed = solidJpeg(176, 112, '#ff0000');
  decodes = await countDecodes(async () => {
    for (let i = 0; i < 100; i++) applyStripWrite({ wireId: 2, data: slotRed });
    await idle();
  });
  check(decodes <= 3, `A burst of 100 slot writes decodes a bounded number (${decodes})`);
  check(await zonePixel(z.canvas, 88, 56, isRed), 'The newest slot write is painted');
  decodes = await countDecodes(async () => {
    for (let i = 0; i < 100; i++) applyStripWrite({ wireId: 2, data: slotRed, full: true });
    resetStripZones();
    await idle();
  });
  check(decodes <= 1, `Zone reset during a backlog decodes no obsolete writes (${decodes})`);
  z.detach();
  decodes = await countDecodes(async () => {
    applyStripWrite({ wireId: 2, data: slotRed });
    await idle();
  });
  check(decodes === 0, 'A detached zone canvas is not decoded for');
  resetStripZones();
}

const logEntry = (i: number) => ({
  ts: i,
  level: 'info' as const,
  component: 'c',
  message: `m${i}`,
});

// F19: a log batch is one copy + one notify, and the panel keeps up past the cap.
export async function runLogBatches(): Promise<void> {
  let notifies = 0;
  const unsub = subscribe(() => notifies++);
  const seq0 = getSnapshot().serverLogSeq;
  addServerLogs(Array.from({ length: 500 }, (_, i) => logEntry(i)));
  check(notifies === 1, 'A 500-entry batch notifies once');
  check(getSnapshot().serverLogSeq === seq0 + 500, 'The append sequence counts the batch');
  addServerLogs(Array.from({ length: 2500 }, (_, i) => logEntry(1000 + i)));
  const logs = getSnapshot().serverLogs;
  check(logs.length === 2000 && logs[1999]!.message === 'm3499', 'The cap keeps the newest 2000');
  addCommLogs([]);
  check(notifies === 2, 'An empty batch does not notify');
  unsub();

  await act(() => render(<LogConsolePanel />, root));
  await new Promise((res) => requestAnimationFrame(res));
  const pre = root.querySelector('pre')!;
  check(pre.children.length === 2000, 'The panel renders the capped log');
  addServerLogs([logEntry(9001), logEntry(9002)]);
  await new Promise((res) => requestAnimationFrame(res));
  await new Promise((res) => requestAnimationFrame(res));
  check(
    pre.children.length === 2000 && pre.lastElementChild!.textContent.includes('m9002'),
    'The panel keeps appending once the log is at the cap',
  );
  await act(() => render(null, root));
}
