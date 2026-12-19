import { closeImageProc } from '../ffi/image-proc.js';
import type { DeviceImageSpec } from '../devices/driver.js';
import { ULANZI_D200_MODEL } from '../devices/ulanzi/ulanzi-d200.js';
import {
  CMD,
  DEFAULT_FONT,
  buildChunks,
  buildPacket,
  chunkBoundaryOffsets,
  encodeBrightness,
  isBoundaryByteSafe,
  parseIncoming,
} from '../devices/ulanzi/ulanzi-protocol.js';
import { buildPageZip, type PageSlot } from '../devices/ulanzi/ulanzi-zip.js';
import { canvasSliceToBmp, transformImageForDevice } from '../transform/translator.js';
import { DEFAULT_BRIGHTNESS } from '../shared/types.js';
import { D200Link } from './d200-link.js';
import { OPEN_REFUSED_HINTS, fail, findProbePath, initProbeLibs } from './probe-utils.js';

// Hardware check of isLengthSafe (.claude/plans/2026-12-17_d200-second-unit.md §10).
// fw 5.3.6 reads chunks until it holds len+2 bytes after the header, so a page whose
// length has (len + 8) % 1024 in {0, 1023} should leave the device waiting for bytes. Each
// case sends such a page, then GET_DEVICE_INFO: a missing 0x0303 reply = the page ate it.
// Boundary bytes are kept safe, so the length is the only variable.
//
// Usage: mise run d200-length-probe [-- --repeat <n>]   (default 3; stop DeckBridge first)

const PREFIX = '[len]';
const model = ULANZI_D200_MODEL;
const page = model.page!;
const SIZE = 196;
const SETTLE_MS = 400;
const REPLY_MS = 2000;
const HANDSHAKE_DRAIN_MS = 250;

/** `(len + 8) % 1024` for each case; 1022 is the control that must always answer. */
const CASES: ReadonlyArray<readonly [number, string]> = [
  [1022, 'safe control'],
  [1023, 'NEW rule: 1 spare byte'],
  [0, 'OLD rule: chunk edge'],
  [1022, 'safe control'],
];

const spec: DeviceImageSpec = {
  ...model.image,
  format: 'png',
  width: SIZE,
  height: SIZE,
  rotate: 0,
  flipH: false,
  flipV: false,
  maxBytes: 0,
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function log(...parts: unknown[]): void {
  console.log(PREFIX, ...parts);
}

function solid(r: number, g: number, b: number): Uint8Array {
  const rgb = new Uint8Array(SIZE * SIZE * 3);
  for (let i = 0; i < rgb.length; i += 3) {
    rgb[i] = r;
    rgb[i + 1] = g;
    rgb[i + 2] = b;
  }
  return transformImageForDevice(canvasSliceToBmp(rgb, SIZE, SIZE, 0, SIZE), spec);
}

/** Five solid keys; `shade` shifts the colors so a retry changes the PNG bytes. */
function slotsFor(shade: number): PageSlot[] {
  return [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [0, 255, 255],
  ].map(([r, g, b], i) => ({
    slotId: i,
    png: solid((r! + shade * 7) % 256, (g! + shade * 13) % 256, (b! + shade * 19) % 256),
    text: '',
  }));
}

let flushSeq = 1000;
/** A page whose (len + 8) % 1024 === `mod` and whose chunk-boundary bytes are all safe. */
function pageWithMod(mod: number): Uint8Array {
  for (let shade = 0; shade < 64; shade++) {
    const slots = slotsFor(shade);
    const opts = {
      columns: model.columns,
      smallWindowMode: page.smallWindowMode,
      smallWindowSlot: page.smallWindowSlot,
      font: DEFAULT_FONT,
      flushSeq: flushSeq++,
    };
    const base = buildPageZip(slots, { ...opts, padBytes: 1 });
    const want = base.length + ((mod - ((base.length + 8) % 1024) + 1024) % 1024);
    const zip = buildPageZip(slots, { ...opts, padBytes: 1 + want - base.length });
    if (zip.length !== want) throw new Error(`pad arithmetic off: ${zip.length} != ${want}`);
    if (chunkBoundaryOffsets(zip.length).every((o) => isBoundaryByteSafe(zip[o]!))) return zip;
  }
  throw new Error(`no page with mod ${mod} and safe boundary bytes`);
}

let infoReplies = 0;
function onReport(data: Uint8Array): void {
  const parsed = parseIncoming(data);
  if (parsed?.kind === 'info') infoReplies++;
  else if (parsed?.kind === 'button' && parsed.pressed) log(`press slot ${parsed.slotId}`);
}

/** Send `zip` as a page, then ask for device info; true when the device still answers. */
async function probeLength(link: D200Link, zip: Uint8Array): Promise<boolean> {
  for (const pkt of buildChunks(CMD.SET_BUTTONS, zip)) link.write(pkt);
  await sleep(SETTLE_MS);
  infoReplies = 0;
  link.write(buildPacket(CMD.GET_DEVICE_INFO, 0));
  await sleep(REPLY_MS);
  return infoReplies > 0;
}

async function main(): Promise<void> {
  const at = tjs.args.indexOf('--repeat');
  const repeat = at >= 0 ? Number(tjs.args[at + 1]) : 3;
  if (!Number.isInteger(repeat) || repeat < 1) fail(PREFIX, '--repeat needs a positive integer');
  await initProbeLibs();

  const link = new D200Link(onReport);
  try {
    link.open(findProbePath(model, PREFIX));
  } catch (e) {
    fail(PREFIX, `open failed: ${(e as Error).message}`, ...OPEN_REFUSED_HINTS);
  }
  link.on('error', (e: Error) => log(`error: ${e.message}`));
  link.on('disconnect', () => {
    log('device disconnected');
    tjs.exit(1);
  });
  tjs.addSignalListener('SIGINT', () => {
    link.close();
    closeImageProc();
    tjs.exit(0);
  });

  link.write(buildPacket(CMD.GET_DEVICE_INFO, 0));
  await sleep(HANDSHAKE_DRAIN_MS);
  link.write(buildPacket(CMD.UNLOCK, 0));
  const level = encodeBrightness(DEFAULT_BRIGHTNESS);
  link.write(buildPacket(CMD.BRIGHTNESS, level.length, level));

  const keepalive = setInterval(
    () => link.write(buildPacket(CMD.BRIGHTNESS, level.length, level)),
    page.keepaliveMs,
  );
  const tally = new Map<string, [number, number]>();
  for (let round = 0; round < repeat; round++) {
    for (const [mod, label] of CASES) {
      const zip = pageWithMod(mod);
      const ok = await probeLength(link, zip);
      const t = tally.get(label) ?? [0, 0];
      t[ok ? 0 : 1]++;
      tally.set(label, t);
      const verdict = ok ? 'answered' : 'NO REPLY (stalled)';
      log(`round ${round + 1} len ${zip.length} (len+8)%1024=${mod} [${label}] -> ${verdict}`);
    }
  }
  clearInterval(keepalive);
  for (const [label, [ok, bad]] of tally) log(`${label}: answered ${ok}, stalled ${bad}`);
  link.close();
  closeImageProc();
}

await main();
