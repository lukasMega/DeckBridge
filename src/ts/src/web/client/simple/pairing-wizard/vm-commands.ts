// Copy-paste commands for the OrbStack route. The Linux steps live in a script DeckBridge serves
// (web/server/relay-script.ts), so the pasted line stays short. Pure, so the strings are tested.
import type { PairingProbe } from '../../ui-types.js';

/** One machine per dock: each gets its own IP, and the app dials 5343 on it. Dock 0 keeps the old name. */
export const orbstackMachine = (dock: number): string =>
  dock === 0 ? 'deckbridge-relay' : `deckbridge-relay-${dock}`;

export interface OrbstackCommands {
  create: string;
  run: string;
  ip: string;
}

/** `install` is the server's token-carrying `curl "<url>" | sh`; it holds no single quote, so it
 *  nests in `sh -c '…'`. `null` while the probe or the command is missing, or without a LAN IP. */
export function orbstackCommands(
  probe: PairingProbe | null,
  install: string | null,
  dock = 0,
): OrbstackCommands | null {
  if (probe?.mac == null || probe.lanIp === '' || install === null) return null;
  const machine = orbstackMachine(dock);
  return {
    create: `orb create ubuntu:noble ${machine}`,
    run: `orb -m ${machine} sh -c '${install}'`,
    ip: `orb -m ${machine} hostname -I`,
  };
}
