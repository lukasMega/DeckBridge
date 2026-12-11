import { render } from 'preact';
import { act } from 'preact/test-utils';
import { getSnapshot, patch } from '../src/web/client/lib/store.js';
import { DOCK_IDENTITY } from './helpers/dock-fixture.js';
import { DockList } from '../src/web/client/simple/dock-cards.js';
import { SimpleApp } from '../src/web/client/simple/SimpleApp.js';
import { DEVICE_MODELS, advertisedTouchStrip } from '../src/devices/registry.js';
import { emulationProfiles } from '../src/devices/model-overrides.js';
import type { DeviceModel } from '../src/devices/driver.js';
import { BROWSER_DECK_MK2_MODEL } from '../src/devices/virtual/browser-deck-profiles.js';
import { showDeviceAction } from '../src/web/client/device-test-mode.js';
import { updateBadgeVersion } from '../src/web/client/ui-helpers.js';
import { applyImage, clearImageStore } from '../src/web/client/key-preview.js';
import type { DockUi, UpdateInfo } from '../src/web/client/ui-types.js';
import {
  root,
  noop,
  check,
  click,
  solidJpeg,
  stubFetch,
  settle,
  baseStatus,
} from './client-helpers.js';

// Multi-dock tabs: selection mounts only the active deck’s live controls.
export const DOCKS: DockUi[] = [
  {
    index: 0,
    ...DOCK_IDENTITY,
    modelId: 'mirabox-293s',
    modelName: 'Mirabox 293S',
    keyCount: 15,
    columns: 5,
    rows: 3,
    primaryPort: 5343,
    primaryConnected: true,
    elgatoConnected: true,
    brightness: 100,
  },
  {
    index: 1,
    ...DOCK_IDENTITY,
    modelId: 'fifine-d6',
    modelName: 'Fifine D6',
    keyCount: 6,
    columns: 3,
    rows: 2,
    primaryPort: 5345,
    primaryConnected: true,
    elgatoConnected: true,
    brightness: 100,
  },
];

function dockCard(index: number): HTMLElement {
  const card = root.querySelector<HTMLElement>(`[aria-labelledby="dock-tab-${index}"] .dock-card`);
  if (!card) throw new Error(`Missing dock card ${index}`);
  return card;
}

/** Live grids are built by KeyPreview (`<button class="key-cell">`); the static
 *  branch renders plain `<div class="key-cell">`. */
function cellCounts(card: HTMLElement): { live: number; inert: number } {
  return {
    live: card.querySelectorAll('button.key-cell').length,
    inert: card.querySelectorAll('div.key-cell').length,
  };
}

export function baseUpdateInfo(): UpdateInfo {
  return { enabled: true, current: '0.14.1', updateAvailable: false, canInstall: false };
}

export function runUpdateBadge(): void {
  check(updateBadgeVersion(undefined) === null, 'Update badge: no state yet renders nothing');
  check(
    updateBadgeVersion({ ...baseUpdateInfo(), updateAvailable: false, latest: '0.15.0' }) === null,
    'Update badge: hidden when no update is available',
  );
  check(
    updateBadgeVersion({ ...baseUpdateInfo(), updateAvailable: true, latest: '0.15.0' }) ===
      '0.15.0',
    'Update badge: shown when an update is available',
  );
  check(
    updateBadgeVersion({
      ...baseUpdateInfo(),
      updateAvailable: true,
      latest: '0.15.0',
      dismissedVersion: '0.15.0',
    }) === null,
    'Update badge: hidden once the current latest version was dismissed',
  );
  check(
    updateBadgeVersion({
      ...baseUpdateInfo(),
      updateAvailable: true,
      latest: '0.16.0',
      dismissedVersion: '0.15.0',
    }) === '0.16.0',
    'Update badge: reappears for a newer version than the one dismissed',
  );
}

