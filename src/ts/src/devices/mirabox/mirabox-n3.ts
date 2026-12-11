import { ELGATO_PLUS_PID, IMAGE_JPEG_QUALITY } from '../../shared/types.js';
import type { DeviceEmulation, DeviceModel } from '../driver.js';

// Mirabox N3 (6603:1003, mirajazz protocol 3): the AKP05's CRT wire (1024-byte BAT
// uploads, DIS/LIG/CONNECT keep-alive, ACK input reports) with a smaller panel — 6 LCD
// keys (3×2), 3 plain buttons and 3 pushable knobs. Facts and their source:
// ../PROVENANCE.md "Mirabox N3". Input codes verified on hardware (macOS).

/** wireInputToCora is indexed by input code: -1 everywhere but the listed codes. */
function inputMap(codeToCora: Record<number, number>): number[] {
  const map = Array.from({ length: 0x31 }, () => -1);
  for (const [code, cora] of Object.entries(codeToCora)) map[Number(code)] = cora;
  return map;
}

// Re-paired as a Stream Deck +: the 6 LCD keys take the left three columns (input codes
// 1-3 top, 4-6 bottom; image ids equal the input codes). The fourth column
// has no screen, so it takes two plain buttons (0x25 top, 0x30 bottom) and the third
// plain button (0x31) becomes dial 4's press. The knobs are dials 1-3.
export const N3_STREAM_DECK_PLUS_EMULATION = {
  image: {
    format: 'jpeg',
    width: 64,
    height: 64,
    rotate: 90,
    flipH: false,
    flipV: false,
    colorMode: 'rgb',
    maxBytes: 0xffff,
    quality: IMAGE_JPEG_QUALITY,
    resizeFilter: 'lanczos3',
    transform: 'sidecar',
  },
  keyMap: {
    coraToWireImage: [1, 2, 3, -1, 4, 5, 6, -1],
    wireInputToCora: inputMap({ 1: 0, 2: 1, 3: 2, 4: 4, 5: 5, 6: 6, 0x25: 3, 0x30: 7 }),
  },
} satisfies DeviceEmulation;

export const MIRABOX_N3_MODEL: DeviceModel = {
  id: 'mirabox-n3',
  sleep: 'mirabox-han',
  vendor: 'mirabox',
  protocol: 'ajazz-akp05',
  name: 'Mirabox N3',
  usbVendorId: 0x6603,
  usbProductIds: [0x1003],
  usagePage: 0xffa0,
  usage: 1,
  keyCount: 6,
  columns: 3,
  rows: 2,
  keyWidth: 64,
  keyHeight: 64,
  image: N3_STREAM_DECK_PLUS_EMULATION.image,
  wire: { packetSize: 1024, inSize: 512, reportId: 0 },
  keyMap: N3_STREAM_DECK_PLUS_EMULATION.keyMap,
  inputCodes: {
    keys: [1, 2, 3, 4, 5, 6, 0x25, 0x30],
    // Left, middle (top), right knob; the 4th entry is the 0x31 plain button.
    encoderPress: [0x33, 0x35, 0x34, 0x31],
    encoderRotate: [
      [0x90, 0x91],
      [0x50, 0x51],
      [0x60, 0x61],
    ],
  },
  cora: {
    productId: ELGATO_PLUS_PID,
    advertiseAs: 'stream-deck-plus',
    usePhysicalIdentity: false,
    emulations: { 'stream-deck-plus': N3_STREAM_DECK_PLUS_EMULATION },
  },
};
