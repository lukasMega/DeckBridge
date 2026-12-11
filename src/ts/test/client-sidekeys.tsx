import { render } from 'preact';
import { act } from 'preact/test-utils';
import { getSnapshot, patch } from '../src/web/client/lib/store.js';
import { StandbyPanel } from '../src/web/client/simple/standby-panel.js';
import type { StandbyView } from '../src/web/contract-standby.js';
import { WideKeyPanel } from '../src/web/client/simple/wide-key-panel.js';
import { formatClock } from '../src/web/client/simple/wide-key-preview.js';
import type { WideKeyView } from '../src/web/contract-wide-key.js';
import { DockList } from '../src/web/client/simple/dock-cards.js';
import { ExtraKeysPanel } from '../src/web/client/simple/extra-keys-panel.js';
import { ChipRadioGroup } from '../src/web/client/components/ChipRadioGroup.js';
import { popoverShift } from '../src/web/client/lib/ui-hooks.js';
import type { DockUi } from '../src/web/client/ui-types.js';
import {
  root,
  noop,
  check,
  click,
  elementText,
  type StubCall,
  stubFetch,
  settle,
  baseStatus,
} from './client-helpers.js';
import { DOCKS, AKP05E_DOCK, checkSideKeysHelp, checkDeviceTestMode } from './client-docks.js';

const PREVIEW_SIZES = ['fit', -2, -1, 0, 1, 2] as const;

type Stub = ReturnType<typeof stubFetch>;
const lastPost = (stub: Stub, url: string): Record<string, unknown> | undefined =>
  stub.calls.findLast((c) => c.url === url)?.body as Record<string, unknown> | undefined;

const postedStyle = (stub: Stub): Record<string, unknown> =>
  (lastPost(stub, '/api/extra-key')?.style as Record<string, unknown> | undefined) ?? {};

async function checkTextSize(stub: Stub): Promise<void> {
  const cards = [...root.querySelectorAll('.xkey-card')];
  const size = (label: string): HTMLButtonElement =>
    cards[1]!.querySelector<HTMLButtonElement>(`.xkey-size button[aria-label="${label}"]`)!;
  check(
    cards[0]!.querySelector('.xkey-size') === null &&
      cards[1]!.querySelector('.xkey-size') !== null,
    'Text size control shows only on keys with a widget',
  );
  await act(() =>
    patch({ extraKeys: { '10': { widget: 'command', param: 'date', style: { textSize: 2 } } } }),
  );
  check(size('Larger text').disabled && !size('Smaller text').disabled, 'A+ disabled at +2');
  await act(() => size('Smaller text').click());
  check(
    JSON.stringify(lastPost(stub, '/api/extra-key')) ===
      JSON.stringify({ wireId: 10, widget: 'command', param: 'date', style: { textSize: 1 } }),
    'A− posts one step smaller with the rest of the widget config',
  );
  await act(() => size('Fit text').click());
  check(postedStyle(stub).textSize === 'fit', 'Fit posts fit');
  await act(() => size('Default text size').click());
  check(postedStyle(stub).textSize === 0, 'A posts the default size (the server drops it)');

  await act(() =>
    patch({ extraKeys: { '10': { widget: 'command', param: 'date', style: { textSize: -1 } } } }),
  );
  await click('button[aria-label="Bottom side key command settings"]');
  const configPop = root.querySelector('.xkey-popover');
  check(
    configPop?.getAttribute('role') === 'dialog' &&
      configPop.getAttribute('aria-label') === 'Bottom command settings',
    'The side-key config popover is a named dialog',
  );
  const interval = root.querySelector<HTMLInputElement>('.xkey-popover input')!;
  interval.value = '30';
  await act(() => {
    interval.dispatchEvent(new Event('change'));
  });
  check(
    lastPost(stub, '/api/extra-key')?.intervalMs === 30_000 && postedStyle(stub).textSize === -1,
    'Changing another widget setting keeps the text size',
  );
  await click('button[aria-label="Bottom side key command settings"]');
  await checkTextSizePicker(stub, cards[1]!);
  await checkWrapSelect(stub, cards[1]!);
  await checkTextStyle(stub, cards[1]!);
}

