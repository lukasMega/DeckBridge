// Load/import guards for settings.json sections, split from settings.ts to keep it under the line limit.
import type {
  DockRoute,
  ExtensionGrant,
  PairingRouteSettings,
  Settings,
  WslRelaySettings,
} from './settings-store.js';
import { isModelOverridesRecord, validateModelOverride } from '../devices/model-overrides.js';
import { findModelById } from '../devices/registry.js';
import type { DeviceModelOverride } from '../devices/driver.js';
import { log } from '../shared/logger.js';
import { MAX_DOCKS } from '../shared/types.js';
import { isIPv4 } from './wsl-relay-parse.js';
import {
  DEFAULT_BROWSER_DECK_PROFILE,
  isBrowserDeckProfile,
} from '../devices/virtual/browser-deck-profiles.js';

/** Validate a persisted/imported `modelOverrides` map, dropping (with a warn)
 *  every entry that names an unknown model or fails validateModelOverride. Runs
 *  on BOTH disk load and raw-JSON import, same as isDeviceIdentitySettings — an
 *  invalid override must never poison runtime state, and a bad keyMap can make a
 *  device look dead. */
export function sanitizeModelOverrides(raw: unknown): Record<string, DeviceModelOverride> {
  if (raw === undefined) return {};
  if (!isModelOverridesRecord(raw)) {
    log('warn', 'settings', 'modelOverrides: not an object map — ignoring');
    return {};
  }
  const out: Record<string, DeviceModelOverride> = {};
  for (const [modelId, override] of Object.entries(raw)) {
    const model = findModelById(modelId);
    if (!model) {
      log('warn', 'settings', `modelOverrides['${modelId}']: unknown model id — dropped`);
      continue;
    }
    const result = validateModelOverride(override, model);
    if (!result.ok) {
      log(
        'warn',
        'settings',
        `modelOverrides['${modelId}']: dropped — ${result.errors.join('; ')}`,
      );
      continue;
    }
    out[modelId] = result.value;
  }
  return out;
}

/** A saved `virtualDeck` section, or undefined when absent/malformed; an unknown profile falls back. */
export function sanitizeVirtualDeck(
  v: Settings['virtualDeck'],
): { enabled: boolean; profile: string } | undefined {
  if (!v || typeof v.enabled !== 'boolean') return undefined;
  const profile = isBrowserDeckProfile(v.profile) ? v.profile : DEFAULT_BROWSER_DECK_PROFILE;
  return { enabled: v.enabled, profile };
}

/** Grace-period bounds for elgatoAutoRestartDelayS (see
 *  .claude/plans/2026-09-27_auto-restart-elgato-app.md §4.2). */
const ELGATO_AUTO_RESTART_DELAY_S_MIN = 3;
const ELGATO_AUTO_RESTART_DELAY_S_MAX = 120;
export const ELGATO_AUTO_RESTART_DELAY_S_DEFAULT = 10;

/** Clamp a persisted/incoming grace-period value into the accepted range. */
export function clampAutoRestartDelayS(delayS: number): number {
  return Math.min(
    ELGATO_AUTO_RESTART_DELAY_S_MAX,
    Math.max(ELGATO_AUTO_RESTART_DELAY_S_MIN, delayS),
  );
}

/** A saved `verifyDismissed` list: registry model ids only, deduped. */
export function sanitizeVerifyDismissed(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const ids = v.filter((id): id is string => typeof id === 'string' && findModelById(id) !== null);
  return [...new Set(ids)];
}

/** A saved `activeDecks` list: non-empty strings, deduped, at most `max` (the free-tier cap). */
export function sanitizeActiveDecks(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  const keys = v.filter((k): k is string => typeof k === 'string' && k !== '' && k.length <= 256);
  return [...new Set(keys)].slice(0, max);
}

/** Extension folder names: the same shape the extensions controller accepts. */
export const EXTENSION_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

const EXTENSION_DIGEST = /^[0-9a-f]{64}$/;
// Event names are checked for shape only: the controller knows the real list (infra can't import extension/api).
const EVENT_NAME = /^[a-z]{1,32}$/i;

/** Saved `extensions` grants: well-formed id, digest and events only. Anything else is dropped. */
export function sanitizeExtensionGrants(v: unknown): Record<string, ExtensionGrant> {
  const out: Record<string, ExtensionGrant> = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const [id, raw] of Object.entries(v)) {
    if (!EXTENSION_ID.test(id) || typeof raw !== 'object' || raw === null) continue;
    const { digest, events } = raw as { digest?: unknown; events?: unknown };
    if (typeof digest !== 'string' || !EXTENSION_DIGEST.test(digest)) continue;
    if (!Array.isArray(events)) continue;
    const names = [
      ...new Set(events.filter((e): e is string => typeof e === 'string' && EVENT_NAME.test(e))),
    ];
    out[id] = { digest, events: names };
  }
  return out;
}

