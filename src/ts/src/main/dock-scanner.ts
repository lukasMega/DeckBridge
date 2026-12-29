// DockScanner: docks 1..N, one per physical HID interface (claimed
// by hidPath, so two units of the SAME model each get their own), drawn from a
// pool of free dock indices and kept in DriverManager's dock map. `deps` are
// closures over DriverManager's mutable state — always current, and no runtime
// import cycle.
import { log } from '../shared/logger.js';
import { closeDriver, type WorkerHidDriver } from '../worker/hid-worker-host.js';
import type { DeviceModel } from '../devices/driver.js';
import { HID_POLL_INTERVAL_MS, MAX_DOCKS, MDNS_SERVICE_NAME } from '../shared/types.js';
import { DEVICE_MODELS } from '../devices/registry.js';
import { dockSlot } from './dock-status.js';
import { Dock } from './dock.js';
import { begin, settleAll } from './settle.js';
import { deviceKeyFor, sharedSerialModelId } from '../infra/device-identity.js';
import type { DockScannerDeps, PrimaryUnit } from './dock-scanner-deps.js';

/** The USB unit behind a scanned dock: its claimed path, and the worker (log-level pushes). */
interface ScannedUnit {
  hidPath: string;
  driver: WorkerHidDriver;
  /** Device key that survives a replug; null when the unit reports no serial. */
  key: string | null;
}

// Index 0 is the primary dock, so scanned docks draw from 1..maxDocks-1 — an empty pool
// (maxDocks 1, the default) is what makes single-deck mode dock nothing.
const freshIndexPool = (maxDocks: number, reserved: ReadonlySet<number> = new Set()) =>
  Array.from({ length: Math.max(0, maxDocks - 1) }, (_, k) => k + 1).filter(
    (i) => !reserved.has(i),
  );

export class DockScanner {
  private readonly deps: DockScannerDeps;

  /** By dock index; the Dock itself lives in deps.docks. */
  private readonly units = new Map<number, ScannedUnit>();
  /** Total docks allowed, primary included. 1 (the default) = single deck: no
   *  scan pool, and the scan timer never runs. Raised by setMaxDocks(). */
  private maxDocks = 1;
  private freeIndices: number[] = freshIndexPool(1);
  /** Indices owned by something other than a USB unit (the browser deck's dock). */
  private readonly reserved = new Set<number>();
  private scanTimer: ReturnType<typeof setInterval> | null = null;
  /** app.ts asked for scanning; whether it actually runs also depends on maxDocks. */
  private scanWanted = false;
  private scanInFlight = false;
  private createInFlight = false;
  /** Bumped by stopScannedDocks(): a creation that resumes under an older value is
   *  stale and closes what it opened instead of registering it. */
  private generation = 0;
  private creating: Promise<void> | null = null;
  /** Paired docks whose unit dropped, by index → device key. The app does not come back to
   *  a network dock that closed, so the CORA pair stays up.
   *  ponytail: held until restart or multi-deck off; add a timeout if a slot must be reused. */
  private readonly held = new Map<number, string>();
  /** Paths whose failed open was already warned about, so retries stay quiet. */
  private readonly openFailed = new Set<string>();

  constructor(deps: DockScannerDeps) {
    this.deps = deps;
  }

  /** Ask for polling of extra devices to expose as their own docks. Idempotent,
   *  and deferred: nothing is scanned until multi-deck is enabled
   *  (setMaxDocks > 1), so startup order between the two calls is free. Scanned docks
   *  are created only after the primary connects (see scanForDocks) so the primary
   *  probe claims its device first. */
  startScan(): void {
    this.scanWanted = true;
    this.syncTimer();
  }

  stopScan(): void {
    this.scanWanted = false;
    this.syncTimer();
  }

  /** Raise/lower the dock cap (WebUI multi-deck toggle, via DriverManager).
   *  Dropping back to a single deck tears down every scanned dock — leaving one
   *  live would keep an mDNS advert and a CORA port pair up with no UI to
   *  remove them. */
  async setMaxDocks(maxDocks: number): Promise<void> {
    const next = Math.min(Math.max(1, Math.trunc(maxDocks)), MAX_DOCKS);
    if (next === this.maxDocks) return;
    this.maxDocks = next;
    if (next <= 1) {
      // Teardown BEFORE the timer sync, so no tick can race an in-flight create.
      await this.stopScannedDocks();
    } else {
      const taken = new Set(this.dockedIndices());
      this.freeIndices = freshIndexPool(next, this.reserved).filter((i) => !taken.has(i));
    }
    this.syncTimer();
    log('info', 'coord', `dock cap: ${next}`);
  }