export async function runMultiDockCards(): Promise<void> {
  const stub = stubFetch(() => ({ payload: { ok: true } }));
  try {
    await act(() => patch({ status: { ...baseStatus, docks: DOCKS, selectedDock: 0 } }));
    await act(() => render(<DockList docks={DOCKS} onHelp={noop} />, root));
    await settle();
    const tabs = root.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    check(tabs.length === 2, 'Both deck tabs render');
    check(root.querySelectorAll('.dock-card').length === 1, 'Only the selected deck panel renders');
    check(
      cellCounts(dockCard(0)).live === 15 && cellCounts(dockCard(0)).inert === 0,
      'The selected deck panel renders a live grid',
    );
    check(
      tabs[0]!.querySelectorAll('.key-cell').length === 15 &&
        tabs[1]!.querySelectorAll('.key-cell').length === 6,
      'Tab previews reflect each deck’s key layout',
    );
    check(
      root.querySelector('.dock-tabs button button') === null,
      'Tab previews contain no nested interactive keys',
    );
    check(
      tabs[0]!.tabIndex === 0 && tabs[1]!.tabIndex === -1,
      'Only the selected tab is in the tab order',
    );
    await act(() => tabs[1]!.click());
    await settle();
    const post = stub.calls.find((c) => c.url === '/api/select-dock');
    check(
      (post?.body as { index?: number } | undefined)?.index === 1,
      'Clicking an unselected tab posts its dock index',
    );

    await act(() => patch({ status: { ...baseStatus, docks: DOCKS, selectedDock: 1 } }));
    await settle();
    check(cellCounts(dockCard(1)).live === 6, 'Switching decks builds the new live grid');
    check(
      dockCard(1).querySelector('.preview')?.classList.contains('compact') === true,
      'The selected 6-key preview keeps its compact layout',
    );
    check(
      root.querySelector('[aria-labelledby="dock-tab-0"]') === null,
      'The previous deck panel is unmounted',
    );
    check(tabs[0]!.tabIndex === -1 && tabs[1]!.tabIndex === 0, 'Switching updates the tab order');

    await act(() => {
      tabs[1]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    check(document.activeElement?.id === tabs[0]!.id, 'ArrowRight wraps focus to the first tab');
    check(
      (
        stub.calls.filter((c) => c.url === '/api/select-dock').at(-1)?.body as
          | { index: number }
          | undefined
      )?.index === 0,
      'ArrowRight selects the focused deck',
    );
    await act(() => {
      tabs[1]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }),
      );
    });
    check(document.activeElement?.id === tabs[0]!.id, 'Home focuses the first tab');
    await act(() => {
      tabs[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }),
      );
    });
    check(document.activeElement?.id === tabs[1]!.id, 'End focuses the last tab');
    await act(() => {
      tabs[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
      );
    });
    check(document.activeElement?.id === tabs[1]!.id, 'ArrowLeft wraps focus to the last tab');

    await act(() => render(<DockList docks={[DOCKS[0]!]} onHelp={noop} />, root));
    await settle();
    check(root.querySelector('[role="tablist"]') === null, 'Single decks need no tabs');
    check(
      root.querySelectorAll('button.key-cell').length === 15,
      'A missing selection falls back to the remaining deck',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
  }
}

// Side keys + touch strip (simple/extra-keys-panel.tsx): every row sits on the
// shared grid, and the strip's rows/knobs follow the selected mode.
export const AKP05E_DOCK: DockUi = {
  index: 0,
  ...DOCK_IDENTITY,
  modelId: 'ajazz-akp05e',
  modelName: 'AJAZZ AKP05E',
  coraProfile: 'stream-deck-plus',
  keyCount: 8,
  columns: 5,
  rows: 2,
  primaryPort: 5343,
  primaryConnected: true,
  elgatoConnected: true,
  brightness: 100,
  extraKeys: [15, 10],
  pressableExtraKeys: [15, 10],
  widgetDisplays: [20, 21, 22, 23].map((wireId, i) => ({
    wireId,
    label: `Zone ${i + 1}`,
    width: 176,
    height: 112,
    stripX: [0, 204, 406, 610][i],
    rotate: 180 as const,
    flipH: false,
    flipV: false,
  })),
  encoderCount: 4,
};

function checkTabBadges(docks: DockUi[], label: string): void {
  for (const dock of docks) {
    const badge = root.querySelector(`#dock-tab-${dock.index} .dock-chip--waiting`);
    check((badge !== null) === !dock.elgatoConnected, `${label}: only unpaired tabs have badges`);
    if (badge) check(badge.textContent.includes('Unpaired'), `${label}: badge says Unpaired`);
  }
}

async function checkDockPreview(
  panel: Element,
  selected: DockUi,
  docks: DockUi[],
  label: string,
  secondRow: string[],
): Promise<void> {
  const plus = selected.modelId === 'ajazz-akp05' || selected.modelId === 'ajazz-akp05e';
  const expectedKeys = plus ? 8 : selected.keyCount;
  const expectedColumns = plus ? 4 : selected.columns;
  const grid = panel.querySelector<HTMLElement>('.preview .key-grid')!;
  if (docks.length > 1) {
    check(root.querySelector('.stage-title') === null, `${label}: no multi-deck heading`);
    checkTabBadges(docks, label);
  }
  check(
    grid.children.length === expectedKeys &&
      grid.style.gridTemplateColumns === `repeat(${expectedColumns}, 1fr)`,
    `${label}: live preview uses Elgato key layout`,
  );
  const tabGrid = root.querySelector<HTMLElement>(`#dock-tab-${selected.index} .key-grid`);
  check(
    tabGrid === null ||
      (tabGrid.children.length === expectedKeys &&
        tabGrid.style.gridTemplateColumns === `repeat(${expectedColumns}, 1fr)`),
    `${label}: tab preview matches live key layout`,
  );
  if (plus) {
    await act(() =>
      secondRow.forEach((frame, i) => applyImage(4 + i, { data: frame, format: 'jpeg' })),
    );
    check(
      secondRow.every(
        (frame, i) =>
          grid.children[4 + i]?.querySelector('img')?.getAttribute('src') ===
          `data:image/jpeg;base64,${frame}`,
      ),
      `${label}: second row keeps black key before screenshot and recording keys`,
    );
  }
}

