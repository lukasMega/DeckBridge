import { render } from 'preact';
import { act } from 'preact/test-utils';
import { addKeyEvent, getSnapshot, patch } from '../src/web/client/lib/store.js';
import { DOCK_IDENTITY } from './helpers/dock-fixture.js';
import { DeviceTuningPanel } from '../src/web/client/simple/device-tuning.js';
import { DiagnosticsPanel } from '../src/web/client/simple/diagnostics-panel.js';
import { PushApiPanel } from '../src/web/client/simple/push-api-panel.js';
import { MultiDeckPanel } from '../src/web/client/simple/multi-deck-panel.js';
import { KeepIconsPanel } from '../src/web/client/simple/keep-icons-panel.js';
import { UpdatePanel } from '../src/web/client/simple/update-panel.js';
import { Collapsible } from '../src/web/client/components/Collapsible.js';
import { runDeckPage } from './client-deck.js';
import { runPairingFlow } from './client-pairing.js';
import { runPagesPanel } from './client-pages.js';
import { ElgatoAppPanel } from '../src/web/client/simple/elgato-app-panel.js';
import { KeymapLearn } from '../src/web/client/simple/keymap-learn.js';
import { applyImage, clearImageStore } from '../src/web/client/key-preview.js';
import type { DeviceOverridesView, ElgatoAutoRestartState } from '../src/web/client/ui-types.js';
import {
  root,
  noop,
  check,
  click,
  elementText,
  stubFetch,
  settle,
  baseStatus,
} from './client-helpers.js';
import { baseUpdateInfo } from './client-docks.js';
import { runStandbyPanel, runWideKeyPanel, runWideKeyOnMainPage } from './client-sidekeys.js';

const toggleBox = (selector: string): HTMLInputElement | null =>
  root.querySelector<HTMLInputElement>(selector);
const delayInput = (): HTMLInputElement | null =>
  root.querySelector('.tuning-field input[type="number"]');

// Device tuning + diagnostics panels (simple/device-tuning.tsx,
// simple/diagnostics-panel.tsx). Both are fetch-driven, so each case installs a
// stub `fetch` and asserts on what the panel rendered / what it posted.

// Mirrors a real GET /api/device-overrides payload: `effective` carries the full
// spec (protocol facts included), `tunable` is the projection the form seeds from.
const OVERRIDES_VIEW: DeviceOverridesView = {
  modelId: 'mirabox-293',
  modelName: 'Mirabox 293V3',
  defaults: { image: { rotate: 0, width: 112, height: 112, quality: 0.8 } },
  overrides: {},
  safeMode: false,
  effective: {
    image: {
      format: 'jpeg',
      colorMode: 'rgb',
      rotate: 180,
      width: 112,
      height: 112,
      quality: 0.8,
      resizeMode: 'resize',
    },
    keyMap: { inputOffset: 1 },
  },
  tunable: {
    image: { rotate: 180, width: 112, height: 112, quality: 0.8, resizeMode: 'resize' },
    keyMap: { inputOffset: 1 },
  },
  profiles: [],
  sourceSize: { width: 72, height: 72 },
};

const SECOND_OVERRIDES_VIEW: DeviceOverridesView = {
  ...OVERRIDES_VIEW,
  modelId: 'mirabox-293s',
  modelName: 'Mirabox 293S',
  defaults: { ...OVERRIDES_VIEW.defaults, wire: { batchImageTransfers: true } },
  tunable: { ...OVERRIDES_VIEW.tunable, wire: { batchImageTransfers: true } },
};

