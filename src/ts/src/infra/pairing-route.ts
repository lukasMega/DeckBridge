// State of the pairing route (issue #257): which workaround each dock uses against Stream
// Deck app 7.6.1+ refusing a dock at its own IP. Pure over injected deps so the sequencing
// (persist, WSL relay, mDNS) is tested with fakes; main/pairing-route-wiring.ts builds the real one.
import type {
  PairingDockStatus,
  PairingRoute,
  PairingRouteStatus,
  RelayEventBody,
  RelayProgress,
} from '../web/contract-pairing-route.js';
import type { WslRelayStatus } from '../web/contract-wsl-relay.js';
import type { DockRoute, PairingRouteSettings } from './settings-store.js';

/** Routes where a relay dials DeckBridge, so mDNS must not hand the app DeckBridge's own IP. */
export function isRelayRoute(r: PairingRoute): boolean {
  return r === 'wsl' || r === 'device' || r === 'container' || r === 'orbstack';
}

/** Routes whose relay the install script starts and reports on. */
export function isScriptRoute(r: PairingRoute): boolean {
  return r === 'device' || r === 'orbstack' || r === 'container';
}

/** A silent relay is shown as offline (the script heartbeats every 30 s) and a stalled install as
 *  failed, so the wizard never spins forever on a dead device. */
export const RUNNING_STALE_MS = 90_000;
export const INSTALL_STALE_MS = 120_000;

export type RelayEvent = Omit<RelayEventBody, 't'>;

/** A dock without a saved row has route 'none'. */
export function dockRoute(s: PairingRouteSettings, i: number): DockRoute {
  return s.docks?.[String(i)] ?? { route: 'none' };
}

/** A copy of `s` with dock `i`'s row replaced; a bare `none` row is removed. */
export function withDockRoute(
  s: PairingRouteSettings,
  i: number,
  r: DockRoute,
): PairingRouteSettings {
  const docks = { ...s.docks };
  if (r.route === 'none' && Object.keys(r).length === 1) delete docks[String(i)];
  else docks[String(i)] = r;
  return { ...s, docks };
}

/** The dock that owns the WSL relay (one WSL IP serves one dock), if any. */
export function wslDock(s: PairingRouteSettings): number | null {
  const owners = Object.keys(s.docks ?? {})
    .map(Number)
    .filter((i) => dockRoute(s, i).route === 'wsl');
  return owners.length === 0 ? null : Math.min(...owners);
}

export interface PairingRouteDeps {
  /** False where no route can work (Linux): nothing is spawned or read. */
  supported: boolean;
  /** DeckBridge's version (`__VERSION__`). */
  version: string;
  settings: {
    readonly pairingRoute: PairingRouteSettings;
    setPairingRoute(v: PairingRouteSettings): void;
  };
  wsl: {
    setEnabled(on: boolean): Promise<WslRelayStatus>;
    status(): WslRelayStatus;
  };
  applyMdns(relayOn: boolean): void;
  readElgatoVersion(): Promise<string | undefined>;
  /** The Stream Deck app holds a session through dock `dock`. */
  paired(dock: number): boolean;
  /** Indexes of the docks with a device attached. */
  dockIndexes(): number[];
  onStatus(s: PairingRouteStatus): void;
  /** 32 hex chars from a CSPRNG. */
  newToken(): string;
  now(): number;
}

/** Per-dock memory-only state; a restart starts from "no relay seen". */
interface DockSlot {
  relay: RelayProgress | null;
  staleTimer: ReturnType<typeof setTimeout> | null;
  /** Only to publish on a change; `status()` reads the live values. */
  lastPaired: boolean;
}

export class PairingRouteState {
  private elgatoVersion: string | null = null;
  private lastWslIp: string | null = null;
  private lastDocks: string | null = null;
  private readonly slots = new Map<number, DockSlot>();

  constructor(private readonly deps: PairingRouteDeps) {}

  private slot(i: number): DockSlot {
    let s = this.slots.get(i);
    if (s === undefined) {
      s = { relay: null, staleTimer: null, lastPaired: false };
      this.slots.set(i, s);
    }
    return s;
  }

  private route(i: number): DockRoute {
    return dockRoute(this.deps.settings.pairingRoute, i);
  }

  /** Docks with a device or a saved route (a saved route outlives an unplugged dock), sorted. */
  private dockList(): number[] {
    const saved = Object.keys(this.deps.settings.pairingRoute.docks ?? {}).map(Number);
    return [...new Set([...this.deps.dockIndexes(), ...saved])].toSorted((a, b) => a - b);
  }