  /** Keep scanned docks off `index` (a dock registered from outside). Throws if a USB unit
   *  already holds it. */
  reserveIndex(index: number): void {
    if (this.units.has(index) || this.held.has(index))
      throw new Error(`dock index ${index} is held by a USB unit`);
    this.reserved.add(index);
    this.freeIndices = this.freeIndices.filter((i) => i !== index);
  }

  unreserveIndex(index: number): void {
    if (!this.reserved.delete(index)) return;
    const free = !this.dockedIndices().includes(index);
    if (index < this.maxDocks && index > 0 && free) this.releaseIndex(index);
  }

  /** The timer runs only when app.ts wants scanning AND a second dock is allowed
   *  — single-deck mode must not enumerate USB every tick, which is the whole
   *  point of the default. */
  private syncTimer(): void {
    const shouldRun = this.scanWanted && this.maxDocks > 1 && !this.deps.getShuttingDown();
    if (shouldRun === (this.scanTimer !== null)) return;
    if (!shouldRun) {
      if (this.scanTimer !== null) clearInterval(this.scanTimer);
      this.scanTimer = null;
      return;
    }
    this.scanTimer = setInterval(() => {
      this.scanForDocks().catch((e: unknown) =>
        log('error', 'coord', `scanForDocks failed: ${(e as Error).message}`),
      );
    }, HID_POLL_INTERVAL_MS);
  }

  /** Test-only seam: run one extra-device scan pass synchronously-awaitable,
   *  without the setInterval timer. Mirrors the __set* seam style. */
  async scanOnce(): Promise<void> {
    await this.scanForDocks();
  }

  private canScan(): boolean {
    return (
      this.maxDocks > 1 &&
      !this.deps.getShuttingDown() &&
      this.deps.getDriverMode() === 'real' &&
      !this.deps.isProbeInFlight() &&
      !!this.deps.coraDockFactory &&
      !this.createInFlight &&
      (this.deps.getRealDriver() !== null || this.held.size > 0)
    );
  }

  private async scanForDocks(): Promise<void> {
    if (this.scanInFlight) return;
    if (!this.canScan()) return;
    this.scanInFlight = true;
    try {
      const enumerateMs = await this.deps.discovery.scan();
      log('debug', 'coord', `worker enumerate took ${enumerateMs}ms`);

      // State can change while the worker is blocked inside native discovery.
      if (!this.canScan()) return;
      const currentRealDriver = this.deps.getRealDriver();

      this.deps.onScanned();
      // Full pool still scans (above): the picker must see a third deck to offer it.
      const full = this.freeIndices.length === 0;
      if (full && this.held.size === 0) return;
      // With a full pool or no primary, only reattach a held dock's unit.
      const pick = this.pickUnclaimedPath(currentRealDriver, full || !currentRealDriver);
      if (!pick) return;
      this.createInFlight = true;
      try {
        this.creating = this.createDock(pick.model, pick.hidPath, this.generation);
        await this.creating;
      } finally {
        this.creating = null;
        this.createInFlight = false;
      }
    } finally {
      this.scanInFlight = false;
    }
  }