async function checkBatchImageTransferTuning(): Promise<void> {
  for (const [modelId, enabled] of [
    ['mirabox-293s', true],
    ['ajazz-akp153', false],
  ] as const) {
    const view: DeviceOverridesView = {
      ...SECOND_OVERRIDES_VIEW,
      modelId,
      tunable: { ...SECOND_OVERRIDES_VIEW.tunable, wire: { batchImageTransfers: enabled } },
      overrides: { wire: { chunkDelayMs: 2 } },
    };
    const stub = stubFetch((_url, init) => ({
      payload: init?.method === 'POST' ? { reconnecting: true } : view,
    }));
    try {
      await act(() => patch({ status: { ...baseStatus, modelId } }));
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      const checkbox = root.querySelector<HTMLInputElement>('#tuning-batch-image-transfers');
      check(
        checkbox !== null && checkbox.checked === enabled,
        `${modelId} batching toggle seeds correctly`,
      );
      await act(() => checkbox!.click());
      await click('#tuning-apply');
      await settle();
      const posted = stub.calls.find((call) => call.method === 'POST')?.body as {
        modelId: string;
        overrides: { wire: Record<string, unknown> };
      };
      check(
        posted.modelId === modelId && posted.overrides.wire.batchImageTransfers === !enabled,
        `${modelId} batching toggle posts edited value`,
      );
      check(
        posted.overrides.wire.chunkDelayMs === 2,
        'Batch toggle preserves other wire overrides',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
      await act(() => patch({ status: baseStatus }));
    }
  }
}

// Blank must drop the key: a posted 0 would mark the override Custom and reopen on every Apply.
async function checkMaxImagesPerSecTuning(): Promise<void> {
  const view: DeviceOverridesView = {
    ...SECOND_OVERRIDES_VIEW,
    modelId: 'mirabox-293',
    tunable: { ...SECOND_OVERRIDES_VIEW.tunable, wire: { maxImagesPerSec: 0 } },
    overrides: { wire: { chunkDelayMs: 2, maxImagesPerSec: 4 } },
  };
  const stub = stubFetch((_url, init) => ({
    payload: init?.method === 'POST' ? { reconnecting: true } : view,
  }));
  const apply = async (value: string): Promise<Record<string, unknown>> => {
    const input = [...root.querySelectorAll<HTMLLabelElement>('label.tuning-field')]
      .find((l) => l.textContent.startsWith('Max images/s'))
      ?.querySelector('input');
    await act(() => {
      input!.value = value;
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('#tuning-apply');
    await settle();
    const posts = stub.calls.filter((call) => call.method === 'POST');
    return (posts.at(-1)!.body as { overrides: { wire: Record<string, unknown> } }).overrides.wire;
  };
  try {
    await act(() => patch({ status: { ...baseStatus, modelId: 'mirabox-293' } }));
    await act(() => render(<DeviceTuningPanel />, root));
    await settle();
    const set = await apply('5');
    check(set.maxImagesPerSec === 5 && set.chunkDelayMs === 2, 'Max images/s posts the value');
    const cleared = await apply('');
    check(
      !('maxImagesPerSec' in cleared) && cleared.chunkDelayMs === 2,
      'Blank Max images/s drops the key, keeps other wire overrides',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

// "Copy for bug report" puts a JSON report on the clipboard: model, app version, the saved
// overrides and recent raw wire ids. The pure shape is covered by bug-report-export.test.ts.
async function checkBugReportCopy(): Promise<void> {
  const view: DeviceOverridesView = { ...OVERRIDES_VIEW, overrides: { image: { quality: 0.6 } } };
  const stub = stubFetch(() => ({ payload: view }));
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  let copied = '';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (text: string) => ((copied = text), Promise.resolve()) },
  });
  try {
    await act(() => patch({ status: { ...baseStatus, modelId: view.modelId } }));
    await act(() => render(<DeviceTuningPanel />, root));
    await settle();
    await act(() => {
      addKeyEvent({ ts: 1, mk2Index: 3, state: 'down', wireId: 4 });
    });
    await click('#tuning-copy-report');
    await settle();
    const report = JSON.parse(copied) as Record<string, unknown>;
    check(report.modelId === 'mirabox-293', 'Bug report names the model');
    check(report.appVersion === 'test', 'Bug report carries the app version');
    check(
      JSON.stringify(report.overrides) === JSON.stringify(view.overrides),
      'Bug report carries the saved overrides verbatim',
    );
    check(
      JSON.stringify(report.rawInputSamples) ===
        JSON.stringify([{ state: 'down', wireId: 4, mk2Index: 3 }]),
      'Bug report carries recent raw wire ids',
    );
    check(elementText('#tuning-copy-report') === 'Copied', 'Bug report button confirms the copy');
  } finally {
    stub.restore();
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus, keyEvents: [] }));
  }
}