  private wslOwner(): number | null {
    return wslDock(this.deps.settings.pairingRoute);
  }

  private dockFields(i: number): Omit<PairingDockStatus, 'dock'> {
    const { route, relayIp } = this.route(i);
    const relay = this.liveRelay(i);
    return {
      route,
      relayIp: route === 'wsl' ? this.deps.wsl.status().wslIp : (relayIp ?? relay?.ip ?? null),
      relayVersion: relay?.version ?? null,
      versionMismatch: relay !== null && relay.version !== this.deps.version.replace(/^v/, ''),
      announcedAt: relay?.at ?? null,
      relay,
      paired: this.deps.paired(i),
    };
  }

  private dockStatus(i: number): PairingDockStatus {
    return { dock: i, ...this.dockFields(i) };
  }

  status(): PairingRouteStatus {
    const { supported, settings } = this.deps;
    return {
      supported,
      ...this.dockFields(0),
      elgatoVersion: this.elgatoVersion,
      wizardDismissed: settings.pairingRoute.wizardDismissed === true,
      docks: this.dockList().map((i) => this.dockStatus(i)),
    };
  }

  /** `downgrade` (app 7.6.0) is install-wide, so it applies to every dock. */
  async setRoute(r: PairingRoute, dock = 0): Promise<PairingRouteStatus> {
    const { supported, settings, wsl } = this.deps;
    const targets = r === 'downgrade' ? [...new Set([...this.dockList(), dock])] : [dock];
    const changing = targets.filter((i) => this.route(i).route !== r);
    const wslOwner = this.wslOwner();
    // One WSL IP serves one dock: another dock's WSL route stays.
    const taken = r === 'wsl' && wslOwner !== null && wslOwner !== dock;
    if (!supported || changing.length === 0 || taken) return this.status();
    const wasWsl = changing.some((i) => this.route(i).route === 'wsl');
    settings.setPairingRoute(this.withRoute(settings.pairingRoute, changing, r));
    if (wasWsl) await wsl.setEnabled(false);
    // A newer setRoute ran during the await and owns the relay and mDNS now.
    if (this.route(dock).route !== r) return this.status();
    // Not awaited: the first enable can download for a while; progress arrives via onWslStatus.
    if (r === 'wsl') void wsl.setEnabled(true);
    this.deps.applyMdns(this.anyRelayActive());
    return this.publish();
  }

  /** `s` with docks `rows` switched to route `r`; their reporting relay is forgotten. */
  private withRoute(
    s: PairingRouteSettings,
    rows: number[],
    r: PairingRoute,
  ): PairingRouteSettings {
    let next = s;
    for (const i of rows) {
      const row: DockRoute = { ...dockRoute(next, i), route: r };
      // The reporting relay belongs to the old route.
      delete row.relayIp;
      this.resetRelay(i);
      // Kept across route changes: an autostarted relay keeps its URL.
      if (isScriptRoute(r)) row.token ??= this.deps.newToken();
      next = withDockRoute(next, i, row);
    }
    return next;
  }

  /** A `wsl` route where WSL can't run starts no relay, so DeckBridge must keep advertising. */
  private relayActive(r: PairingRoute): boolean {
    return isRelayRoute(r) && (r !== 'wsl' || this.deps.wsl.status().supported);
  }

  /** mDNS stays off while any dock has a relay route. */
  private anyRelayActive(): boolean {
    return this.dockList().some((i) => this.relayActive(this.route(i).route));
  }

  /** Tokens a script request may carry, one per dock with a script route. */
  scriptTokens(): { dock: number; token: string }[] {
    if (!this.deps.supported) return [];
    return this.dockList().flatMap((dock) => {
      const { route, token } = this.route(dock);
      return isScriptRoute(route) && token !== undefined ? [{ dock, token }] : [];
    });
  }

  /** `ip` is the socket peer, never a body field: the token only says who may report. */
  onRelayEvent(ev: RelayEvent, ip: string, dock: number): void {
    const { settings } = this.deps;
    if (!this.scriptTokens().some((t) => t.dock === dock)) return;
    const row = this.route(dock);
    this.slot(dock).relay = {
      stage: ev.stage,
      ip,
      platform: ev.platform,
      version: ev.version.replace(/^v/, ''),
      ...(ev.message === undefined ? {} : { message: ev.message }),
      at: this.deps.now(),
    };
    // OrbStack and container NAT their VM, so the peer is this Mac; the IP to add in the app is the VM's own.
    const nat = row.route === 'orbstack' || row.route === 'container';
    const addr = nat ? (ev.selfIp ?? ip) : ip;
    if (row.relayIp !== addr) {
      settings.setPairingRoute(
        withDockRoute(settings.pairingRoute, dock, { ...row, relayIp: addr }),
      );
    }
    this.armStaleTimer(dock);
    this.publish();
  }

