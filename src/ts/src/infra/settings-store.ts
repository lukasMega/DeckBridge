// Persists a small set of "real hardware" WebUI settings (brightness,
// brightness-override, selected dock) to disk so they survive a restart.
// Everything else (mock config, driver mode) stays runtime-only — see
// .claude/plans/2026-07-13_persistent-settings.md.
//
// Disk-write pattern mirrors native-libs.ts: makeDir(recursive) → write to
// <target>.tmp-<pid> → rename() for atomicity.
import { log } from '../shared/logger.js';
import type { CliLogLevel } from '../shared/cli.js';
import { defaultCacheRoot, defaultDataRoot } from './native-libs.js';
import { SERIAL_KEY_PREFIX } from './device-identity.js';
import type { PushTokenRecord } from './push-tokens.js';
import type {
  EncoderSettings,
  ExtraKeyConfig,
  StandbySettings,
  TouchStripMode,
  TouchStripOptions,
  TouchStripUpload,
  TouchStripZoneFit,
  WideKeyConfig,
} from '../shared/types.js';
import { DEFAULT_TOUCH_STRIP_OPTIONS, MDNS_SERVICE_NAME } from '../shared/types.js';
import type { PageDefinition } from '../shared/page-config.js';
import type { DeviceModelId, DeviceModelOverride } from '../devices/driver.js';
import type { UpdateState } from './update-check.js';

/** One physical device's persisted state, keyed by device-identity.ts's
 *  deviceKeyFor() (v1: the HID path). Holds both the stable identity
 *  (mdns/mac/serials — see .claude/plans/2026-07-14_per-device-identity.md) and
 *  the per-device settings (brightness/override — see
 *  2026-07-15_per-device-settings.md). Settings fields are optional: absent =
 *  use the hardcoded default until the user changes it. */
export interface DeviceIdentitySettings {
  deviceKey: string;
  mdnsServiceName: string;
  macAddress: string;
  dockSerial: string;
  childSerial: string;
  brightness?: number;
  brightnessOverride?: boolean;
  /** DeckBridge-native actions for keys outside the emulated grid (293S 6th
   *  column), keyed by device wire id — see extra-keys.ts. */
  extraKeys?: Record<string, ExtraKeyConfig>;
  /** Saved Elgato pages, each with its own side-key layout — see main/page-tracker.ts. */
  pages?: PageDefinition[];
  /** Touch-strip display mode (AKP05E). Default 'elgato' = the app only. */
  touchStripMode?: TouchStripMode;
  /** 'deckbridge-repaint' hold-off after an Elgato frame; default TOUCH_STRIP_REPAINT_DEFAULT_MS. */
  touchStripRepaintMs?: number;
  /** Full-strip models (AKP05E): how a 200-px app zone maps onto a slot window.
   *  Default 'crop'. settings.json only — no WebUI control. */
  touchStripZoneFit?: TouchStripZoneFit;
  /** Full-strip models: when to send one whole-strip upload. Default 'full-frames'.
   *  settings.json only — no WebUI control. */
  touchStripUpload?: TouchStripUpload;
  /** Encoder override — only honored while touchStripMode is a deckbridge-* mode. */
  encoders?: EncoderSettings;
  /** What a tap refresh shows on the widget; each absent flag takes its default
   *  (DEFAULT_TAP_FEEDBACK). settings.json only — no WebUI control. */
  tapFeedback?: Partial<TapFeedback>;
  /** ISO timestamp of the first time the Elgato **child** CORA client attached to
   *  this dock — DeckBridge's own "paired before" record (see
   *  .claude/plans/2026-09-27_auto-restart-elgato-app.md §2). Set once by
   *  PersistedSettings.markPaired() and never cleared. */
  pairedAt?: string;
  /** Idle dim / screen off / night / standby clock / pixel shift — see main/dock-standby.ts. */
  standby?: Partial<StandbySettings>;
  /** Info window of the Ulanzi D200 (slot 13): content, clock variant, press routing.
   *  Any subset; absent keys take DEFAULT_WIDE_KEY. See shared/wide-key.ts. */
  wideKey?: Partial<WideKeyConfig>;
}

/** Tap-refresh feedback: `flash` = inverted colours for a moment on the tap;
 *  `placeholder` = '…' until the refresh completes. Independent, both allowed. */
export interface TapFeedback {
  flash: boolean;
  placeholder: boolean;
}

export const DEFAULT_TAP_FEEDBACK: TapFeedback = { flash: true, placeholder: false };

