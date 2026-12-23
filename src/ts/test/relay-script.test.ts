import assert from 'tjs:assert';
import { platformName } from '../src/infra/os-utils.js';
import { deviceScript, relayNames } from '../src/web/server/relay-script-device.js';
import { test, testAsync, summaryExit } from './helpers/harness.js';

/* eslint-disable sonarjs/no-hardcoded-ip -- fixture address, nothing is contacted */
console.log('\nrelay install script');

const D = {
  version: 'v0.23.0',
  target: '192.168.2.212',
  targetPort: 5343,
  scriptPort: 44661,
  token: 'ab12'.repeat(8),
};

test('device script moves the files out of the release zip folder', () => {
  assert.ok(deviceScript(D).includes('cp -R "$inner"/. .'));
});

test('device script bakes values and runs everything from main()', () => {
  const s = deviceScript(D);
  assert.ok(s.startsWith('#!/bin/sh\n'));
  assert.ok(s.includes("VERSION='0.23.0'"));
  assert.ok(s.includes("EVENT_URL='http://192.168.2.212:44661/relay/event'"));
  assert.ok(s.includes(`TOKEN='${D.token}'`));
  assert.ok(s.includes('--no-advertise'));
  assert.ok(s.trimEnd().endsWith('main "$@"'));
});

test('device script covers platforms, glibc, checksum, unzip fallbacks and uninstall', () => {
  const s = deviceScript(D);
  for (const part of [
    'Darwin)',
    'Linux)',
    'getconf GNU_LIBC_VERSION',
    'shasum -a 256',
    'sha256sum',
    'bsdtar -xf',
    'python3 -m zipfile',
    'wget',
    '--uninstall',
    'glibc $glibc; the relay needs 2.38+',
    'hostname -I',
    '\\"selfIp\\":',
  ]) {
    assert.ok(s.includes(part), part);
  }
  for (const stage of ['downloading', 'installing', 'starting', 'running', 'failed']) {
    assert.ok(s.includes(`event ${stage}`), stage);
  }
});

test('device script has the Node.js relay branch', () => {
  const s = deviceScript(D);
  for (const part of [
    '--node) NODE=1',
    'file="deckbridge-relay-v$VERSION.mjs"',
    'download "$file"',
    'PLATFORM="node-$PLATFORM"',
    'the relay needs Node.js 20 or newer',
    'exec node ./deckbridge-relay.mjs relay "$@"',
    'exec ./deckbridge relay "$@"',
  ]) {
    assert.ok(s.includes(part), part);
  }
});

test('device script has the Apple container branch', () => {
  const s = deviceScript(D);
  for (const part of [
    '--container) CONTAINER=1',
    'container system status',
    'PLATFORM=container-linux-arm64',
    'plat=${PLATFORM#container-}',
    'dir="$dir-linux"',
    'container run -d --name "$CTR_NAME" --memory 256M -v "$DIR:/relay" ubuntu:24.04',
    '"/relay/$VERSION-linux/deckbridge" relay --target "$TARGET"',
    '--no-advertise',
    'container rm -f "$CTR_NAME"',
  ]) {
    assert.ok(s.includes(part), part);
  }
});

test('device script offers automatic start with a LaunchAgent and a systemd user unit', () => {
  const s = deviceScript(D);
  for (const part of [
    '--service) SERVICE=1',
    "SELF_URL='http://192.168.2.212:44661/relay.sh?t=" + D.token + "'",
    'Start the relay automatically after a restart? [Y/n]',
    'dev.deckbridge.relay.plist',
    '<key>RunAtLoad</key><true/>',
    'launchctl bootstrap',
    'launchctl bootout',
    'deckbridge-relay.service',
    'systemctl --user enable --now',
    'loginctl enable-linger',
  ]) {
    assert.ok(s.includes(part), part);
  }
});

test('dock 0 keeps the original names', () => {
  assert.deepEqual(relayNames(0), {
    dir: '.deckbridge-relay',
    plist: 'dev.deckbridge.relay.plist',
    label: 'dev.deckbridge.relay',
    unit: 'deckbridge-relay.service',
    container: 'deckbridge-relay',
    name: 'DeckBridge Relay',
  });
  const s = deviceScript(D);
  for (const line of [
    'DIR="$HOME/.deckbridge-relay"',
    "LABEL='dev.deckbridge.relay'",
    "UNIT_NAME='deckbridge-relay.service'",
    'PLIST="$HOME/Library/LaunchAgents/dev.deckbridge.relay.plist"',
    "CTR_NAME='deckbridge-relay'",
    "RELAY_NAME='DeckBridge Relay'",
  ]) {
    assert.ok(s.includes(line), line);
  }
});

test('dock 1 only differs by names, target port and relay name', () => {
  const n = relayNames(1);
  assert.equal(n.dir, '.deckbridge-relay-1');
  assert.equal(n.label, 'dev.deckbridge.relay.1');
  assert.equal(n.plist, 'dev.deckbridge.relay.1.plist');
  assert.equal(n.unit, 'deckbridge-relay-1.service');
  assert.equal(n.container, 'deckbridge-relay-1');
  assert.equal(n.name, 'DeckBridge Relay 2');
  const s = deviceScript({ ...D, targetPort: 5345, dock: 1 });
  assert.ok(s.includes("TARGET_PORT='5345'"));
  assert.ok(s.includes("RELAY_NAME='DeckBridge Relay 2'"));
  const mapped = s
    .replaceAll('deckbridge-relay-1', 'deckbridge-relay')
    .replaceAll('dev.deckbridge.relay.1', 'dev.deckbridge.relay')
    .replaceAll("'5345'", "'5343'")
    .replaceAll('DeckBridge Relay 2', 'DeckBridge Relay');
  assert.equal(mapped, deviceScript(D));
  assert.throws(() => deviceScript({ ...D, dock: 4 }));
  assert.throws(() => deviceScript({ ...D, dock: -1 }));
  assert.throws(() => deviceScript({ ...D, dock: 1.5 }));
});