async function checkWrapSelect(stub: Stub, card: Element): Promise<void> {
  await act(() =>
    patch({ extraKeys: { '10': { widget: 'command', param: 'date', style: { textSize: 1 } } } }),
  );
  const select = card.querySelector<HTMLSelectElement>(
    'select[aria-label="Bottom line wrapping"]',
  )!;
  check(select.value === 'off', 'Wrap select defaults to off on a free-text widget');
  select.value = 'chars';
  await act(() => {
    select.dispatchEvent(new Event('change'));
  });
  check(
    JSON.stringify(lastPost(stub, '/api/extra-key')) ===
      JSON.stringify({
        wireId: 10,
        widget: 'command',
        param: 'date',
        style: { textSize: 1, wrap: 'chars' },
      }),
    'Wrap select posts the mode with the text size',
  );
  await act(() =>
    patch({ extraKeys: { '10': { widget: 'command', param: 'date', style: { wrap: 'words' } } } }),
  );
  await act(() =>
    card.querySelector<HTMLButtonElement>('button[aria-label="Larger text"]')!.click(),
  );
  check(postedStyle(stub).wrap === 'words', 'Size buttons keep the wrap mode');
  await act(() => patch({ extraKeys: { '10': { widget: 'clock', style: { wrap: 'words' } } } }));
  check(
    card.querySelector('select[aria-label="Bottom line wrapping"]') === null,
    'No wrap select on clock/date/weather',
  );
  const pushed = {
    widget: 'external' as const,
    param: 'obs-rec',
    expire: 'text' as const,
    fallbackText: 'Waiting',
    style: { textSize: 1 as const, color: '#00ff00', wrap: 'words' as const },
  };
  await act(() => patch({ extraKeys: { '10': pushed } }));
  const pushWrap = card.querySelector<HTMLSelectElement>(
    'select[aria-label="Bottom line wrapping"]',
  );
  check(pushWrap?.value === 'words', 'Push API exposes its saved line wrapping mode');
  for (const mode of ['chars', 'words', 'off']) {
    pushWrap!.value = mode;
    await act(() => {
      pushWrap!.dispatchEvent(new Event('change'));
    });
    check(
      JSON.stringify(lastPost(stub, '/api/extra-key')) ===
        JSON.stringify({
          wireId: 10,
          ...pushed,
          style: { ...pushed.style, wrap: mode === 'off' ? undefined : mode },
        }),
      `Push API wrap ${mode} preserves channel, expiry, fallback and other styling`,
    );
  }
  await act(() => patch({ extraKeys: { '10': { widget: 'command', param: 'date' } } }));
}

export const box = (left: number, top: number, w: number, h: number) => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

function checkPopoverShift(): void {
  const app = { left: 0, right: 500, top: 0, bottom: 800 };
  const anchor = box(20, 600, 40, 30);
  check(
    JSON.stringify(popoverShift(box(-210, 100, 270, 494), anchor, app)) ===
      JSON.stringify({ dx: 218, down: false }),
    "A popover cut at the app's left edge shifts right, 8 px in",
  );
  check(
    popoverShift(box(100, 100, 270, 494), anchor, app).dx === 0,
    'A popover inside the app stays put',
  );
  check(
    popoverShift(box(300, 100, 270, 494), anchor, app).dx === -78,
    'A popover cut at the right edge shifts left',
  );
  const high = box(20, 40, 40, 30);
  check(
    popoverShift(box(0, -460, 270, 494), high, app).down,
    'A popover cut at the top opens below when there is more room there',
  );
  check(
    !popoverShift(box(100, 4, 270, 494), box(20, 504, 40, 30), app).down,
    'It stays above when the room above is larger',
  );
}