/** Shape guard for a persisted tapFeedback: an object whose known flags are booleans. */
export function isTapFeedback(v: unknown): v is Partial<TapFeedback> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    (r.flash === undefined || typeof r.flash === 'boolean') &&
    (r.placeholder === undefined || typeof r.placeholder === 'boolean')
  );
}

/** A dock's effective tap feedback: its persisted flags over the defaults. */
export function tapFeedbackOf(entry: DeviceIdentitySettings | undefined): TapFeedback {
  return { ...DEFAULT_TAP_FEEDBACK, ...entry?.tapFeedback };
}

/** Persisted log level. Precedence (documented in cli.ts's usage text and
 *  docs/troubleshooting.md): CLI flag > DECKBRIDGE_LOG_LEVEL > settings.json >
 *  build-time `__LOG_LEVEL__`. Alias of cli.ts's canonical CliLogLevel (the
 *  single source of truth for accepted levels) so the two can't drift apart. */
export type PersistedLogLevel = CliLogLevel;

export interface SurveySettings {
  snoozedUntil?: string;
  never?: boolean;
  submittedSv?: number;
  submittedAt?: string;
  /** Last survey version announced by the native notification (once per `sv`). */
  notifiedSv?: number;
}

export function sanitizeSurveySettings(raw: unknown): SurveySettings {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const state: SurveySettings = {};
  for (const key of ['snoozedUntil', 'submittedAt'] as const) {
    if (typeof r[key] === 'string' && Number.isFinite(Date.parse(r[key]))) state[key] = r[key];
  }
  if (typeof r.never === 'boolean') state.never = r.never;
  for (const key of ['submittedSv', 'notifiedSv'] as const) {
    const n = r[key];
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) state[key] = n;
  }
  return state;
}

/** One switched-on extension: the folder digest the user approved and the events allowed. */
export interface ExtensionGrant {
  digest: string;
  events: string[];
}

/** Pre-pairingRoute WSL switch; read only to migrate old files (see sanitizePairingRoute). */
export interface WslRelaySettings {
  enabled: boolean;
  lastIp?: string;
}

/** How one dock works around Stream Deck app 7.6.1+ refusing a dock at its own IP (issue #257).
 *  The route union duplicates web/contract-pairing-route.ts: infra can't import web. */
export interface DockRoute {
  route: 'none' | 'downgrade' | 'wsl' | 'device' | 'container' | 'orbstack';
  /** Only the dock that owns the WSL route. */
  wslLastIp?: string;
  /** Script token (32 hex chars). Never logged, never in diagnostics. */
  token?: string;
  relayIp?: string;
}

/** Key = dock index as a string; a dock without a row has route 'none'. */
export interface PairingRouteSettings {
  wizardDismissed?: boolean;
  docks?: Record<string, DockRoute>;
}

export interface Settings {
  survey?: SurveySettings;
  wslRelay?: WslRelaySettings;
  pairingRoute?: PairingRouteSettings;
  selectedDock?: number;
  logLevel?: PersistedLogLevel;
  /** Opt-in multi-deck: dock a second supported device as its own headless CORA
   *  dock (max MAX_MULTI_DECK_DOCKS). Absent/false = a single dock, and no USB
   *  scanning at all once it is connected. */
  multiDeck?: boolean;
  /** Device keys the user chose to run when more decks are detected than the cap allows
   *  (max MAX_MULTI_DECK_DOCKS). Absent = the first decks found win. */
  activeDecks?: string[];
  /** Click-to-press in the WebUI preview (double-click a key = a virtual press on the Elgato
   *  app). Opt-in, off by default; never imported from a settings file. */
  webuiKeyPress?: boolean;
  /** Show the last key icons (red "!" marked) after a restart; absent = off. Off deletes the saved files. */
  keepLastIcons?: boolean;
  /** Browser deck (phone/tablet as a CORA dock); absent = off. `profile` is a
   *  BrowserDeckProfile id, validated on load. */
  virtualDeck?: { enabled: boolean; profile: string };
  /** Push-API and browser-deck tokens (hashed) — see push-tokens.ts. Machine-local: never exported/imported. */
  accessTokens?: PushTokenRecord[];
  devices?: DeviceIdentitySettings[];
  /** Per-MODEL device tuning (rotation/flip/size/quality/keyMap — see
   *  devices/model-overrides.ts), keyed by model id.
   *
   *  Keyed by model id rather than by `deviceKey` on purpose: deviceKeyFor()
   *  needs the device's serial, which is only known AFTER open() succeeds, but
   *  image/wire/keyMap must already be correct for that first open and first
   *  splash. It also matches the intent — these are calibration values for an
   *  untested board, destined to be upstreamed into the registry, not per-unit
   *  taste. Per-unit settings (brightness/imageMode) stay in devices[]. */
  modelOverrides?: Record<DeviceModelId, DeviceModelOverride>;
  /** GitHub-release update check (update-check.ts). Absent `updateCheck` = on
   *  (opt-out); `updateState` caches the last result so a 30x/day restarter
   *  doesn't burn the unauthenticated GitHub rate limit. */
  updateCheck?: boolean;
  updateState?: UpdateState;
  /** Daily usage ping (daily-ping.ts). Absent = on (opt-out); `false` disables
   *  it, independently of `updateCheck`. `a7sDay` is the UTC day of the last ping
   *  — the only dailyPing state kept, and it never leaves the machine. */
  a7s?: boolean;
  a7sDay?: string;
  /** Docs topics opened from the WebUI since the last daily ping; cleared when it is sent. */
  docsSeen?: string[];
  /** Model ids the device verify wizard is never offered for again ("Don't ask again", or
   *  saved once) — see web/server/verify-controller.ts. */
  verifyDismissed?: string[];
  /** Restart the Elgato desktop app when a previously-paired dock connects and the
   *  app hasn't attached to it itself within the grace period. Absent = on (see
   *  .claude/plans/2026-09-27_auto-restart-elgato-app.md). */
  elgatoAutoRestart?: boolean;
  /** Grace-period seconds before the auto-restart fires. Absent = 10; clamped to
   *  3..120 on load and on set (ELGATO_AUTO_RESTART_DELAY_S_MIN/MAX). */
  elgatoAutoRestartDelayS?: number;
  /** Switched-on extensions by id (docs/extensions.md). Machine-local; never imported. */
  extensions?: Record<string, ExtensionGrant>;
}