test('device script refuses to share the device with another relay, except in a container', () => {
  const s = deviceScript(D);
  assert.ok(
    s.includes(
      'Port $p is in use on this device (another relay or program). One device runs one relay; use another device or a container.',
    ),
  );
  assert.ok(s.includes('for p in 5343 5344; do'));
  assert.ok(s.includes('[ -z "$CONTAINER" ] || return 0'));
  // After stop_old, so the dock's own old relay does not block it.
  assert.equal(s.split('stop_old\n  check_ports').length - 1, 2);
});

test('device script refuses a value that could inject shell', () => {
  assert.throws(() => deviceScript({ ...D, version: "1.0.0'; id; '" }));
  assert.throws(() => deviceScript({ ...D, target: '1.2.3.4; id' }));
  assert.throws(() => deviceScript({ ...D, token: 'x'.repeat(32) }));
  assert.throws(() => deviceScript({ ...D, token: "a'; id; '".padEnd(32, 'a') }));
  assert.throws(() => deviceScript({ ...D, scriptPort: 70_000 }));
});

async function run(argv: string[], stdin: string): Promise<{ code: number; out: string }> {
  const proc = tjs.spawn(argv, { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
  const w = proc.stdin.getWriter();
  await w.write(new TextEncoder().encode(stdin));
  await w.close();
  const out = await new Response(proc.stdout as ReadableStream).text();
  const { exit_status } = await proc.wait();
  return { code: exit_status, out };
}

const hasSh = platformName() !== 'Windows';

await testAsync('the checksum lookup finds a ./name entry in the release list', async () => {
  if (!hasSh) return;
  const zip = 'deckbridge-v0.23.0-linux-arm64.zip';
  const line = deviceScript(D)
    .split('\n')
    .find((l) => l.includes('want=$(awk'))!
    .trim();
  const sums = 'aaa  ./other.zip\nabc123  ./' + zip + '\n';
  const file = `sums-${tjs.pid}.txt`;
  const lookup = line.replace('SHA256SUMS.txt', file);
  const sh = `set -- ${zip}\nprintf '${sums.replaceAll('\n', '\\n')}' > /tmp/${file}\ncd /tmp && ${lookup}\necho "$want"`;
  const r = await run(['sh'], sh);
  assert.equal(r.out.trim(), 'abc123');
});

await testAsync('device script accepts only --node and --uninstall', async () => {
  if (!hasSh) return;
  const r = await run(['sh', '-s', '--', '--bogus'], deviceScript(D));
  assert.equal(r.code, 2);
  // A fake HOME: --uninstall deletes $HOME/.deckbridge-relay.
  const home = `/tmp/relay-sh-${tjs.pid}`;
  const u = await run(
    [
      'sh',
      '-c',
      `mkdir -p ${home}/.deckbridge-relay && HOME=${home} sh -s -- --uninstall && ls -A ${home}; rm -rf ${home}`,
    ],
    deviceScript(D),
  );
  assert.equal(u.code, 0, u.out);
  assert.equal(u.out.trim(), 'DeckBridge relay removed.');
});

await testAsync('container_ip takes the first CIDR address of the inspect output', async () => {
  if (!hasSh) return;
  const script = deviceScript(D);
  const start = script.indexOf('container_ip() {');
  const fn = script.slice(start, script.indexOf('\n}\n', start) + 3);
  const ip = async (json: string): Promise<string> => {
    // A fake `container` that prints the fixture; the real function pipes its output.
    const sh = `CTR_NAME=x\ncontainer() { printf '%s' '${json}'; }\n${fn}\ncontainer_ip`;
    return (await run(['sh'], sh)).out.trim();
  };
  const net = '"networks":[{"address":"192.168.64.3/24","gateway":"192.168.64.1"}]';
  assert.equal(await ip(`[{"status":"running",${net}}]`), '192.168.64.3');
  assert.equal(
    await ip('[{"networks":[{"ipv4Address":"192.168.64.9/24","ipv4Gateway":"192.168.64.1"}]}]'),
    '192.168.64.9',
  );
  assert.equal(await ip('[{"networks":[]}]'), '');
});

await testAsync('device script passes sh -n', async () => {
  if (!hasSh) return;
  const r = await run(['sh', '-n'], deviceScript(D));
  assert.equal(r.code, 0, r.out);
});

await testAsync('port_busy sees a listener and treats a free port as free', async () => {
  if (!hasSh) return;
  const script = deviceScript(D);
  const fn = script.slice(script.indexOf('port_busy() {'), script.indexOf('# The app dials'));
  const server = await tjs.listen('tcp', '127.0.0.1', 0);
  const { localPort: busy } = await server.opened;
  try {
    const probe = async (port: number): Promise<number> =>
      (
        await run(['sh'], `${fn}\nif port_busy ${port}; then echo busy; else echo free; fi\n`)
      ).out.includes('busy')
        ? 1
        : 0;
    assert.equal(await probe(busy), 1);
    assert.equal(await probe(1), 0);
  } finally {
    server.close();
  }
});

await testAsync('device script passes shellcheck when installed', async () => {
  if (!hasSh) return;
  let r;
  try {
    r = await run(['shellcheck', '-s', 'sh', '-'], deviceScript(D));
  } catch {
    return; // not installed
  }
  assert.equal(r.code, 0, r.out);
});

summaryExit();