async function checkTextStyle(stub: Stub, card: Element): Promise<void> {
  checkPopoverShift();
  const base = { widget: 'command' as const, param: 'date' };
  await act(() =>
    patch({ extraKeys: { '10': { ...base, style: { textSize: 1, wrap: 'words' } } } }),
  );
  const pop = (): Element | null => card.querySelector('.xkey-style-popover');
  const inPop = (sel: string): HTMLInputElement => pop()!.querySelector<HTMLInputElement>(sel)!;
  await act(() =>
    card.querySelector<HTMLButtonElement>('button[aria-label="Bottom text style"]')!.click(),
  );
  check(pop() !== null, 'Aa opens the text style popover');
  const keeps = (want: Record<string, unknown>): boolean =>
    JSON.stringify(lastPost(stub, '/api/extra-key')) ===
    JSON.stringify({ wireId: 10, ...base, style: { textSize: 1, wrap: 'words', ...want } });

  const cases: Array<[string, Record<string, unknown>]> = [
    ['[aria-label="Font"] button:nth-child(2)', { font: 'narrow' }],
    ['[aria-label="Font"] button:nth-child(3)', { font: 'slim' }],
    ['[aria-label="Align"] button:nth-child(1)', { align: 'left' }],
    ['[aria-label="Vertical"] button:nth-child(3)', { valign: 'bottom' }],
    ['button[aria-label="Text colour #ffd60a"]', { color: '#ffd60a' }],
    ['button[aria-label="Background #000000"]', { background: '#000000' }],
  ];
  for (const [sel, want] of cases) {
    await act(() => inPop(sel).click());
    check(keeps(want), `Style control posts ${JSON.stringify(want)} and keeps the rest`);
  }
  const custom = inPop('input[aria-label="Text colour custom colour"]');
  custom.value = '#ABCDEF';
  await act(() => {
    custom.dispatchEvent(new Event('change'));
  });
  check(keeps({ color: '#abcdef' }), 'Custom colour posts #rrggbb');
  const padding = inPop('.xkey-popover-field input');
  padding.value = '4';
  await act(() => {
    padding.dispatchEvent(new Event('change'));
  });
  check(keeps({ padding: 4 }), 'Padding posts px');
  padding.value = '99';
  await act(() => {
    padding.dispatchEvent(new Event('change'));
  });
  check(keeps({ padding: 4 }), 'Out-of-range padding is not posted');
  const gap = pop()!.querySelectorAll<HTMLInputElement>('.xkey-popover-field input')[1]!;
  gap.value = '-3';
  await act(() => {
    gap.dispatchEvent(new Event('change'));
  });
  check(keeps({ lineGap: -3 }), 'Line gap accepts a negative value');
  gap.value = '-9';
  await act(() => {
    gap.dispatchEvent(new Event('change'));
  });
  check(keeps({ lineGap: -3 }), 'Line gap below -8 is not posted');
  const boxes = [...pop()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  await act(() => boxes[0]!.click());
  check(keeps({ tightLines: true }), 'Tight lines posts tightLines');
  await act(() => boxes[1]!.click());
  check(keeps({ bold: true }), 'Bold posts bold');
  await act(() => boxes[2]!.click());
  check(keeps({ outline: '#000000' }), 'Outline posts a black outline');
  await act(() => boxes[3]!.click());
  check(keeps({ ellipsis: false }), 'Ellipsis off posts false');
  const reset = [...pop()!.querySelectorAll('button')].find(
    (b) => b.textContent === 'Reset style',
  )!;
  await act(() => reset.click());
  check(
    JSON.stringify(lastPost(stub, '/api/extra-key')) === JSON.stringify({ wireId: 10, ...base }),
    'Reset style posts no style',
  );
  await act(() =>
    card.querySelector<HTMLButtonElement>('button[aria-label="Bottom text style"]')!.click(),
  );
  await act(() => patch({ extraKeys: { '10': base } }));
}

async function checkPressAction(stub: Stub): Promise<void> {
  const card = [...root.querySelectorAll('.xkey-card')][1]!;
  const action = (): HTMLSelectElement =>
    card.querySelector<HTMLSelectElement>('select[aria-label="Bottom side key press action"]')!;
  const command = (): HTMLInputElement =>
    card.querySelector<HTMLInputElement>('input[aria-label="Bottom side key press command"]')!;
  check(
    action().value === 'refresh' && command().disabled,
    'Press action defaults to Refresh without a command; the command input is greyed out',
  );
  await act(() =>
    patch({ extraKeys: { '10': { widget: 'command', param: 'date', pressCommand: 'ls' } } }),
  );
  check(
    action().value === 'command' && !command().disabled && command().value === 'ls',
    'Press action defaults to Command when a press command is set',
  );
  action().value = 'both';
  await act(() => {
    action().dispatchEvent(new Event('change'));
  });
  check(
    JSON.stringify(lastPost(stub, '/api/extra-key/press')) ===
      JSON.stringify({ wireId: 10, action: 'both' }),
    'Press action select posts only the action, keeping the command',
  );
  await act(() => patch({ extraKeys: { '10': { widget: 'command', param: 'date' } } }));
}

async function checkTextSizePicker(stub: Stub, card: Element): Promise<void> {
  const size = (label: string): HTMLButtonElement =>
    card.querySelector<HTMLButtonElement>(`.xkey-size button[aria-label="${label}"]`)!;
  check(card.querySelector('.xkey-clipped') === null, 'No clipped badge by default');
  await act(() => patch({ extraKeyClipped: { '10': true } }));
  check(card.querySelector('.xkey-tile .xkey-clipped') !== null, 'Clipped badge on the tile');
  await act(() => patch({ extraKeyClipped: {} }));

  await act(() => size('Bottom text size previews').click());
  await settle();
  const thumbs = [...card.querySelectorAll<HTMLButtonElement>('.xkey-size-thumb')];
  check(
    lastPost(stub, '/api/extra-key/preview')?.wireId === 10 &&
      thumbs.length === 6 &&
      thumbs[1]!.getAttribute('aria-pressed') === 'false' &&
      thumbs[2]!.getAttribute('aria-pressed') === 'true' &&
      thumbs[5]!.textContent.includes('clipped'),
    'Size picker shows a thumbnail per size, marks the current one and clipped ones',
  );
  await act(() => thumbs[4]!.click());
  check(
    postedStyle(stub).textSize === 1 && card.querySelector('.xkey-size-picker') === null,
    'Picking a thumbnail posts that size and closes the picker',
  );
  await act(() => patch({ extraKeys: { '10': { widget: 'command', param: 'date' } } }));
}

function checkElgatoStripZones(strip: Element): void {
  check(
    strip.querySelectorAll('[role="list"] .strip-zone-canvas').length === 4 &&
      strip.querySelector('[role="tablist"]') === null &&
      strip.querySelector('[role="tabpanel"]') === null &&
      [...strip.querySelectorAll('.strip-zone-type')].every((t) => t.textContent === 'Elgato app'),
    'Elgato strip mode keeps the 4 zone previews, labelled Elgato app, with no tabs or panel',
  );
}

const zoneTabs = (strip: Element): HTMLButtonElement[] => [
  ...strip.querySelectorAll<HTMLButtonElement>('[role="tablist"] [role="tab"]'),
];
const selectedTab = (strip: Element): number =>
  zoneTabs(strip).findIndex((t) => t.getAttribute('aria-selected') === 'true');
const zoneTypes = (strip: Element): string =>
  [...strip.querySelectorAll('.strip-zone-type')].map((t) => t.textContent).join(',');

async function pressZoneKey(strip: Element, key: string): Promise<void> {
  const target = document.activeElement ?? zoneTabs(strip)[0]!;
  await act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

async function checkZoneKeyboard(strip: Element): Promise<void> {
  const tabs = (): Element[] => zoneTabs(strip);
  const at = (i: number): boolean =>
    selectedTab(strip) === i && tabs().indexOf(document.activeElement!) === i;
  zoneTabs(strip)[1]!.focus();
  await pressZoneKey(strip, 'ArrowRight');
  check(at(2), 'ArrowRight selects and focuses the next zone');
  await pressZoneKey(strip, 'End');
  check(at(3), 'End selects the last zone');
  await pressZoneKey(strip, 'Home');
  check(at(0), 'Home selects the first zone');
  await pressZoneKey(strip, 'ArrowLeft');
  check(at(3), 'ArrowLeft from the first zone wraps to the last');
  check(
    zoneTabs(strip).every((t, i) => t.tabIndex === (i === 3 ? 0 : -1)),
    'Only the selected tab is in the tab order',
  );
}

async function checkStripZoneTabs(stub: Stub, strip: Element): Promise<void> {
  const configs = {
    '10': { widget: 'command' as const, param: 'date' },
    '20': { widget: 'date' as const },
    '21': {
      widget: 'command' as const,
      param: 'uptime',
      style: { textSize: 1 as const, wrap: 'chars' as const },
    },
  };
  check(
    zoneTabs(strip).length === 4 && strip.querySelectorAll('[role="tabpanel"]').length === 1,
    'Override mode shows 4 zone tabs and exactly one settings panel',
  );
  await act(() => patch({ extraKeys: configs }));
  check(
    zoneTypes(strip) === 'Date,Command,App controls,App controls',
    'Zone indicators name each widget; unassigned zones show the app in repaint mode',
  );
  await act(() => patch({ touchStripMode: 'deckbridge-ignore' }));
  check(zoneTypes(strip) === 'Date,Command,Blank,Blank', 'Unassigned zones read Blank in ignore');
  await act(() => patch({ touchStripMode: 'deckbridge-repaint' }));

  const panel = (): Element => strip.querySelector('[role="tabpanel"]')!;
  const tabs = zoneTabs(strip);
  check(
    selectedTab(strip) === 0 &&
      panel().getAttribute('aria-labelledby') === tabs[0]!.id &&
      panel().querySelector('.strip-zone-title')?.textContent === 'Zone 1 zone',
    'The first zone is selected by default and labels the settings panel',
  );

  const canvases = [...strip.querySelectorAll('.strip-zone-canvas')];
  const callsBefore = stub.calls.length;
  await act(() => tabs[1]!.click());
  check(
    selectedTab(strip) === 1 &&
      panel().querySelector<HTMLInputElement>('.xkey-value input')?.value === 'uptime' &&
      stub.calls.length === callsBefore,
    'Clicking a zone selects it and shows its value, without posting anything',
  );
  const after = [...strip.querySelectorAll('.strip-zone-canvas')];
  check(
    after.length === 4 && after.every((c, i) => c === canvases[i]),
    'Selecting a zone keeps every preview canvas mounted',
  );

  const shows = panel().querySelector<HTMLSelectElement>('select.xkey-select')!;
  shows.value = 'clock';
  await act(() => {
    shows.dispatchEvent(new Event('change'));
  });
  check(
    JSON.stringify(lastPost(stub, '/api/extra-key')) ===
      JSON.stringify({ wireId: 21, widget: 'clock', style: { textSize: 1, wrap: 'chars' } }),
    'The panel edits the selected zone and keeps its display prefs',
  );
  check(
    panel().querySelector('button[aria-label$=" text style"]') !== null,
    'Strip zone panels show the Aa text style button',
  );

  const navBefore = stub.calls.length;
  await checkZoneKeyboard(strip);
  check(
    stub.calls.length === navBefore &&
      !stub.calls.some((c) => c.url === '/api/extra-key/run') &&
      stub.calls.filter((c) => c.url === '/api/extra-key/press').length ===
        stub.calls.filter((c, i) => i < callsBefore && c.url === '/api/extra-key/press').length,
    'Zone selection and keyboard navigation never post, run, or press',
  );

  await act(() => patch({ extraKeys: { ...configs, '23': { widget: 'clock' } } }));
  check(
    selectedTab(strip) === 3 && zoneTypes(strip).endsWith('Clock'),
    'A live config update keeps the selected zone',
  );

  const status = getSnapshot().status;
  await act(() =>
    patch({ status: { ...status, docks: [AKP05E_DOCK, { ...AKP05E_DOCK, index: 1 }] } }),
  );
  await act(() => patch({ status: { ...getSnapshot().status, selectedDock: 1 } }));
  check(selectedTab(strip) === 0, 'Switching docks resets the selection to the first zone');
  await act(() => patch({ status, extraKeys: { '10': configs['10'] } }));
}

async function checkSideKeyCards(sideKeys: Element): Promise<void> {
  const cards = [...sideKeys.querySelectorAll('.xkey-card')];
  check(
    cards.length === 2 &&
      cards.every(
        (card) =>
          card.querySelector('.xkey-tile') !== null &&
          card.querySelector('.xkey-press-label:last-of-type')?.textContent === 'On press',
      ),
    'Every side-key card has a preview tile and an on-press line',
  );
  check(
    cards[0]!.querySelector('.xkey-value') === null &&
      cards[1]!.querySelector('.xkey-value:not(.xkey-wide)') !== null &&
      cards[1]!.querySelector('.xkey-config-btn') !== null,
    'Value line shows only for widgets with a value, beside its settings button',
  );
  check(
    sideKeys.querySelector('.xkey-grid-head') === null &&
      cards.map((card) => card.querySelector('.xkey-tile-empty')?.textContent).join(',') ===
        'Top,Bottom',
    'Empty preview tiles show the key position',
  );
  await act(() => patch({ extraKeyImages: { '10': 'Qk0=' } }));
  check(
    cards[1]!.querySelector<HTMLImageElement>('.xkey-tile img')?.src ===
      'data:image/bmp;base64,Qk0=' && cards[0]!.querySelector('.xkey-tile img') === null,
    'Side-key tile shows the live widget image',
  );
  await act(() => patch({ extraKeyImages: {} }));
}

export const section = (title: string): Element =>
  root.querySelector(`[role="group"][aria-label="${title}"]`)!;
export const rows = (title: string, extra = ''): Element[] => [
  ...section(title).querySelectorAll(`.xkey-row:not(.xkey-grid-head)${extra}`),
];

export async function runSideKeysPanel(): Promise<void> {
  const stub = stubFetch((url) =>
    url === '/api/extra-key/preview'
      ? {
          payload: {
            wireId: 10,
            previews: PREVIEW_SIZES.map((textSize) => ({
              textSize,
              data: 'Qk0=',
              clipped: textSize === 2,
            })),
          },
        }
      : { payload: { dir: '', files: [], status: {} } },
  );
  try {
    await act(() =>
      patch({
        status: { ...baseStatus, docks: [AKP05E_DOCK], selectedDock: 0 },
        extraKeys: { '10': { widget: 'command', param: 'date' } },
        touchStripMode: 'elgato',
        encoders: { connectToApp: true },
      }),
    );
    await act(() => render(<ExtraKeysPanel />, root));
    await settle();

    await checkSideKeysHelp();
    await act(() =>
      patch({
        status: {
          ...baseStatus,
          docks: [{ ...AKP05E_DOCK, modelId: 'ajazz-akp05', modelName: 'AJAZZ AKP05' }],
          selectedDock: 0,
        },
      }),
    );
    await checkSideKeysHelp();
    await act(() => patch({ status: { ...baseStatus, docks: [AKP05E_DOCK], selectedDock: 0 } }));
    await checkDeviceTestMode();
    await checkTextSize(stub);
    await checkPressAction(stub);

    await checkSideKeyCards(section('Extra buttons'));
    check(
      rows('Touch strip').length === 0 &&
        !section('Touch strip').textContent.includes('DeckBridge widgets are off') &&
        section('Touch strip').querySelector('.xkeys-option') === null,
      'Elgato strip mode hides zone rows and the repaint interval',
    );
    checkElgatoStripZones(section('Touch strip'));

    const modeSelect = root.querySelector<HTMLSelectElement>(
      'select[aria-label="Touch strip mode"]',
    )!;
    modeSelect.value = 'deckbridge-repaint';
    await act(() => {
      modeSelect.dispatchEvent(new Event('change'));
    });
    await settle();
    const modePost = stub.calls.find((c) => c.url === '/api/touch-strip-mode');
    check(
      (modePost?.body as { mode?: string } | undefined)?.mode === 'deckbridge-repaint',
      'Touch strip mode select posts the picked mode',
    );

    await act(() => patch({ touchStripMode: 'deckbridge-repaint' }));
    const repaintInput =
      section('Touch strip').querySelector<HTMLInputElement>('.xkeys-option input');
    check(repaintInput?.value === '5', 'Repaint mode shows the repaint interval, default 5 s');
    repaintInput!.value = '2';
    await act(() => {
      repaintInput!.dispatchEvent(new Event('change'));
    });
    await settle();
    const repaintPost = stub.calls.find((c) => c.url === '/api/touch-strip-repaint');
    check(
      (repaintPost?.body as { ms?: number } | undefined)?.ms === 2000,
      'Repaint interval posts milliseconds',
    );
    check(
      rows('Touch strip', '.xkey-knob-row').length === 0,
      'Connected knobs show no command grid',
    );
    await checkStripZoneTabs(stub, section('Touch strip'));
    await act(() => patch({ encoders: { connectToApp: false } }));
    check(
      rows('Touch strip', '.xkey-knob-row').length === 4 &&
        rows('Touch strip', '.xkey-knob-row').every(
          (row) => row.querySelectorAll('input').length === 3,
        ),
      'Disconnected knobs show one press/right/left row per knob',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus, extraKeys: {}, touchStripMode: 'elgato' }));
  }
}