  /** The lowest-sorted unclaimed HID path (claimed = the primary's own interface plus
   *  every live extra's) — the next physical unit to dock. Lowest wins so scan ticks are
   *  deterministic; exactly one dock opens per tick. If the primary has no known path
   *  (open still in flight), its unit is indistinguishable from a duplicate, so skip
   *  that whole model rather than risk double-opening it. */
  private pickUnclaimedPath(
    realDriver: PrimaryUnit | null,
    heldOnly: boolean,
  ): { model: DeviceModel; hidPath: string } | null {
    const primaryPath = realDriver?.hidPath;
    const claimed = new Set<string>([...this.units.values()].map((u) => u.hidPath));
    if (primaryPath) claimed.add(primaryPath);
    const skipModelId = primaryPath || !realDriver ? null : realDriver.model.id;

    let pick: { model: DeviceModel; hidPath: string } | null = null;
    // Pure snapshot filtering. Native discovery already completed inside the
    // dedicated worker, so this loop cannot stall CORA or WebUI timers.
    const t0 = Date.now();
    let seen = 0;
    for (const model of DEVICE_MODELS) {
      if (model.id === skipModelId) continue;
      for (const path of this.deps.discovery.paths(model)) {
        seen++;
        if (claimed.has(path) || !this.wanted(model, path, heldOnly)) continue;
        if (!pick || path < pick.hidPath) pick = { model, hidPath: path };
      }
    }
    log('debug', 'coord', `enumerate took ${Date.now() - t0}ms, ${seen} device interface(s)`);
    return pick;
  }

  /** Allowed by the deck choice; with `heldOnly`, also the unit of a held dock. */
  private wanted(model: DeviceModel, hidPath: string, heldOnly: boolean): boolean {
    if (!this.deps.isUnitAllowed(model, hidPath)) return false;
    return !heldOnly || this.heldIndex(model, hidPath) !== null;
  }

  /** Teardown (or shutdown, or a mode switch) since `generation` was captured. */
  private stale(generation: number): boolean {
    return (
      generation !== this.generation ||
      this.deps.getShuttingDown() ||
      this.deps.getDriverMode() !== 'real'
    );
  }

  private async createDock(
    registryModel: DeviceModel,
    hidPath: string,
    generation: number,
  ): Promise<void> {
    const factory = this.deps.coraDockFactory;
    if (!factory) return; // narrowing — scanForDocks already guarded this

    // Device tuning applies to scanned docks exactly as it does to the primary: the
    // effective model drives CORA geometry/input mapping/splash here, and the
    // raw override travels to the worker, which re-derives it from its own
    // registry copy (so no override can select a different driver).
    const { model, override } = this.deps.effectiveModelFor(registryModel);

    // Reuse a worker from a prior failed open (SIGBUS-safe pattern, see
    // worker-pool.ts) or spawn a fresh one. Clear any stale
    // listeners a prior owner (primary probe, or an aborted dock) left on a
    // reused worker — Dock.attach() wires its own after a good open.
    const { driver, fresh } = this.deps.pool.acquire(model, override);
    if (!fresh) driver.removeAllListeners();

    if (!(await this.openUnit(driver, model, hidPath, generation))) return;

    if (this.reattach(model, hidPath, driver)) return;

    // Re-check after the open() await: setMaxDocks(1) during it already ran
    // stopScannedDocks(), so inserting this session now would orphan a dock
    // the user just switched off. Mirrors the post-snapshot scanTarget re-check.
    const index = this.maxDocks > 1 ? this.allocIndex() : null;
    if (index === null) {
      log('warn', 'coord', `no free dock index (cap ${this.maxDocks}) — closing ${model.id}`);
      await closeDriver(driver);
      return;
    }

    // The stable USB-serial key (VID:PID:serial); the targeted hidPath is always
    // known here (we picked a specific unit), and its serial disambiguates two
    // same-model units. v1 models share a hardcoded serial across every unit (see
    // deviceKeyFor JSDoc) — append the model id so two different v1 decks don't
    // collapse into one identity.
    const serial = this.deps.discovery.serial(hidPath);
    const usb = this.deps.discovery.info(hidPath);
    const deviceKey = deviceKeyFor(hidPath, serial, sharedSerialModelId(model));
    const deviceIdentity = this.deps.settings.getOrCreateIdentity(
      deviceKey,
      `${MDNS_SERVICE_NAME} (${model.name})`,
    );
    const identity = dockSlot(index, deviceIdentity);
    const dock = new Dock({
      index,
      cora: factory(identity),
      ports: { primary: identity.primaryPort, child: identity.childPort },
      settings: this.deps.settings,
      identity,
      model,
      deviceInfo: {
        serial: driver.deviceSerial ?? serial ?? undefined,
        firmware: driver.deviceFirmware,
        deviceType: driver.deviceType,
        ...(usb
          ? {
              usb: {
                vendorId: usb.vendorId,
                productId: usb.productId,
                usagePage: usb.usagePage,
                usage: usb.usage,
                interfaceNumber: usb.interfaceNumber,
                manufacturer: usb.manufacturer,
                product: usb.product,
              },
            }
          : {}),
      },
      getShuttingDown: this.deps.getShuttingDown,
      hooks: {
        ...this.deps.dockHooks(index),
        disconnect: () => {
          void this.onUnitLost(index);
        },
      },
    });
    this.units.set(index, { hidPath, driver, key: serial === null ? null : deviceKey });
    this.deps.docks.set(index, dock);

    try {
      await dock.start(driver);
      log(
        'info',
        'coord',
        `dock up: ${model.name} idx=${index} ports=${identity.primaryPort}/${identity.childPort}`,
      );
      this.deps.onChanged();
      this.deps.onDockConnected?.(index, deviceKey);
    } catch (e) {
      // Almost always a bind error — another DeckBridge / Elgato dock owns the
      // port (already logged with the port numbers by CoraDock.startWithRetry,
      // via dock.start()'s single-attempt call). Stop the dock and close this
      // freshly-opened worker (fine, it's not the churny unopenable-device
      // case), then free the index for a retry. A teardown mid-start is not an error.
      if (!this.stale(generation)) {
        log(
          'error',
          'coord',
          `dock ${model.id} idx=${index} start failed: ${(e as Error).message}`,
        );
      }
      this.forget(index);
      await dock.stop().catch((err: unknown) => {
        log('warn', 'coord', `dock ${index} stop failed: ${(err as Error).message}`);
      });
      await closeDriver(driver);
    }
  }