// Picking an emulation profile must not post the old grid's image draft: an explicit
// image override wins over the profile's transform (it undid the Plus 180° rotation).
async function checkEmulationProfileSwitch(): Promise<void> {
  const view: DeviceOverridesView = {
    ...OVERRIDES_VIEW,
    modelId: 'ajazz-akp05e',
    modelName: 'AJAZZ AKP05E',
    overrides: { image: { quality: 0.7 } },
    tunable: { image: { rotate: 0, width: 112, height: 112 }, cora: { productId: 0x80 } },
    profiles: [{ id: 'stream-deck-plus', name: 'Stream Deck +', productId: 0x84 }],
  };
  const stub = stubFetch((_url, init) => ({
    payload: init?.method === 'POST' ? { reconnecting: true } : view,
  }));
  try {
    await act(() => patch({ status: { ...baseStatus, modelId: 'ajazz-akp05e' } }));
    await act(() => render(<DeviceTuningPanel />, root));
    await settle();
    const select = root.querySelector<HTMLSelectElement>('#tuning-emulation-profile');
    check(select !== null && select.value === '', 'Emulation profile seeds as native');
    await act(() => {
      select!.value = 'stream-deck-plus';
      select!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await click('#tuning-apply');
    await settle();
    const posted = stub.calls.find((call) => call.method === 'POST')?.body as {
      overrides: Record<string, unknown>;
    };
    check(
      JSON.stringify(posted.overrides.cora) ===
        JSON.stringify({ advertiseAs: 'stream-deck-plus', productId: 0x84 }),
      'Profile switch posts the cora target',
    );
    check(
      !('image' in posted.overrides) && !('keyMap' in posted.overrides),
      'Profile switch drops the previous grid image/keyMap overrides',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

async function setCropRect(values: readonly string[]): Promise<void> {
  const inputs = root.querySelectorAll<HTMLInputElement>('.tuning-crop-rect input');
  for (const [i, value] of values.entries()) {
    await act(() => {
      inputs[i]!.value = value;
      inputs[i]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

export const chip = (name: string, value: string): HTMLInputElement | null =>
  root.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);

async function checkImageFitApplicability(): Promise<void> {
  const view: DeviceOverridesView = {
    ...OVERRIDES_VIEW,
    modelId: 'ajazz-akp05e',
    modelName: 'AJAZZ AKP05E',
    sourceSize: { width: 120, height: 120 },
  };
  const stub = stubFetch(() => ({ payload: view }));
  try {
    await act(() => patch({ status: { ...baseStatus, modelId: 'ajazz-akp05e' } }));
    await act(() => render(<DeviceTuningPanel />, root));
    await settle();
    check(chip('image-fit', 'pad')?.disabled === true, '120→112: pad disabled (no effect)');
    check(chip('image-fit', 'crop')?.disabled === false, '120→112: crop enabled');
    check(chip('pad-fill', 'edge')?.disabled === true, 'resize mode: pad fill disabled');
    await click('#image-fit-help-btn');
    check(
      root.querySelector('#image-fit-source')?.textContent === '120×120 px' &&
        root.querySelector('#image-fit-target')?.textContent === '112×112 px',
      'Image fit help shows source and key sizes',
    );
    await act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    check(root.querySelector('#image-fit-help') === null, 'Escape closes image fit help');
    await setCropRect(['4', '4', '112', '112']);
    check(chip('image-fit', 'crop')?.disabled === true, 'Crop region 112×112: crop has no effect');
    await click('#tuning-apply');
    await settle();
    const posted = stub.calls.find((c) => c.method === 'POST')?.body as
      | { overrides?: { image?: { cropRect?: unknown } } }
      | undefined;
    check(
      JSON.stringify(posted?.overrides?.image?.cropRect) ===
        JSON.stringify({ x: 4, y: 4, width: 112, height: 112 }),
      'Apply posts the crop region',
    );
    await setCropRect(['', '', '', '']);
    check(chip('image-fit', 'crop')?.disabled === false, 'Blank crop region: whole image again');
  } finally {
    stub.restore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

/** A 120×120 JPEG (base64), as the Elgato app would send for a Stream Deck + key. */
function keyFrameBase64(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 120;
  canvas.height = 120;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c33';
  ctx.fillRect(0, 0, 120, 120);
  return canvas.toDataURL('image/jpeg').split(',')[1]!;
}

async function openCropEditor(): Promise<void> {
  await click('#crop-open');
  // The frame loads through an <img>; give it a macrotask.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
}

async function checkCropEditor(): Promise<void> {
  const view: DeviceOverridesView = {
    ...OVERRIDES_VIEW,
    overrides: { image: { quality: 0.7 } },
    sourceSize: { width: 120, height: 120 },
    tunable: {
      ...OVERRIDES_VIEW.tunable,
      image: { ...OVERRIDES_VIEW.tunable.image, crop: 6, resizeMode: 'crop' },
    },
  };
  const stub = stubFetch((_url, init) => ({ payload: init?.method === 'POST' ? {} : view }));
  const posts = (): Array<{ overrides?: { image?: Record<string, unknown> } }> =>
    stub.calls.filter((c) => c.method === 'POST').map((c) => c.body as never);
  try {
    await act(() => patch({ status: { ...baseStatus, keyCount: 15 } }));
    applyImage(2, { data: keyFrameBase64(), format: 'jpeg' });
    await act(() => render(<DeviceTuningPanel />, root));
    await settle();
    await openCropEditor();
    check(root.querySelector('#image-crop-editor') !== null, 'Crop… opens the crop editor');
    check(
      root.querySelectorAll('.crop-key').length === 1,
      'Crop editor lists only keys that have a frame',
    );
    const rect = root.querySelector<HTMLElement>('#crop-rect')!;
    await act(() => {
      rect.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    check(rect.style.left === `${5 * 4}px`, 'Arrow key moves the crop region by 1 source px');
    await click('#crop-save');
    await settle();
    const saved = posts()[0]?.overrides?.image;
    check(
      JSON.stringify(saved?.cropRect) === JSON.stringify({ x: 5, y: 4, width: 112, height: 112 }),
      'Save posts the crop region (key size 1:1 by default, moved 1 px)',
    );
    check(saved?.crop === 0, 'A crop region replaces the symmetric crop');
    check(root.querySelector('#image-crop-editor') === null, 'Save closes the editor');

    await openCropEditor();
    await click('#crop-try');
    await settle();
    await click('#crop-cancel');
    await settle();
    const [, tried, restored] = posts();
    check(tried?.overrides?.image?.cropRect !== undefined, 'Try on device posts the draft');
    check(
      JSON.stringify(restored?.overrides) === JSON.stringify(view.overrides),
      'Cancel after Try restores the original override',
    );
  } finally {
    stub.restore();
    clearImageStore();
    await act(() => render(null, root));
    await act(() => patch({ status: baseStatus }));
  }
}

export async function runSettingsPanels(): Promise<void> {
  // Device tuning: renders the effective spec, not a blank form.
  {
    const stub = stubFetch(() => ({ payload: OVERRIDES_VIEW }));
    try {
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      check(root.textContent.includes('Mirabox 293V3'), 'Device tuning names the model');
      check(
        root.querySelector('#tuning-batch-image-transfers') === null,
        'Batching control is absent on unsupported models',
      );
      const tuningBody = root.querySelector('#device-tuning-body')!;
      check(!tuningBody.classList.contains('open'), 'Device tuning is collapsed by default');
      await click('#device-tuning > .collapse-header');
      check(tuningBody.classList.contains('open'), 'Device tuning opens from its header');
      const rotation = root.querySelector<HTMLInputElement>('input[name="rotation"]:checked');
      check(rotation?.value === '180', 'Rotation seeds from the effective spec, not the default');
      check(
        root.querySelector('#tuning-apply') !== null &&
          root.querySelector('#tuning-reset') !== null,
        'Apply and Reset are both reachable',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }

  await checkBatchImageTransferTuning();
  await checkMaxImagesPerSecTuning();
  await checkBugReportCopy();
  await checkEmulationProfileSwitch();
  await checkImageFitApplicability();
  await checkCropEditor();

  // A validation failure surfaces the server's error list.
  {
    const stub = stubFetch((url, init) =>
      init?.method === 'POST'
        ? { status: 400, payload: { error: 'image.rotate: must be one of 0, 90, 180, 270' } }
        : { payload: OVERRIDES_VIEW },
    );
    try {
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      await click('#tuning-apply');
      await settle();
      check(
        root.textContent.includes('image.rotate'),
        'Validation errors from the server are shown verbatim',
      );
      const posted = stub.calls.find((c) => c.method === 'POST');
      const body = posted?.body as { overrides?: { image?: Record<string, unknown> } } | undefined;
      const postedImage = body?.overrides?.image;
      // Regression: the form used to seed from `effective`, so Apply posted the
      // protocol facts back and every save failed with "image.format: unknown field".
      check(
        postedImage !== undefined && !('format' in postedImage) && !('colorMode' in postedImage),
        'Apply posts only tunable fields, never the protocol facts',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }

  // Reset posts the model id — reachable even when the device looks dead.
  {
    const stub = stubFetch((url) =>
      url.includes('/reset') ? { payload: { ok: true } } : { payload: OVERRIDES_VIEW },
    );
    try {
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      await click('#tuning-reset');
      await settle();
      const reset = stub.calls.find((c) => c.url.includes('/api/device-overrides/reset'));
      check(reset !== undefined, 'Reset posts to /api/device-overrides/reset');
      check(
        (reset?.body as { modelId?: string } | undefined)?.modelId === 'mirabox-293',
        'Reset names the model being reset',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }

  // Changing selected dock reloads tuning for that model. Before this regression
  // fix, the settings panel kept its mount-time primary model forever.
  {
    const docks = [
      {
        index: 0,
        ...DOCK_IDENTITY,
        modelId: OVERRIDES_VIEW.modelId,
        modelName: OVERRIDES_VIEW.modelName,
        keyCount: 15,
        columns: 5,
        rows: 3,
        primaryPort: 5325,
        primaryConnected: true,
        elgatoConnected: true,
        brightness: 100,
      },
      {
        index: 1,
        ...DOCK_IDENTITY,
        modelId: SECOND_OVERRIDES_VIEW.modelId,
        modelName: SECOND_OVERRIDES_VIEW.modelName,
        keyCount: 18,
        columns: 6,
        rows: 3,
        primaryPort: 5345,
        primaryConnected: true,
        elgatoConnected: true,
        brightness: 100,
      },
    ];
    const stub = stubFetch((url) => ({
      payload: url.includes(encodeURIComponent(SECOND_OVERRIDES_VIEW.modelId))
        ? SECOND_OVERRIDES_VIEW
        : OVERRIDES_VIEW,
    }));
    try {
      await act(() => patch({ status: { ...baseStatus, selectedDock: 0, docks } }));
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      check(root.textContent.includes('Mirabox 293V3'), 'Primary tuning loads initially');

      await act(() => patch({ status: { ...baseStatus, selectedDock: 1, docks } }));
      await settle();
      check(root.textContent.includes('Mirabox 293S'), 'Tuning reloads after dock selection');
      check(
        stub.calls.some((call) => call.url.includes('modelId=mirabox-293s')),
        'Selected model id is explicit in tuning request',
      );

      await click('#tuning-apply');
      await settle();
      const posted = stub.calls.find((call) => call.method === 'POST');
      check(
        (posted?.body as { modelId?: string } | undefined)?.modelId === 'mirabox-293s',
        'Apply targets selected dock model',
      );
      check(
        root.textContent.includes('Applied to the device.'),
        'Apply shows selected model status',
      );

      await act(() => patch({ status: { ...baseStatus, selectedDock: 0, docks } }));
      await settle();
      check(
        !root.textContent.includes('Applied to the device.'),
        'Dock selection clears stale status',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }

  // A refetch started by Apply may resolve after the user selects another dock.
  // Its response must not replace the selected dock's newer view.
  {
    let primaryGets = 0;
    let resolveStale!: (value: { payload: DeviceOverridesView }) => void;
    const stale = new Promise<{ payload: DeviceOverridesView }>((resolve) => {
      resolveStale = resolve;
    });
    const docks = [
      {
        index: 0,
        ...DOCK_IDENTITY,
        modelId: OVERRIDES_VIEW.modelId,
        modelName: OVERRIDES_VIEW.modelName,
        keyCount: 15,
        columns: 5,
        rows: 3,
        primaryPort: 5325,
        primaryConnected: true,
        elgatoConnected: true,
        brightness: 100,
      },
      {
        index: 1,
        ...DOCK_IDENTITY,
        modelId: SECOND_OVERRIDES_VIEW.modelId,
        modelName: SECOND_OVERRIDES_VIEW.modelName,
        keyCount: 18,
        columns: 6,
        rows: 3,
        primaryPort: 5345,
        primaryConnected: true,
        elgatoConnected: true,
        brightness: 100,
      },
    ];
    const stub = stubFetch((url, init) => {
      if (init?.method === 'POST') return { payload: { ok: true } };
      if (url.includes('modelId=mirabox-293s')) return { payload: SECOND_OVERRIDES_VIEW };
      primaryGets++;
      return primaryGets === 1 ? { payload: OVERRIDES_VIEW } : stale;
    });
    try {
      await act(() => patch({ status: { ...baseStatus, selectedDock: 0, docks } }));
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      await click('#tuning-apply');

      await act(() => patch({ status: { ...baseStatus, selectedDock: 1, docks } }));
      await settle();
      check(root.textContent.includes('Mirabox 293S'), 'New selection wins during stale reload');

      resolveStale({ payload: OVERRIDES_VIEW });
      await settle();
      check(root.textContent.includes('Mirabox 293S'), 'Stale tuning response is ignored');
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }
}

export async function runKeymapAndDiagnosticsPanels(): Promise<void> {
  await runCollapsedHeaderStatuses();
  await runTuningHeaderStatuses();
  await runKeymapLearnHappyPath();
  await runKeymapLearnNoWireId();
  await runDiagnosticsPanel();
  await runMultiDeckPanel();
  await runKeepIconsPanel();
  await runPushApiPanel();
  await runDeckPage(root, check);
  await runPairingFlow(root, check);
  await runElgatoAutoRestartPanel();
  await runElgatoAutoRestartUnsupported();
  await runStandbyPanel();
  await runWideKeyPanel();
  await runWideKeyOnMainPage();
  await runPagesPanel(root, check);
}

async function runCollapsedHeaderStatuses(): Promise<void> {
  try {
    await act(() =>
      render(
        <Collapsible title="Example" status="Disabled">
          Content
        </Collapsible>,
        root,
      ),
    );
    check(elementText('.collapse-status').includes('Disabled'), 'Collapsed headers show status');
    await click('.collapse-header');
    check(root.querySelector('.collapse-status') === null, 'Expanded headers omit status');
    await act(() =>
      render(
        <Collapsible title="Example" status="Enabled">
          Content
        </Collapsible>,
        root,
      ),
    );
    await click('.collapse-header');
    check(elementText('.collapse-status').includes('Enabled'), 'Collapsing shows latest status');
  } finally {
    await act(() => render(null, root));
  }

  const stub = stubFetch(() => ({ status: 500, payload: { error: 'Save failed' } }));
  try {
    await act(() => render(<UpdatePanel info={null} />, root));
    check(
      elementText('.collapse-status').includes('Loading'),
      'Unknown update status shows loading',
    );
    await act(() => render(<UpdatePanel info={{ ...baseUpdateInfo(), enabled: false }} />, root));
    check(
      elementText('.collapse-status').includes('Disabled'),
      'Updates header reflects disabled checks',
    );
    await click('#toggle-update-check');
    await settle();
    check(
      elementText('.collapse-status').includes('Disabled'),
      'Failed saves retain confirmed status',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
  }
}

async function runTuningHeaderStatuses(): Promise<void> {
  const previousStatus = getSnapshot().status;
  const cases = [
    { safeMode: false, overrides: {}, expected: 'Defaults' },
    { safeMode: false, overrides: { image: { blur: 1 } }, expected: 'Custom' },
    { safeMode: true, overrides: { image: { blur: 1 } }, expected: 'Safe mode' },
  ];
  for (const { safeMode, overrides, expected } of cases) {
    const stub = stubFetch(() => ({ payload: { ...OVERRIDES_VIEW, safeMode, overrides } }));
    try {
      await act(() => patch({ status: baseStatus }));
      await act(() => render(<DeviceTuningPanel />, root));
      await settle();
      check(
        elementText('#device-tuning > .collapse-header .collapse-status').includes(expected),
        `Device tuning header distinguishes ${expected}`,
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
      await act(() => patch({ status: previousStatus }));
    }
  }
}

// Key-map learn mode: the derived array IS the deliverable (it gets pasted into
// a registry PR), so drive it with real key events and assert the exact shape.
async function runKeymapLearnHappyPath(): Promise<void> {
  // A 2x2 grid whose wire codes are mk2 index + 1 and row-flipped — the
  // AKP153E rev. 2 shape that motivated learn mode in the first place.
  {
    const PRESSES = [
      { wireId: 3, position: 0 },
      { wireId: 4, position: 1 },
      { wireId: 1, position: 2 },
      { wireId: 2, position: 3 },
    ];
    const stub = stubFetch(() => ({ payload: { ok: true } }));
    try {
      patch({ status: { ...baseStatus, keyCount: 4, columns: 2 }, keyEvents: [] });
      await act(() => render(<KeymapLearn view={OVERRIDES_VIEW} onSaved={noop} />, root));
      await click('#keymap-learn-start');
      check(
        elementText('#keymap-learn-prompt').includes('row 1, column 1'),
        'Learn mode prompts for the first grid position',
      );

      let ts = 1000;
      for (const press of PRESSES) {
        // down+up, as real hardware sends: only 'down' may advance a position.
        await act(() =>
          addKeyEvent({ ts: ts++, mk2Index: 0, state: 'down', wireId: press.wireId }),
        );
        await act(() => addKeyEvent({ ts: ts++, mk2Index: 0, state: 'up', wireId: press.wireId }));
      }

      const derived = JSON.parse(elementText('#keymap-learn-result')) as {
        wireInputToCora: number[];
      };
      // Indexed BY WIRE ID: index 0 was never reported, so it is -1 (ignored).
      check(
        JSON.stringify(derived.wireInputToCora) === JSON.stringify([-1, 2, 3, 0, 1]),
        `Derived map is indexed by wire id with -1 gaps (got ${JSON.stringify(derived.wireInputToCora)})`,
      );
      check(
        root.querySelector('#keymap-learn-save') !== null,
        'Save appears once every position is recorded',
      );
      check(
        root.querySelector('#keymap-learn-prompt') === null,
        'The prompt stops once the walk is complete',
      );

      await click('#keymap-learn-save');
      await settle();
      const posted = stub.calls.find((c) => c.method === 'POST');
      const postedBody = posted?.body as
        | { overrides?: { keyMap?: Record<string, unknown> } }
        | undefined;
      const keyMap = postedBody?.overrides?.keyMap;
      check(
        JSON.stringify(keyMap?.wireInputToCora) === JSON.stringify([-1, 2, 3, 0, 1]),
        'Save posts the derived map',
      );
      // The two are alternative encodings of the same direction; leaving a stale
      // offset beside an explicit map is a trap for the next reader.
      check(
        !('inputOffset' in (keyMap ?? {})),
        'Save drops inputOffset alongside the explicit map',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }
}

// A key event with no wireId (identity-mapped model / mock) aborts rather than
// silently recording a map derived from mk2 indices.
async function runKeymapLearnNoWireId(): Promise<void> {
  {
    const stub = stubFetch(() => ({ payload: { ok: true } }));
    try {
      patch({ status: { ...baseStatus, keyCount: 4, columns: 2 }, keyEvents: [] });
      await act(() => render(<KeymapLearn view={OVERRIDES_VIEW} onSaved={noop} />, root));
      await click('#keymap-learn-start');
      await act(() => addKeyEvent({ ts: 9000, mk2Index: 2, state: 'down' }));
      check(
        root.textContent.includes('no raw wire id'),
        'A device without wire ids reports why learn mode cannot run',
      );
      check(root.querySelector('#keymap-learn-prompt') === null, 'Learn mode stopped');
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }
}

// Diagnostics: the debug toggle reflects state and posts the opposite level.
async function runDiagnosticsPanel(): Promise<void> {
  {
    // DiagnosticsPanel takes logLevel/logFilePath as props — SettingsPage owns the
    // single /api/state read and drills them down, so there is no fetch to stub here.
    const stub = stubFetch(() => ({ payload: { ok: true } }));
    try {
      await act(() =>
        render(
          <DiagnosticsPanel
            logLevel="info"
            logFilePath="/home/u/.cache/deckbridge/logs/deckbridge.log"
          />,
          root,
        ),
      );
      await settle();
      check(
        elementText('#toggle-debug-logging').includes('off'),
        'Debug toggle reflects the current level',
      );
      check(
        elementText('.collapse-status').includes('Debug disabled'),
        'Diagnostics header identifies debug state',
      );
      check(
        root.textContent.includes('/home/u/.cache/deckbridge/logs/deckbridge.log'),
        'The log file path is shown so a reporter can find it',
      );
      await click('#toggle-debug-logging');
      await settle();
      const post = stub.calls.find((c) => c.url === '/api/log-level');
      check(
        (post?.body as { level?: string } | undefined)?.level === 'debug',
        'Toggling posts the debug level',
      );
      check(
        elementText('#toggle-debug-logging').includes('on'),
        'The toggle updates after a successful post',
      );
      check(
        elementText('.collapse-status').includes('Debug enabled'),
        'Diagnostics header updates after saving',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }
}

// Multi-deck: the opt-in toggle reflects state and posts the opposite value.
async function runMultiDeckPanel(): Promise<void> {
  {
    const stub = stubFetch(() => ({ payload: { ok: true } }));
    try {
      await act(() => render(<MultiDeckPanel enabled={false} />, root));
      await settle();
      check(
        toggleBox('#toggle-multi-deck')?.checked === false,
        'Multi-deck toggle starts off (the default)',
      );
      check(
        elementText('.collapse-status').includes('Disabled'),
        'Multiple decks header starts disabled',
      );

      await click('#toggle-multi-deck');
      await settle();
      const post = stub.calls.find((c) => c.url === '/api/multi-deck');
      check(
        (post?.body as { enabled?: boolean } | undefined)?.enabled === true,
        'Enabling posts enabled:true',
      );
      check(
        toggleBox('#toggle-multi-deck')?.checked === true,
        'The toggle updates after a successful post',
      );
      check(
        elementText('.collapse-status').includes('Enabled'),
        'Multiple decks header updates after saving',
      );
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }
}

// Last icons: on by default, turning it off posts enabled:false.
async function runKeepIconsPanel(): Promise<void> {
  const stub = stubFetch(() => ({ payload: { ok: true } }));
  try {
    await act(() => render(<KeepIconsPanel enabled={true} />, root));
    await settle();
    check(
      toggleBox('#toggle-keep-icons')?.checked === true,
      'Last icons toggle starts on (the default)',
    );
    await click('#toggle-keep-icons');
    await settle();
    const post = stub.calls.find((c) => c.url === '/api/keep-last-icons');
    check(
      (post?.body as { enabled?: boolean } | undefined)?.enabled === false,
      'Turning it off posts enabled:false',
    );
    check(
      toggleBox('#toggle-keep-icons')?.checked === false,
      'The toggle updates after a successful post',
    );
  } finally {
    stub.restore();
    await act(() => render(null, root));
  }
}

// Push API panel: the token reveal is one-time, lists never show hashes, WS channel
// updates reach the table, and Clear posts to the channel route.
async function runPushApiPanel(): Promise<void> {
  const token = 'dbp_SECRETSECRETSECRETSECRETSECRETSECRETSECRET1';
  const row = { id: 'ab12cd34', name: 'curl', scopes: ['push'], prefix: 'SECRET', createdAt: 'x' };
  const stub = stubFetch((url, init) => {
    if (url === '/api/push-tokens' && init?.method === 'POST') {
      return { payload: { ...row, token } };
    }
    if (url === '/api/push-tokens') return { payload: { tokens: [row] } };
    if (url === '/api/push-channels') return { payload: { channels: [] } };
    return { payload: { ok: true } };
  });
  try {
    await act(() => render(<PushApiPanel />, root));
    await settle();
    check(
      elementText('.collapse-status').includes('Enabled'),
      'Push API header reflects usable push tokens',
    );
    check(root.textContent.includes('dbp_SECRET…'), 'Token list shows name prefix');
    check(!root.textContent.includes('hash'), 'Token list never shows a hash');

    const input = root.querySelector<HTMLInputElement>('input[aria-label="New push token name"]')!;
    input.value = 'curl';
    await act(() => {
      input.dispatchEvent(new Event('input'));
    });
    await click('.push-test button');
    await settle();
    check(
      root.querySelector('.push-token')?.textContent === token,
      'Create reveals the token once',
    );
    await click('.push-reveal button:last-child');
    check(!root.textContent.includes(token), 'Closing the reveal removes the plaintext');

    await act(() =>
      patch({
        pushChannels: [
          { channel: 'obs-rec', text: 'REC', updatedAt: 0, expiresAt: null, bound: 1 },
        ],
      }),
    );
    check(root.textContent.includes('obs-rec'), 'A channel update reaches the table');
    await click('.push-channels button');
    await settle();
    check(
      stub.calls.some((c) => c.url === '/api/push-channels/obs-rec/clear'),
      'Clear posts to the channel clear route',
    );
  } finally {
    stub.restore();
    await act(() => patch({ pushChannels: [] }));
    await act(() => render(null, root));
  }

  const deckOnly = stubFetch((url) => ({
    payload:
      url === '/api/push-tokens' ? { tokens: [{ ...row, scopes: ['deck'] }] } : { channels: [] },
  }));
  try {
    await act(() => render(<PushApiPanel />, root));
    await settle();
    check(
      elementText('.collapse-status').includes('Disabled'),
      'Browser-deck tokens cannot enable the Push API summary',
    );
  } finally {
    deckOnly.restore();
    await act(() => render(null, root));
  }
}

// Elgato-app auto-restart panel: toggle posts + reflects state, and the delay
// field disables with the toggle.
async function runElgatoAutoRestartPanel(): Promise<void> {
  {
    const state: ElgatoAutoRestartState = { enabled: true, delayS: 10, supported: true };
    const stub = stubFetch(() => ({ payload: { enabled: false, delayS: 10 } }));
    try {
      await act(() => render(<ElgatoAppPanel state={state} />, root));
      await settle();
      check(
        toggleBox('#toggle-elgato-auto-restart')?.checked === true,
        'Elgato auto-restart toggle starts on (the fixture state)',
      );
      check(
        elementText('.collapse-status').includes('Enabled'),
        'Elgato header reflects enabled auto-restart',
      );
      check(delayInput()?.disabled === false, 'Delay field is enabled while the toggle is on');

      await click('#toggle-elgato-auto-restart');
      await settle();
      const post = stub.calls.find((c) => c.url === '/api/elgato-auto-restart');
      check(
        (post?.body as { enabled?: boolean } | undefined)?.enabled === false,
        'Disabling posts enabled:false',
      );
      check(
        toggleBox('#toggle-elgato-auto-restart')?.checked === false,
        'The toggle updates after a successful post',
      );
      check(
        elementText('.collapse-status').includes('Disabled'),
        'Elgato header updates after saving',
      );
      check(delayInput()?.disabled === true, 'Delay field disables once the toggle is off');
    } finally {
      stub.restore();
      await act(() => render(null, root));
    }
  }
}

// An unsupported platform shows the note and disables every control.
async function runElgatoAutoRestartUnsupported(): Promise<void> {
  {
    const unsupported: ElgatoAutoRestartState = { enabled: true, delayS: 10, supported: false };
    try {
      await act(() => render(<ElgatoAppPanel state={unsupported} />, root));
      await settle();
      check(
        root.textContent.includes('Only on macOS and Windows'),
        'Unsupported platform shows the note',
      );
      check(
        toggleBox('#toggle-elgato-auto-restart')?.disabled === true,
        'Toggle is disabled on an unsupported platform',
      );
      check(
        elementText('.collapse-status').includes('Unsupported'),
        'Elgato header distinguishes unsupported platforms',
      );
      const restartBtn = Array.from(root.querySelectorAll('button')).find((b) =>
        b.textContent.includes('Restart Elgato app now'),
      );
      check(restartBtn?.disabled === true, '"Restart now" is disabled on an unsupported platform');
    } finally {
      await act(() => render(null, root));
    }
  }
}