const SETTINGS_FILE = 'settings.json';

// Per-process counter so overlapping saveSettings() calls (each fire-and-forget
// from a mutation) never share a tmp path — pid alone collides, letting two
// interleaved write+rename pairs corrupt the file or ENOENT on the second rename.
let tmpCounter = 0;

/** `dataRoot` is overridable so tests can point at a throwaway tmp dir. */
export function settingsPath(dataRoot: string = defaultDataRoot()): string {
  return `${dataRoot}/${SETTINGS_FILE}`;
}

// User data that lived in the cache dir before #338; the rest there is re-creatable.
const LEGACY_DATA_ENTRIES = [SETTINGS_FILE, 'plugins', 'extensions'];

async function exists(path: string): Promise<boolean> {
  try {
    await tjs.stat(path);
    return true;
  } catch {
    return false;
  }
}

/** One-shot move of pre-#338 user data from the cache dir to the data dir. Never
 *  overwrites an existing target; never throws. */
export async function migrateLegacyData(
  cacheRoot: string = defaultCacheRoot(),
  dataRoot: string = defaultDataRoot(),
): Promise<void> {
  if (cacheRoot === dataRoot) return;
  for (const name of LEGACY_DATA_ENTRIES) {
    const from = `${cacheRoot}/${name}`;
    const to = `${dataRoot}/${name}`;
    if (!(await exists(from)) || (await exists(to))) continue;
    try {
      await tjs.makeDir(dataRoot, { recursive: true });
      await tjs.rename(from, to);
      log('info', 'settings', `moved ${from} -> ${to}`);
    } catch (e) {
      // rename fails across volumes; settings.json is the one entry worth a copy.
      if (name === SETTINGS_FILE && (await saveRaw(from, to))) continue;
      log('warn', 'settings', `could not move ${from} -> ${to}: ${(e as Error).message}`);
    }
  }
}

async function saveRaw(from: string, to: string): Promise<boolean> {
  try {
    await tjs.writeFile(to, await tjs.readFile(from));
    log('info', 'settings', `copied ${from} -> ${to}`);
    return true;
  } catch {
    return false;
  }
}

/** Directory holding one folder per extension (docs/extensions.md);
 *  DECKBRIDGE_EXTENSIONS_DIR overrides it (dev runs point it at ts/dist/extensions). */
export function extensionsDir(dataRoot: string = defaultDataRoot()): string {
  return tjs.env.DECKBRIDGE_EXTENSIONS_DIR || `${dataRoot}/extensions`;
}

/** Directory holding the user's plugin-widget JS files, next to the settings
 *  store (see extra-keys plugin widget / plugin-host.ts). */
export function pluginsDir(dataRoot: string = defaultDataRoot()): string {
  return `${dataRoot}/plugins`;
}