  private logOpenFailure(modelId: string, hidPath: string, e: Error): void {
    const level = this.openFailed.has(hidPath) ? 'debug' : 'warn';
    this.openFailed.add(hidPath);
    log(level, 'coord', `${modelId} extra open failed: ${e.message}`);
  }

  /** Open the worker on `hidPath`. False when there is nothing to dock: the worker was
   *  parked for a retry, or closed because a teardown overtook the open. */
  private async openUnit(
    driver: WorkerHidDriver,
    model: DeviceModel,
    hidPath: string,
    generation: number,
  ): Promise<boolean> {
    try {
      await driver.open(hidPath);
      this.openFailed.delete(hidPath);
    } catch (e) {
      // Torn down meanwhile: the pool may already be closed, so close, don't park.
      if (this.stale(generation)) {
        await closeDriver(driver);
        return false;
      }
      // Present but unopenable — park the worker alive (do NOT terminate) and
      // let a later scan retry open() on the same instance.
      this.logOpenFailure(model.id, hidPath, e as Error);
      this.deps.pool.park(model.id, driver);
      return false;
    }

    if (this.stale(generation)) {
      await closeDriver(driver);
      return false;
    }
    return true;
  }

  private heldIndex(model: DeviceModel, hidPath: string): number | null {
    const serial = this.deps.discovery.serial(hidPath);
    const key = deviceKeyFor(hidPath, serial, sharedSerialModelId(model));
    return [...this.held].find(([, held]) => held === key)?.[0] ?? null;
  }

  /** Held devices belong to their original dock, never the primary probe. */
  isHeld(model: DeviceModel, hidPath: string): boolean {
    return this.heldIndex(model, hidPath) !== null;
  }

  /** Give a replugged unit back to the dock that waited for it. */
  private reattach(model: DeviceModel, hidPath: string, driver: WorkerHidDriver): boolean {
    const index = this.heldIndex(model, hidPath);
    const dock = index === null ? undefined : this.deps.docks.get(index);
    if (index === null || !dock) return false;
    const key = this.held.get(index) ?? null;
    this.units.set(index, { hidPath, driver, key });
    this.held.delete(index);
    dock.attach(driver);
    log('info', 'coord', `dock back: ${model.name} idx=${index}`);
    this.deps.onChanged();
    // Like a primary replug: lets the auto-restart bring back an app that left (locked Mac).
    if (key !== null) this.deps.onDockConnected?.(index, key);
    return true;
  }