/** Ids land in the daily ping, so keep them to a closed shape (infra can't import web/contract). */
const DOCS_TOPIC_ID = /^[a-z0-9-]{1,32}$/;

/** A saved `docsSeen` list: well-formed topic ids only, at most `max`. */
export function sanitizeDocsSeen(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((t): t is string => typeof t === 'string' && DOCS_TOPIC_ID.test(t)).slice(0, max);
}

/** Legacy `wslRelay` section, read only to migrate. A bad `lastIp` is dropped alone. */
function sanitizeWslRelay(v: unknown): WslRelaySettings | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const { enabled, lastIp } = v as { enabled?: unknown; lastIp?: unknown };
  if (typeof enabled !== 'boolean') return undefined;
  return typeof lastIp === 'string' && isIPv4(lastIp) ? { enabled, lastIp } : { enabled };
}

const PAIRING_ROUTES: readonly string[] = [
  'none',
  'downgrade',
  'wsl',
  'device',
  'container',
  'orbstack',
];
const isIp = (x: unknown): x is string => typeof x === 'string' && isIPv4(x);
const PAIRING_TOKEN = /^[0-9a-f]{32}$/;

function migrateWslRelay(legacy: unknown): PairingRouteSettings | undefined {
  const old = sanitizeWslRelay(legacy);
  if (!old) return undefined;
  const row: DockRoute = { route: old.enabled ? 'wsl' : 'none' };
  if (old.lastIp) row.wslLastIp = old.lastIp;
  return { docks: { '0': row } };
}

/** One dock row, or undefined when its route is unknown; bad fields are dropped alone. */
function sanitizeDockRoute(r: Record<string, unknown>): DockRoute | undefined {
  if (typeof r.route !== 'string' || !PAIRING_ROUTES.includes(r.route)) return undefined;
  return {
    route: r.route as DockRoute['route'],
    ...(isIp(r.wslLastIp) ? { wslLastIp: r.wslLastIp } : {}),
    ...(typeof r.token === 'string' && PAIRING_TOKEN.test(r.token) ? { token: r.token } : {}),
    ...(isIp(r.relayIp) ? { relayIp: r.relayIp } : {}),
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function sanitizeDocks(raw: unknown): Record<string, DockRoute> {
  const docks: Record<string, DockRoute> = {};
  if (raw === undefined) return docks;
  if (!isRecord(raw)) {
    log('warn', 'settings', 'pairingRoute.docks: not an object map — ignoring');
    return docks;
  }
  for (const [key, row] of Object.entries(raw)) {
    const i = Number(key);
    const clean =
      isRecord(row) && Number.isInteger(i) && String(i) === key && i >= 0 && i < MAX_DOCKS;
    const dock = clean ? sanitizeDockRoute(row) : undefined;
    if (dock) docks[key] = dock;
    else log('warn', 'settings', `pairingRoute.docks["${key}"]: invalid — dropped`);
  }
  return docks;
}

/** A saved `pairingRoute`, or undefined when absent/malformed; bad fields and dock rows are dropped
 *  alone. The old flat record (one route for the whole install) becomes dock 0. Without a record,
 *  a valid legacy `wslRelay` section migrates in. */
export function sanitizePairingRoute(
  v: unknown,
  legacy: unknown,
): PairingRouteSettings | undefined {
  if (v === undefined) return migrateWslRelay(legacy);
  if (!isRecord(v)) return undefined;
  const out: PairingRouteSettings = {};
  if (v.wizardDismissed === true) out.wizardDismissed = true;
  if ('route' in v) {
    const flat = sanitizeDockRoute(v);
    if (!flat) return undefined;
    out.docks = { '0': flat };
  } else {
    const docks = sanitizeDocks(v.docks);
    if (Object.keys(docks).length > 0) out.docks = docks;
  }
  return out;
}

/** The `pairingRoute` entry of a settings snapshot; omitted while it is still the default
 *  (no dismissal and every dock a bare `none`, so a kept token or WSL IP still persists). */
export function pairingRouteEntry(v: PairingRouteSettings): {
  pairingRoute?: PairingRouteSettings;
} {
  const idle = Object.values(v.docks ?? {}).every(
    (d) => d.route === 'none' && Object.keys(d).length === 1,
  );
  return v.wizardDismissed !== true && idle ? {} : { pairingRoute: v };
}

/** A copy of a settings `pairingRoute` (typed or parsed JSON, flat or per-dock) without any
 *  token; the same object when it holds none. */
export function stripPairingTokens<T extends { token?: unknown; docks?: Record<string, object> }>(
  v: T,
): T {
  const rows = Object.entries(v.docks ?? {}) as [string, { token?: unknown }][];
  if (v.token === undefined && !rows.some(([, d]) => d.token !== undefined)) return v;
  const out: T = { ...v };
  delete out.token;
  if (v.docks) {
    out.docks = Object.fromEntries(rows.map(([k, { token: _t, ...rest }]) => [k, rest]));
  }
  return out;
}