  /** The stored state with staleness applied; no timer needed to read it. */
  private liveRelay(i: number): RelayProgress | null {
    const r = this.slots.get(i)?.relay ?? null;
    if (r === null) return null;
    const age = this.deps.now() - r.at;
    if (r.stage === 'running' && age >= RUNNING_STALE_MS) return { ...r, stage: 'offline' };
    const installing =
      r.stage === 'downloading' || r.stage === 'installing' || r.stage === 'starting';
    if (installing && age >= INSTALL_STALE_MS) {
      return { ...r, stage: 'failed', message: 'No progress' };
    }
    return r;
  }

  /** One republish at the expiry, so an open wizard flips without a poll. */
  private armStaleTimer(i: number): void {
    this.clearStaleTimer(i);
    const slot = this.slot(i);
    const r = slot.relay;
    if (r === null || r.stage === 'failed') return;
    const ttl = r.stage === 'running' ? RUNNING_STALE_MS : INSTALL_STALE_MS;
    slot.staleTimer = setTimeout(() => {
      slot.staleTimer = null;
      this.publish();
    }, ttl + 50);
  }

  private clearStaleTimer(i: number): void {
    const slot = this.slots.get(i);
    if (slot?.staleTimer != null) clearTimeout(slot.staleTimer);
    if (slot) slot.staleTimer = null;
  }

  private resetRelay(i: number): void {
    this.clearStaleTimer(i);
    const slot = this.slots.get(i);
    if (slot) slot.relay = null;
  }

  stop(): void {
    for (const i of this.slots.keys()) this.clearStaleTimer(i);
  }

  dismiss(): PairingRouteStatus {
    const { supported, settings } = this.deps;
    if (!supported || settings.pairingRoute.wizardDismissed === true) return this.status();
    settings.setPairingRoute({ ...settings.pairingRoute, wizardDismissed: true });
    return this.publish();
  }

  /** The persisted routes' mDNS side, separate so the wiring can apply it before the CORA
   *  servers advertise; `start()` repeats it harmlessly. */
  applyPersistedMdns(): void {
    if (this.deps.supported) this.deps.applyMdns(this.anyRelayActive());
  }

  async start(): Promise<void> {
    const { supported, settings, wsl } = this.deps;
    if (!supported) return;
    this.applyPersistedMdns();
    // A script route saved before tokens existed.
    let next = settings.pairingRoute;
    for (const i of this.dockList()) {
      const row = dockRoute(next, i);
      if (isScriptRoute(row.route) && row.token === undefined) {
        next = withDockRoute(next, i, { ...row, token: this.deps.newToken() });
      }
    }
    if (next !== settings.pairingRoute) settings.setPairingRoute(next);
    if (this.wslOwner() !== null) void wsl.setEnabled(true);
    this.syncSnapshot();
    // Last: a slow `powershell` must not delay the relay.
    this.elgatoVersion = (await this.readVersion()) ?? null;
    this.publish();
  }

  /** The relay IP follows the WSL IP, so every WSL status change is a route change too. */
  onWslStatus(s: WslRelayStatus): void {
    if (s.wslIp === this.lastWslIp) return;
    this.lastWslIp = s.wslIp;
    if (this.deps.supported && this.wslOwner() !== null) this.publish();
  }

  /** On driverManager 'changed'. */
  syncPaired(): void {
    if (!this.deps.supported) return;
    if (this.syncSnapshot()) this.publish();
  }

  /** Records each dock's `paired` and the dock list; true when either changed. */
  private syncSnapshot(): boolean {
    let changed = false;
    for (const i of this.dockList()) {
      const slot = this.slot(i);
      const now = this.deps.paired(i);
      if (now !== slot.lastPaired) {
        slot.lastPaired = now;
        changed = true;
      }
    }
    const docks = this.dockList().join();
    if (this.lastDocks !== null && docks !== this.lastDocks) changed = true;
    this.lastDocks = docks;
    return changed;
  }

  private async readVersion(): Promise<string | undefined> {
    try {
      return await this.deps.readElgatoVersion();
    } catch {
      return undefined;
    }
  }

  private publish(): PairingRouteStatus {
    const s = this.status();
    this.deps.onStatus(s);
    return s;
  }
}
