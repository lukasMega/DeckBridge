// Admin side of the pairing route (issue #257). The state machine lives in infra/ and is
// attached by main/pairing-route-wiring.ts; this class only caches the probe and broadcasts.
import type {
  PairingProbe,
  PairingRoute,
  PairingRouteStatus,
  RelayCommandKind,
} from '../contract-pairing-route.js';
import type { ControllerHost } from './types.js';

export interface PairingRoutePort {
  status(): PairingRouteStatus;
  setRoute(r: PairingRoute, dock: number): Promise<PairingRouteStatus>;
  dismiss(): PairingRouteStatus;
  probe(): Promise<PairingProbe>;
  /** The paste-ready install command; null when no script route is on or DeckBridge has no LAN IP. */
  command(kind: RelayCommandKind, dock: number): Promise<string | null>;
}

const UNSUPPORTED: PairingRouteStatus = {
  supported: false,
  route: 'none',
  elgatoVersion: null,
  relayIp: null,
  relayVersion: null,
  versionMismatch: false,
  announcedAt: null,
  relay: null,
  paired: false,
  wizardDismissed: false,
  docks: [],
};

const NO_PROBE: PairingProbe = {
  platform: 'other',
  lanIp: '',
  coraPort: 0,
  webuiPort: 0,
  relayScriptPort: 0,
  lanReachable: false,
  wsl: null,
  mac: null,
};

/** A probe spawns processes; the wizard asks on every open and every step. */
const PROBE_TTL_MS = 30_000;

export class PairingRouteController {
  private port: PairingRoutePort | null = null;
  private cached: { at: number; value: Promise<PairingProbe> } | null = null;

  constructor(private readonly host: ControllerHost) {}

  attach(port: PairingRoutePort): void {
    this.port = port;
  }

  status(): PairingRouteStatus {
    return this.port?.status() ?? { ...UNSUPPORTED };
  }

  /** Every status change goes to the browsers. */
  publish(status: PairingRouteStatus): void {
    this.host.broadcast('pairingRoute', status);
  }

  setRoute(r: PairingRoute, dock = 0): Promise<PairingRouteStatus> {
    return this.port?.setRoute(r, dock) ?? Promise.resolve(this.status());
  }

  dismiss(): PairingRouteStatus {
    return this.port?.dismiss() ?? this.status();
  }

  command(kind: RelayCommandKind, dock = 0): Promise<string | null> {
    return this.port?.command(kind, dock) ?? Promise.resolve(null);
  }

  /** Concurrent callers share one in-flight probe; `fresh` skips the cache ("Check again"). */
  probe(fresh = false): Promise<PairingProbe> {
    const port = this.port;
    if (port === null) return Promise.resolve({ ...NO_PROBE });
    const now = Date.now();
    if (!fresh && this.cached !== null && now - this.cached.at < PROBE_TTL_MS) {
      return this.cached.value;
    }
    const value = port.probe();
    this.cached = { at: now, value };
    return value;
  }
}