// v1 protocol_version devices report this hardcoded serial on every unit of every v1
// model (see DeviceWireSpec.sharedSerial, devices/driver.ts) — mirajazz documents it,
// keydeck encodes it as "force_serial": true. Before deviceKeyFor() started appending
// a model id (see device-identity.ts), a v1 deck's settings.json entry was keyed by
// this serial alone: `usb:355499441494`.
const MIRABOX_V1_SHARED_SERIAL = '355499441494';
// The only v1 model that existed before model-suffixed keys were introduced — the 7
// AKP153-family rebadges (rebadge/akp153-v1-clones.ts) landed alongside this fix, so a
// pre-existing bare shared-serial entry can only have come from a 293S.
const MIRABOX_V1_SHARED_SERIAL_MODEL_ID = 'mirabox-293s';

/** Rewrite a pre-fix bare `usb:355499441494` row to the 293S's model-suffixed key, so
 *  the unit keeps its identity. If a suffixed row exists too, merge: the paired row wins
 *  (else the suffixed one), a non-default mDNS name carries over. Two rows for one unit
 *  flipped its identity on replug: .claude/plans/2026-09-28_293s-identity-flip.md.
 *  Expects validated rows with unique keys (PersistedSettings.loadDevices). */
export function migrateSharedSerialEntries(
  devices: DeviceIdentitySettings[],
): DeviceIdentitySettings[] {
  const bareKey = `${SERIAL_KEY_PREFIX}${MIRABOX_V1_SHARED_SERIAL}`;
  const suffixedKey = `${bareKey}:${MIRABOX_V1_SHARED_SERIAL_MODEL_ID}`;
  const bare = devices.find((d) => d.deviceKey === bareKey);
  if (!bare) return devices;
  const suffixed = devices.find((d) => d.deviceKey === suffixedKey);
  if (!suffixed) {
    log('info', 'settings', `migrated shared-serial device identity: ${bareKey} -> ${suffixedKey}`);
    return devices.map((d) => (d === bare ? { ...d, deviceKey: suffixedKey } : d));
  }
  const [winner, loser] =
    bare.pairedAt !== undefined && suffixed.pairedAt === undefined
      ? [bare, suffixed]
      : [suffixed, bare];
  const mdnsServiceName =
    winner.mdnsServiceName === MDNS_SERVICE_NAME ? loser.mdnsServiceName : winner.mdnsServiceName;
  const merged = { ...loser, ...winner, deviceKey: suffixedKey, mdnsServiceName };
  log(
    'warn',
    'settings',
    `merged two identities for one unit: kept serial ${winner.dockSerial}, dropped ${loser.dockSerial} (${suffixedKey})`,
  );
  return devices.filter((d) => d !== bare).map((d) => (d === suffixed ? merged : d));
}

/** Reads and parses the settings file. Returns {} on any error (missing
 *  file, invalid JSON, not an object) — never throws, so a corrupt/missing
 *  file can't block startup. */
export async function loadSettings(dataRoot: string = defaultDataRoot()): Promise<Settings> {
  try {
    const bytes = await tjs.readFile(settingsPath(dataRoot));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return parsed;
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') {
      log('warn', 'settings', `loadSettings failed: ${(e as Error).message}`);
    }
    return {};
  }
}

/** Writes `data` to the settings file, atomically (tmp file + rename). */
/** Atomic write + rename. Resolves false (after logging) on failure; never throws. */
export async function saveSettings(
  data: Settings,
  dataRoot: string = defaultDataRoot(),
): Promise<boolean> {
  const target = settingsPath(dataRoot);
  const tmp = `${target}.tmp-${tjs.pid}-${tmpCounter++}`;
  try {
    await tjs.makeDir(dataRoot, { recursive: true });
    await tjs.writeFile(tmp, JSON.stringify(data, null, 2));
    await tjs.rename(tmp, target);
    return true;
  } catch (e) {
    log('error', 'settings', `saveSettings failed: ${(e as Error).message}`);
    try {
      await tjs.remove(tmp);
    } catch {}
    return false;
  }
}

/** A dock's persisted strip options (settings.json), or undefined when it keeps the
 *  defaults — so the caller can skip a redundant worker message. */
export function touchStripOptionsOf(entry: DeviceIdentitySettings): TouchStripOptions | undefined {
  if (entry.touchStripZoneFit === undefined && entry.touchStripUpload === undefined) {
    return undefined;
  }
  return {
    zoneFit: entry.touchStripZoneFit ?? DEFAULT_TOUCH_STRIP_OPTIONS.zoneFit,
    upload: entry.touchStripUpload ?? DEFAULT_TOUCH_STRIP_OPTIONS.upload,
  };
}
