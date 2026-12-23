// Per-dock views over the pairing status: the top-level fields are dock 0, `docks` has the rest.
import type {
  DockUi,
  PairingDockStatus,
  PairingProbe,
  PairingRouteStatus,
} from '../../ui-types.js';

/** `s` with the top-level route fields replaced by dock `i`'s; a dock with no row has no route. */
export function forDock(s: PairingRouteStatus, i: number): PairingRouteStatus {
  if (i === 0) return s;
  const d: Partial<PairingDockStatus> = s.docks.find((x) => x.dock === i) ?? {};
  return {
    ...s,
    route: d.route ?? 'none',
    relayIp: d.relayIp ?? null,
    relayVersion: d.relayVersion ?? null,
    versionMismatch: d.versionMismatch ?? false,
    announcedAt: d.announcedAt ?? null,
    relay: d.relay ?? null,
    paired: d.paired ?? false,
  };
}

/** The port the Stream Deck app (and the relay's `--target-port`) uses for dock `i`. */
export function dockPort(docks: readonly DockUi[], i: number, probe: PairingProbe | null): number {
  // The CORA stride is 2 ports per dock; only reached for a saved dock that is not connected.
  return docks.find((d) => d.index === i)?.primaryPort ?? (probe?.coraPort ?? 5343) + 2 * i;
}

/** Model name of dock `i`; a saved dock that is unplugged has none. */
export function deckName(docks: readonly DockUi[], i: number): string {
  return docks.find((d) => d.index === i)?.modelName ?? `Deck ${i + 1}`;
}

/** The dock that runs the WSL relay (WSL has one IP, so only one dock), or null. */
export function wslOwner(s: PairingRouteStatus | null): number | null {
  if (s === null || !s.supported) return null;
  if (s.route === 'wsl') return 0;
  return s.docks.find((d) => d.route === 'wsl')?.dock ?? null;
}