  /** The physical unit went away: wait for it if the app knows the dock, else tear down.
   *  The app detaches while the computer is locked or asleep, so "paired before" counts. */
  private async onUnitLost(index: number): Promise<void> {
    const dock = this.deps.docks.get(index);
    const unit = this.units.get(index);
    if (!dock || !unit) return;
    // Same as the primary: without a re-init a replugged unit can stay invisible.
    this.deps.discovery.requestReset();
    if (unit.key === null || !(dock.cora.childHasClient || dock.pairedBefore()))
      return this.teardownDock(index);
    this.held.set(index, unit.key);
    this.units.delete(index);
    dock.detach();
    log('info', 'coord', `dock waiting: ${unit.hidPath} idx=${index}`);
    this.deps.onChanged();
    await closeDriver(unit.driver);
  }

  private dockedIndices(): number[] {
    return [...this.units.keys(), ...this.held.keys()];
  }

  /** Stop a dock and free its index so a new unit can reuse it. */
  private async teardownDock(index: number): Promise<void> {
    const dock = this.deps.docks.get(index);
    const unit = this.units.get(index);
    if (!dock || !this.dockedIndices().includes(index)) return;
    this.forget(index);
    await dock.stop().catch((err: unknown) => {
      log('warn', 'coord', `dock ${index} stop failed: ${(err as Error).message}`);
    });
    log('info', 'coord', `dock down: ${unit?.hidPath ?? 'held unit'} idx=${index}`);
    this.deps.onChanged();
  }

  /** Drop a scanned dock from the map and free its index (the caller stops it). */
  private forget(index: number): void {
    this.units.delete(index);
    this.held.delete(index);
    this.deps.docks.delete(index);
    this.releaseIndex(index);
  }

  /** Tear down every scanned dock and reset the index pool. Used by switchMode and
   *  by app.ts on shutdown. */
  async stopScannedDocks(): Promise<void> {
    this.generation++;
    const pending = this.creating;
    const indices = this.dockedIndices();
    const docks = indices.flatMap((i) => this.deps.docks.get(i) ?? []);
    for (const index of indices) this.deps.docks.delete(index);
    this.units.clear();
    this.held.clear();
    this.freeIndices = freshIndexPool(this.maxDocks, this.reserved);
    // Every dock starts closing now; a hung one must not delay its siblings.
    const stops = docks.map((dock) => begin(() => dock.stop()));
    try {
      await settleAll('scanned docks stop', [
        ...stops,
        // A creation that was mid-open/start closes its own driver once it sees the bump.
        begin(async () => {
          await pending?.catch(() => undefined);
        }),
      ]);
    } finally {
      this.deps.onChanged();
    }
  }

  /** Tear down the scanned docks running `modelId` ('' = all) so the next scan
   *  tick re-creates them with the new device tuning. */
  async reloadDeviceTuning(modelId: string): Promise<void> {
    // Snapshot first: teardownDock deletes from the map we're walking.
    // Held docks too: a reattach reuses the dock, so it must be rebuilt with the new model.
    for (const index of this.dockedIndices()) {
      const id = this.deps.docks.get(index)?.model.id;
      if (modelId && id !== modelId) continue;
      await this.teardownDock(index);
    }
  }

  /** HID paths held by scanned docks, so the primary probe never re-opens one. */
  claimedPaths(): string[] {
    return [...this.units.values()].map((u) => u.hidPath);
  }

  /** Tear down scanned docks whose device key `drop` rejects (the user unticked them). */
  async dropWhere(drop: (deviceKey: string) => boolean): Promise<void> {
    for (const index of this.dockedIndices()) {
      const key = this.deps.docks.get(index)?.identity?.deviceKey;
      if (key !== undefined && drop(key)) await this.teardownDock(index);
    }
  }

  /** Push a runtime log-level change to every scanned dock's USB worker. */
  setLogLevel(level: string): void {
    for (const { driver } of this.units.values()) driver.setLogLevel(level);
  }

  /** Lowest free dock index (1..MAX_DOCKS-1), or null if exhausted. */
  private allocIndex(): number | null {
    if (this.freeIndices.length === 0) return null;
    this.freeIndices.sort((a, b) => a - b);
    return this.freeIndices.shift() ?? null;
  }

  private releaseIndex(index: number): void {
    if (!this.freeIndices.includes(index)) this.freeIndices.push(index);
  }
}