function dockForModel(model: DeviceModel, index: number): DockUi {
  const extraKeys = model.keyMap.extraKeys ?? [];
  return {
    ...DOCK_IDENTITY,
    index,
    modelId: model.id,
    modelName: model.name,
    keyCount: model.keyCount,
    columns: model.columns,
    rows: model.rows,
    primaryPort: 5343 + index * 2,
    primaryConnected: true,
    elgatoConnected: true,
    brightness: 75,
    extraKeys,
    pressableExtraKeys: extraKeys.filter((_, i) => model.keyMap.extraKeyInputs?.[i] !== undefined),
    widgetDisplays: model.widgetDisplays?.map((display) => ({
      wireId: display.wireId,
      label: display.label,
      width: display.image.width,
      height: display.image.height,
      stripX: display.stripX,
      rotate: display.image.rotate,
      flipH: display.image.flipH,
      flipV: display.image.flipV,
    })),
    encoderCount: Math.max(
      model.encoderCount ?? 0,
      ...emulationProfiles(model).map((profile) => profile.encoderCount ?? 0),
    ),
    coraProfile: model.cora.advertiseAs,
    ...advertisedTouchStrip(model),
  };
}

function checkDockControls(panel: Element, dock: DockUi, label: string): void {
  const extraKeyCount = dock.extraKeys!.length;
  const stripCount = dock.widgetDisplays?.length ? 1 : 0;
  check(
    panel.querySelector('input[aria-label="Screen brightness"]') !== null,
    `${label}: selected paired deck has brightness controls`,
  );
  check(
    panel.querySelectorAll('.xkey-card').length === extraKeyCount,
    `${label}: selected deck owns every available side-key control`,
  );
  check(
    panel.querySelectorAll('select[aria-label="Touch strip mode"]').length === stripCount,
    `${label}: touch-strip controls match device capabilities`,
  );
  check(
    // Knob overrides live in the touch-strip section (strip modes switch them on),
    // so a deck with knobs but no strip (Mirabox N3) has none.
    panel.querySelectorAll('.xkeys-knobs').length === (dock.encoderCount ? stripCount : 0),
    `${label}: knob controls match device capabilities`,
  );
  check(
    panel.querySelectorAll('select[aria-label$="side key press action"]').length ===
      dock.pressableExtraKeys!.length,
    `${label}: press actions appear only for side keys with switches`,
  );
  check(
    root.querySelectorAll('.xkey-card').length === extraKeyCount &&
      root.querySelectorAll('select[aria-label="Touch strip mode"]').length === stripCount,
    `${label}: controls are not duplicated outside the selected panel`,
  );
}