const STANDBY_VIEW: StandbyView = {
  dock: 0,
  settings: {
    idleDim: false,
    idleMinutes: 5,
    idleLevel: 10,
    offWhenIdle: false,
    offMinutes: 30,
    offMode: 'auto',
    wakePress: 'swallow',
    appGoneAction: 'none',
    clockLevel: 20,
    night: false,
    nightStart: '23:00',
    nightEnd: '07:00',
    nightLevel: 10,
    nightOffWhenIdle: true,
    pixelShift: false,
  },
  serverTime: '12:34',
  canSleep: false,
  canShowClock: true,
  hasCommands: false,
};

export const field = (label: string): HTMLInputElement | null =>
  Array.from(root.querySelectorAll('.tuning-field'))
    .find((f) => f.querySelector('span')?.textContent === label)
    ?.querySelector('input') ?? null;

// Standby panel: defaults, toggle POST, disabled fields, status text, time field POST,
// and a rejected save keeping the previous values.
export async function runStandbyPanel(): Promise<void> {
  const dimmed: DockUi = {
    ...DOCKS[0]!,
    brightness: 80,
    displayState: 'dimmed',
    effectiveBrightness: 10,
  };
  let reject = false;
  let server = STANDBY_VIEW;
  const stub = stubFetch((_url, init) => {
    if (init?.method !== 'POST') return { payload: server };
    const sent = JSON.parse(init.body as string) as { settings: Partial<StandbyView['settings']> };
    if (reject) return { status: 400, payload: { error: 'Night start and end must differ.' } };
    // The real server merges the posted keys into the stored ones.
    server = { ...server, settings: { ...server.settings, ...sent.settings } };
    return { payload: server };
  });
  const posts = (): number => stub.calls.filter((c) => c.method === 'POST').length;
  const lastPosted = (): Partial<StandbyView['settings']> | undefined =>
    (
      stub.calls.findLast((c) => c.method === 'POST')?.body as
        | { settings: StandbyView['settings'] }
        | undefined
    )?.settings;
  try {
    await act(() => patch({ status: { ...baseStatus, docks: [dimmed], selectedDock: 0 } }));
    await act(() => render(<StandbyPanel />, root));
    await settle();
    check(
      elementText('.collapse-status').includes('Dimmed to 10%'),
      'Standby header summarizes the dimmed state',
    );
    check(
      root.textContent.includes('Now: Dimmed to 10% (requested 80%)'),
      'Standby status line shows effective and requested levels',
    );
    check(
      root.querySelector<HTMLInputElement>('#toggle-standby-idle-dim')?.checked === false,
      'Standby renders the defaults from GET',
    );
    check(
      field('After (minutes)')?.disabled === true && field('From')?.disabled === true,
      'Standby fields are disabled while their toggle is off',
    );
    check(root.textContent.includes('DeckBridge time now: 12:34'), 'Standby shows the host time');

    await click('#toggle-standby-idle-dim');
    await settle();
    check(
      JSON.stringify(lastPosted()) === '{"idleDim":true}',
      'Dim toggle posts only the changed key',
    );
    check(field('After (minutes)')?.disabled === false, 'Dim fields enable after the toggle');

    // Two edits before the first save returns must both survive (no stale-view revert).
    await act(async () => {
      root.querySelector<HTMLButtonElement>('#toggle-standby-night')?.click();
      root.querySelector<HTMLButtonElement>('#toggle-standby-pixel-shift')?.click();
      await Promise.resolve();
    });
    await settle();
    check(
      root.querySelector<HTMLInputElement>('#toggle-standby-night')?.checked === true &&
        root.querySelector<HTMLInputElement>('#toggle-standby-pixel-shift')?.checked === true,
      'Two quick standby edits both stick',
    );
    check(
      server.settings.night && server.settings.pixelShift,
      'Both quick edits reached the server',
    );
    await click('#toggle-standby-pixel-shift');
    await settle();

    // Levels start at 1: 0 would read as screen off but is not a dim level.
    const level = field('Dimmed brightness (%)')!;
    check(level.min === '1', 'Standby level fields start at 1');
    const before = posts();
    await act(() => {
      level.value = '0';
      level.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
    check(posts() === before, 'A level of 0 is ignored, not posted');

    const from = field('From')!;
    await act(() => {
      from.value = '22:30';
      from.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    check(lastPosted()?.nightStart === '22:30', 'Night time change posts nightStart');

    reject = true;
    await click('#toggle-standby-pixel-shift');
    await settle();
    check(
      elementText('.settings-error').includes('must differ'),
      'A rejected save shows the server error',
    );
    check(
      root.querySelector<HTMLInputElement>('#toggle-standby-pixel-shift')?.checked === false &&
        field('From')?.value === '22:30',
      'A rejected save keeps the previous values',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

/** Capture setInterval/clearInterval so a test fires ticks by hand and sees what is still armed. */
function fakeIntervals(): {
  count: (ms: number) => number;
  tick: (ms: number) => void;
  restore: () => void;
} {
  const realSet = globalThis.setInterval;
  const realClear = globalThis.clearInterval;
  const live = new Map<number, { fn: () => void; ms: number }>();
  let next = 1_000_000;
  globalThis.setInterval = ((fn: () => void, ms: number) => {
    live.set(next, { fn, ms });
    return next++;
  }) as unknown as typeof setInterval;
  globalThis.clearInterval = ((id: number) => {
    if (!live.delete(id)) realClear(id);
  }) as typeof clearInterval;
  return {
    count: (ms) => [...live.values()].filter((t) => t.ms === ms).length,
    tick: (ms) => {
      for (const t of live.values()) if (t.ms === ms) t.fn();
    },
    restore: () => {
      globalThis.setInterval = realSet;
      globalThis.clearInterval = realClear;
    },
  };
}

const WIDE_KEY_VIEW: WideKeyView = {
  dock: 0,
  config: {
    content: 'clock',
    clockMode: 203,
    hourFormat: '24H',
    press: 'none',
    elgatoSource: 'both',
    elgatoImages: 'ignore',
    overrideMs: 5000,
  },
  contents: ['clock', 'dial', 'stats', 'widget', 'elgato'],
  clockModes: [200, 201, 202, 203],
  presses: ['elgato-13', 'elgato-14', 'deckbridge', 'none'],
};

const selectIn = (id: string): HTMLSelectElement | null =>
  root.querySelector<HTMLSelectElement>(`#${id}`);

async function choose(id: string, value: string): Promise<void> {
  const el = selectIn(id)!;
  await act(() => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

const WIDE_SECTION = '[aria-label="Info window"]';
const wideTile = (): string =>
  Array.from(root.querySelectorAll(`[aria-label="Info window preview"] .wide-live > *`))
    .map((el) => el.textContent)
    .join('|');
const WIDE_CARD = '[aria-label="Widget side key"]';
const WIDE_TILE = '[aria-label="Info window preview"]';
const wideField = (what: string): Element | null =>
  root.querySelector(`[aria-label="Widget side key ${what}"]`);

// Content Widget: the side-key editor for the window's wire, on the device-level layout.
async function checkWideKeyWidget(calls: StubCall[]): Promise<void> {
  check(root.querySelector(WIDE_CARD) === null, 'No widget editor outside the Widget content');
  await choose('wide-key-content', 'widget');
  check(root.querySelector(WIDE_CARD) !== null, 'Widget content opens the side-key editor');
  check(root.querySelector('.xkey-tile-wide') !== null, 'Its preview keeps the wide shape');
  check(
    root.querySelector(WIDE_TILE) === null && root.querySelectorAll('.xkey-tile').length === 1,
    'The widget image is the only tile (no second live tile)',
  );
  check(
    root.querySelector(`${WIDE_CARD} #wide-key-content`) !== null,
    'The window settings sit on the same card as the widget fields',
  );
  check(wideField('press action') === null, 'No press controls while the press is not DeckBridge');

  await act(() => patch({ extraKeys: { '13': { widget: 'text', param: 'HELLO' } } }));
  check(
    (wideField('text') as HTMLInputElement | null)?.value === 'HELLO',
    'The editor shows the device-level widget of wire 13',
  );
  const widget = wideField('widget') as HTMLSelectElement;
  await act(() => {
    widget.value = 'clock';
    widget.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const posted = calls.findLast((c) => c.url === '/api/extra-key')?.body as
    | { wireId?: number }
    | undefined;
  check(posted?.wireId === 13, 'A widget change posts for the window wire');

  await choose('wide-key-press', 'deckbridge');
  check(wideField('press action') !== null, 'DeckBridge press shows the press controls');

  await choose('wide-key-content', 'stats');
  check(root.querySelector(WIDE_CARD) === null, 'Leaving the Widget content hides the editor');
  await act(() => patch({ extraKeys: {} }));
}

// Info window card: only for a model that lists small-window modes; selects round-trip.
export async function runWideKeyPanel(): Promise<void> {
  const d200: DockUi = {
    ...DOCKS[0]!,
    modelId: 'ulanzi-d200',
    modelName: 'Ulanzi D200',
    smallWindowModes: [0, 1, 2, 200, 201, 202, 203],
    wideKeyWire: 13,
  };
  let reject = false;
  let server = WIDE_KEY_VIEW;
  let serverStats = { cpu: 12, mem: 34, gpu: 0 };
  const timers = fakeIntervals();
  const stub = stubFetch((url, init) => {
    if (url === '/api/plugins') {
      return { payload: { dir: '/plugins', files: ['gpu.js', 'sys.js'], status: {} } };
    }
    if (url === '/api/extra-key') return { payload: { ok: true } };
    // Like the server: figures only while the window shows Stats.
    if (init?.method !== 'POST') {
      return {
        payload: server.config.content === 'stats' ? { ...server, stats: serverStats } : server,
      };
    }
    const sent = JSON.parse(init.body as string) as { config: Partial<WideKeyView['config']> };
    if (reject) return { status: 400, payload: { error: 'content is not available' } };
    server = { ...server, config: { ...server.config, ...sent.config } };
    return { payload: server };
  });
  const lastPosted = (): unknown => stub.calls.findLast((c) => c.method === 'POST')?.body;
  try {
    await act(() => patch({ status: { ...baseStatus, docks: [DOCKS[0]!], selectedDock: 0 } }));
    await act(() => render(<WideKeyPanel />, root));
    check(root.querySelector(WIDE_SECTION) === null, 'No info window card without modes');

    await act(() => patch({ status: { ...baseStatus, docks: [d200], selectedDock: 0 } }));
    await settle();
    check(root.querySelector(WIDE_SECTION) !== null, 'The D200 shows the info window card');
    check(
      elementText('.xkeys-head').includes('Info window'),
      'The card is a side-keys style section',
    );
    check(
      root.querySelector('.xkey-card > .xkey-tile-wide') !== null,
      'The card carries a wide preview tile beside its fields',
    );
    check(selectIn('wide-key-content')?.value === 'clock', 'Content starts from the GET');
    check(
      Array.from(selectIn('wide-key-content')!.options)
        .map((o) => o.value)
        .join() === 'clock,dial,stats,widget,elgato',
      'Content lists only what the model can show',
    );
    check(selectIn('wide-key-hour-format')?.value === '24H', 'Clock shows the hour format');
    check(/^\d{2}:\d{2}:\d{2}$/.test(wideTile()), 'The clock tile shows 24-hour time');
    check(timers.count(1000) === 1, 'The clock tile ticks every second');

    await choose('wide-key-hour-format', '12H');
    check(
      /^\d{1,2}:\d{2}:\d{2} (?:AM|PM)$/.test(wideTile()),
      'The clock tile follows the 12-hour choice',
    );
    check(
      JSON.stringify(lastPosted()) === '{"config":{"hourFormat":"12H"}}',
      'The hour format posts only the changed key',
    );
    check(!selectIn('wide-key-clock-mode'), 'The clock variants look alike on the D200, no picker');

    await choose('wide-key-content', 'stats');
    check(
      JSON.stringify(lastPosted()) === '{"config":{"content":"stats"}}',
      'The content posts only the changed key',
    );
    check(
      selectIn('wide-key-hour-format') === null && selectIn('wide-key-clock-mode') === null,
      'Clock-only fields hide for other contents',
    );
    await settle();
    check(wideTile() === 'CPU 12%|MEM 34%', 'The stats tile shows the server figures, no zero GPU');
    check(
      timers.count(1000) === 0 && timers.count(2000) === 1,
      'Leaving the clock stops its tick; Stats polls every 2 s',
    );
    serverStats = { cpu: 99, mem: 1, gpu: 56 };
    await act(() => timers.tick(2000));
    await settle();
    check(wideTile() === 'CPU 99%|MEM 1%|GPU 56%', 'The stats tile follows the poll and adds GPU');
    check(selectIn('wide-key-stats-source')?.value === '', 'Stats starts on the built-in source');
    check(
      Array.from(selectIn('wide-key-stats-source')!.options)
        .map((o) => o.value)
        .join() === ',gpu.js,sys.js',
      'The source lists built-in plus the plugin files',
    );
    await choose('wide-key-stats-source', 'sys.js');
    check(
      JSON.stringify(lastPosted()) === '{"config":{"statsPlugin":"sys.js"}}',
      'A plugin file posts as statsPlugin',
    );
    check(selectIn('wide-key-stats-source')?.value === 'sys.js', 'The chosen plugin stays shown');
    await choose('wide-key-stats-source', '');
    check(
      JSON.stringify(lastPosted()) === '{"config":{"statsPlugin":""}}',
      'Built-in posts an empty statsPlugin, which clears it',
    );
    await choose('wide-key-content', 'clock');
    check(selectIn('wide-key-stats-source') === null, 'The source hides outside Stats');
    await choose('wide-key-content', 'stats');

    check(selectIn('wide-key-press')?.value === 'none', 'Press starts from the GET');
    check(
      Array.from(selectIn('wide-key-press')!.options)
        .map((o) => o.value)
        .join() === 'elgato-13,elgato-14,deckbridge,none',
      'Press lists only what the server offers',
    );
    await choose('wide-key-press', 'elgato-14');
    check(
      JSON.stringify(lastPosted()) === '{"config":{"press":"elgato-14"}}',
      'The press posts only the changed key',
    );
    check(server.config.press === 'elgato-14', 'The press reaches the server');
    check(
      selectIn('wide-key-content')?.value === 'stats',
      'A press change leaves the content alone',
    );

    await choose('wide-key-content', 'dial');
    check(wideTile() === 'Dial', 'The dial tile is a static label');
    check(timers.count(2000) === 0, 'Leaving Stats stops its poll');
    await choose('wide-key-content', 'stats');

    await checkWideKeyWidget(stub.calls);

    reject = true;
    await choose('wide-key-content', 'dial');
    check(
      elementText('.settings-error').includes('not available'),
      'A rejected save shows the server error',
    );
    check(selectIn('wide-key-content')?.value === 'stats', 'A rejected save keeps the old value');
    check(
      formatClock(new Date(2026, 0, 1, 0, 5, 9), '12H') === '12:05:09 AM' &&
        formatClock(new Date(2026, 0, 1, 13, 5, 9), '12H') === '1:05:09 PM' &&
        formatClock(new Date(2026, 0, 1, 13, 5, 9), '24H') === '13:05:09',
      'formatClock pads 24-hour time and maps 12-hour midnight/afternoon',
    );
  } finally {
    timers.restore();
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

// The Info window lives on the main page, in the deck card (not in Settings) and only once
// the deck is paired, like the side keys.
async function showDocks(docks: DockUi[]): Promise<void> {
  await act(() => patch({ status: { ...baseStatus, docks, selectedDock: 0 } }));
  await act(() => render(<DockList docks={docks} onHelp={noop} />, root));
  await settle();
}

export async function runWideKeyOnMainPage(): Promise<void> {
  const d200: DockUi = {
    ...DOCKS[0]!,
    modelId: 'ulanzi-d200',
    modelName: 'Ulanzi D200',
    smallWindowModes: [0, 1, 2, 200, 201, 202, 203],
    wideKeyWire: 13,
    elgatoConnected: true,
  };
  const stub = stubFetch((url) => ({
    payload:
      url === '/api/wide-key'
        ? WIDE_KEY_VIEW
        : { dir: '/plugins', files: [], status: {}, ok: true },
  }));
  try {
    await showDocks([d200]);
    check(root.querySelector(WIDE_SECTION) !== null, 'The deck card shows the Info window');
    check(
      root.querySelector('.dock-card .xkeys-head') !== null && wideTile() !== '',
      'It is a side-keys style section with its live tile',
    );
    await showDocks([{ ...d200, elgatoConnected: false }]);
    check(root.querySelector(WIDE_SECTION) === null, 'An unpaired deck has no Info window yet');
    await showDocks([DOCKS[0]!]);
    check(root.querySelector(WIDE_SECTION) === null, 'A deck without a window has none');
  } finally {
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

export async function runChipRadioGroup(): Promise<void> {
  let picked: number | undefined;
  await act(() =>
    render(
      <ChipRadioGroup
        name="chip-test"
        label="Chip test"
        value={0}
        options={[0, 90].map((value) => ({ value, label: String(value) }))}
        onChange={(value) => (picked = value)}
      />,
      root,
    ),
  );
  check(
    root.querySelector<HTMLInputElement>('input[name="chip-test"]:checked')?.value === '0',
    'ChipRadioGroup checks the current value',
  );
  await act(() => root.querySelector<HTMLInputElement>('input[value="90"]')!.click());
  check(picked === 90, 'ChipRadioGroup reports the typed option value');
  await act(() => render(null, root));
}
