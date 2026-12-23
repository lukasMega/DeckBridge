/* eslint-disable sonarjs/no-hardcoded-ip -- fixture addresses, nothing is contacted */
import assert from 'tjs:assert';
import { EventEmitter } from 'node:events';
import { pickWslRunner, wireWslRelay } from '../src/main/wsl-relay-wiring.js';
import { wirePairingRoute } from '../src/main/pairing-route-wiring.js';
import { PersistedSettings } from '../src/infra/settings.js';
import { createMockWslRunner } from '../src/infra/wsl-relay-mock.js';
import { dockRoute } from '../src/infra/pairing-route.js';
import { WebUIServer } from '../src/web/server/web-ui-server.js';
import type { WslRelayStatus } from '../src/web/contract-wsl-relay.js';
import { testAsync as test, summaryExit } from './helpers/harness.js';

console.log('\nwsl-relay wiring');

const ROOT = `${tjs.tmpDir}/wsl-relay-wiring-test-${tjs.pid}`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

await test('runner choice: mock scenario anywhere, real on Windows, else none', () => {
  assert.ok(pickWslRunner({ DECKBRIDGE_WSL_RELAY_MOCK: 'happy' }, 'Darwin') !== null);
  assert.ok(pickWslRunner({}, 'Windows') !== null);
  assert.equal(pickWslRunner({}, 'Darwin'), null);
  assert.equal(pickWslRunner({ DECKBRIDGE_WSL_RELAY_MOCK: 'bogus' }, 'Linux'), null);
});

/** Both mocks: the pairing route is only supported on macOS/Windows or with a mock scenario. */
function setMocks(on: boolean): void {
  tjs.env.DECKBRIDGE_WSL_RELAY_MOCK = on ? 'happy' : '';
  tjs.env.DECKBRIDGE_PAIRING_MOCK = on ? 'windows-wsl' : '';
}

function rig(dir: string, enabled: boolean) {
  const settings = new PersistedSettings(`${ROOT}/${dir}`);
  settings.setPairingRoute({ docks: { '0': { route: enabled ? 'wsl' : 'none' } } });
  const webui = new WebUIServer(undefined, [], 'real', settings);
  const mdns: boolean[] = [];
  const primaryDock = { server: { setMdnsEnabled: (on: boolean) => mdns.push(on) } };
  const dock0 = { cora: { childHasClient: false } };
  const driverManager = Object.assign(new EventEmitter(), {
    dock: (i: number) => (i === 0 ? dock0 : undefined),
    getDockStatuses: () => [{ index: 0 }],
  });
  const wired = wirePairingRoute(
    { webui, settings, driverManager, primaryDock } as unknown as Parameters<
      typeof wirePairingRoute
    >[0],
    () => '192.168.1.10',
  );
  return { webui, mdns, wired, dock0, driverManager };
}

async function until(webui: WebUIServer, state: WslRelayStatus['state']): Promise<void> {
  for (let i = 0; i < 100 && webui.wslRelay.status().state !== state; i++) await sleep(100);
  assert.equal(webui.wslRelay.status().state, state);
}

await test('unsupported system: start() touches neither mDNS nor the relay', async () => {
  setMocks(false);
  const r = rig('off', true);
  if (r.webui.pairingRoute.status().supported) return; // macOS/Windows host: the route is live
  r.wired.start();
  await sleep(50);
  assert.deepEqual(r.mdns, []);
  assert.equal(r.webui.wslRelay.status().state, 'off');
});

await test('autostart: mDNS off, ready via the mock runner, paired follows the dock, stop() => off', async () => {
  setMocks(true);
  try {
    const r = rig('on', true);
    assert.equal(r.webui.wslRelay.status().supported, true);
    assert.deepEqual(
      r.mdns,
      [false],
      'a persisted switch silences mDNS before the CORA servers start',
    );
    const dock: boolean[] = [];
    r.wired.trackMdns({ setMdnsEnabled: (on) => dock.push(on) });
    assert.deepEqual(dock, [false], 'a dock created later is silenced too');
    r.wired.start();
    assert.deepEqual(r.mdns, [false]);
    await until(r.webui, 'ready');
    assert.equal(r.webui.wslRelay.status().wslIp, '172.28.16.5');
    r.dock0.cora.childHasClient = true;
    r.driverManager.emit('changed');
    assert.equal(r.webui.wslRelay.status().state, 'paired');
    await r.wired.stop();
    assert.equal(r.webui.wslRelay.status().state, 'off');
    assert.equal(r.webui.wslRelay.status().enabled, true, 'shutdown keeps the switch');
    assert.equal(dockRoute(r.webui.settings.pairingRoute, 0).route, 'wsl');
  } finally {
    setMocks(false);
  }
});

await test('disabling through the controller turns mDNS back on', async () => {
  setMocks(true);
  try {
    const r = rig('toggle', false);
    await r.webui.wslRelay.setEnabled(true);
    assert.equal(r.webui.wslRelay.status().state, 'checking');
    await r.webui.wslRelay.setEnabled(false);
    assert.deepEqual(r.mdns, [false, true]);
    const dock: boolean[] = [];
    r.wired.trackMdns({ setMdnsEnabled: (on) => dock.push(on) });
    assert.deepEqual(dock, [], 'a relay that is off leaves a new dock advertising');
    assert.equal(r.webui.wslRelay.status().state, 'off');
    assert.equal(dockRoute(r.webui.settings.pairingRoute, 0).route, 'none');
  } finally {
    setMocks(false);
  }
});

await test('the relay targets the WSL dock: its port, its paired state, its saved IP', async () => {
  const settings = new PersistedSettings(`${ROOT}/dock1`);
  settings.setPairingRoute({ docks: { '1': { route: 'wsl' } } });
  const webui = new WebUIServer(undefined, [], 'real', settings);
  const spawned: string[] = [];
  const inner = createMockWslRunner('happy', 5);
  const runner = {
    ...inner,
    spawn: (args: string[], onLine: (l: string) => void) => {
      spawned.push(args.join(' '));
      return inner.spawn(args, onLine);
    },
  };
  const dock1 = { cora: { childHasClient: true } };
  const driverManager = Object.assign(new EventEmitter(), {
    dock: (i: number) => (i === 1 ? dock1 : undefined),
    getDockStatuses: () => [{ index: 0 }, { index: 1 }],
  });
  const primaryDock = { server: { setMdnsEnabled: () => undefined } };
  const wsl = wireWslRelay(
    {
      webui,
      settings,
      driverManager,
      primaryDock,
      onStatus: () => undefined,
    } as unknown as Parameters<typeof wireWslRelay>[0],
    runner,
    () => '192.168.1.10',
  );
  await wsl.setEnabled(true);
  await until(webui, 'paired');
  assert.ok(spawned[0]!.includes('--target-port 5345 '), spawned[0]);
  assert.equal(dockRoute(settings.pairingRoute, 1).wslLastIp, '172.28.16.5');
  assert.equal(dockRoute(settings.pairingRoute, 0).wslLastIp, undefined);
  await wsl.stop();
});

await tjs.remove(ROOT).catch(() => undefined);
summaryExit();