export async function runMultiDockConfiguration(): Promise<void> {
  const before = getSnapshot();
  const stub = stubFetch((url) => ({
    payload:
      url === '/api/survey'
        ? {
            sv: 1,
            questions: [],
            context: { v: '0.20.0', os: 'unknown', ov: 'unknown', dv: 'none' },
            prefill: {},
            nudge: false,
            state: {},
          }
        : { dir: '', files: [], status: {} },
  }));
  const peer = { ...DOCKS[1]!, index: 0 };
  const models = [...DEVICE_MODELS, BROWSER_DECK_MK2_MODEL];
  const secondRow = ['#000000', '#4499ff', '#dd77cc', '#000000'].map((color) =>
    solidJpeg(72, 72, color),
  );
  try {
    for (const [index, model] of models.entries()) {
      const dock = dockForModel(model, index + 1);
      const primary = { ...dock, index: 0 };
      const views = [
        { name: 'single primary', selected: primary, docks: [primary] },
        { name: 'single secondary', selected: dock, docks: [dock] },
        { name: 'fully paired', selected: dock, docks: [peer, dock] },
        {
          name: 'mixed pairing',
          selected: dock,
          docks: [{ ...peer, elgatoConnected: false }, dock],
        },
      ];
      for (const view of views) {
        await act(() => {
          patch({
            status: {
              ...baseStatus,
              ...view.selected,
              docks: view.docks,
              selectedDock: view.selected.index,
            },
            extraKeys: {},
            pages: [],
            layoutScope: null,
            touchStripMode: 'elgato',
            encoders: { connectToApp: true },
          });
          render(<SimpleApp />, root);
        });
        await settle();
        const panel = root.querySelector('#dock-panel') ?? root.querySelector('#stage')!;
        const label = `${model.id} (${view.name})`;
        await checkDockPreview(panel, view.selected, view.docks, label, secondRow);
        checkDockControls(panel, dock, label);
      }
    }
    await act(() =>
      patch({
        status: {
          ...baseStatus,
          docks: [peer, { ...AKP05E_DOCK, index: 1, elgatoConnected: false }],
          selectedDock: 1,
        },
      }),
    );
    await settle();
    check(
      root.querySelector('.xkey-card, select[aria-label="Touch strip mode"], .xkeys-knobs') ===
        null,
      'Unpaired selected decks show pairing instead of configuration controls',
    );
    check(
      root.querySelector('.dock-pairing-note') !== null,
      'Unpaired selected decks retain connection guidance',
    );
    checkTabBadges(getSnapshot().status.docks, 'Unpaired selected deck');
    await act(() =>
      patch({
        status: {
          ...getSnapshot().status,
          docks: [peer, { ...AKP05E_DOCK, index: 1, elgatoConnected: true }],
        },
      }),
    );
    await settle();
    checkTabBadges(getSnapshot().status.docks, 'Newly paired selected deck');
    check(
      root.querySelector('.stage-title') === null,
      'Pairing preserves hidden multi-deck heading',
    );
  } finally {
    clearImageStore();
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch(before));
  }
}

export async function checkSideKeysHelp(): Promise<void> {
  await click('button[aria-label="Side keys help"]');
  await settle();
  const help = root.querySelector<HTMLDialogElement>('dialog.side-keys-help');
  check(help?.open === true, 'Side keys help opens modal dialog');
  check(
    help?.querySelectorAll('.side-keys-device-grid .side-keys-device-key').length === 8 &&
      help.querySelectorAll('.side-keys-device-column .side-keys-device-key').length === 2,
    'Help diagram uses selected dock grid and side keys',
  );
  check(
    [...help!.querySelectorAll('.side-keys-device-grid .side-keys-device-key')]
      .map((key) => key.textContent)
      .join(',') === '1,2,3,4,5,6,7,8',
    'Plus mode numbers Elgato keys consecutively across both rows',
  );
  check(
    [...help!.querySelectorAll('.side-keys-device-column .side-keys-device-key')]
      .map((key) => key.textContent)
      .join(',') === 'Top,Bottom',
    'Plus mode labels physical side keys',
  );
  check(
    help!.querySelector('.side-keys-device')?.getAttribute('aria-label') ===
      '5 by 2 device grid; 4 by 2 Elgato grid, with 2 side keys in right column',
    'Plus mode shows four Elgato columns and one side-key column',
  );
  await click('.side-keys-help .docs-modal-open');
  check(
    root.querySelector<HTMLDialogElement>('.docs-modal')?.matches(':modal') === true,
    'Docs opens above native side-keys dialog',
  );
  await click('.docs-modal-close');
  check(help?.open === true, 'Closing docs preserves native side-keys dialog');
  await click('button[aria-label="Close side keys help"]');
  check(root.querySelector('dialog.side-keys-help') === null, 'Side keys help closes');
}

export async function checkDeviceTestMode(): Promise<void> {
  const toast = document.createElement('div');
  toast.id = 'toast';
  document.body.appendChild(toast);
  const input = root.querySelector<HTMLInputElement>('.device-test-option input')!;
  check(!input.checked, 'Device test mode defaults off');
  showDeviceAction({ dockIndex: 0, message: 'Key 1 pressed' });
  check(toast.textContent === '', 'Disabled test mode stays quiet');
  await act(() => input.click());
  check(getSnapshot().deviceTestMode, 'Test checkbox enables local observer');
  showDeviceAction({ dockIndex: 1, message: 'Other dock action' });
  check(toast.textContent === '', 'Test mode ignores other docks');
  showDeviceAction({ dockIndex: 0, message: 'Knob 1 touch tap (100, 50)' });
  check(
    toast.textContent === 'Knob 1 touch tap (100, 50)' && toast.classList.contains('show'),
    'Selected device action shows notification',
  );
  showDeviceAction({ dockIndex: 0, message: 'Knob 1 turned right (1)' });
  check(toast.textContent === 'Knob 1 turned right (1)', 'Repeated actions update notification');
  await act(() => input.click());
  showDeviceAction({ dockIndex: 0, message: 'Key 2 pressed' });
  check(
    toast.textContent === 'Knob 1 turned right (1)',
    'Disabling observer stops new notifications',
  );
  toast.remove();
}
