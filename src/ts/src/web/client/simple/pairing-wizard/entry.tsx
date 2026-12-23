// Ways into the pairing wizard: the pairing-stage button, the auto-open, the version banner
// link and the Settings row. All stay hidden unless the server reports the route as supported.
import { useEffect, useState } from 'preact/hooks';
import { Collapsible } from '../../components/Collapsible.js';
import { GhostButton } from '../../components/GhostButton.js';
import { patch, useStore } from '../../lib/store.js';
import { postJson } from '../../lib/ui-api.js';
import { Feedback, useAsyncAction } from '../../lib/ui-async.js';
import type { PairingRouteStatus, WslRelayStatus } from '../../ui-types.js';
import { ICON, Icon } from '../../components/Icon.js';
import { deckName, forDock } from './dock-status.js';
import { isAffected, shouldAutoOpen } from './flow.js';
import { RouteDetails } from './route-details.js';
import { relayAddress, relayHealth } from './route-details-model.js';
import { isRelayRoute, ROUTE_LABEL } from './routes.js';
import { PairingWizard } from './wizard.js';

/** `dock`: open on that dock (Settings row); absent = the selected dock. */
export function openPairingWizard(restart = false, dock?: number): void {
  patch({
    pairingWizardOpen: true,
    pairingWizardRestart: restart,
    pairingWizardDock: dock ?? null,
  });
}

function closePairingWizard(): void {
  patch({ pairingWizardOpen: false, pairingWizardRestart: false, pairingWizardDock: null });
}

/** Mounted once beside the stages (SimpleApp). */
export function PairingWizardHost({
  onHelp,
}: Readonly<{ onHelp: (id: string) => void }>): preact.JSX.Element | null {
  const open = useStore((s) => s.pairingWizardOpen);
  const restart = useStore((s) => s.pairingWizardRestart);
  if (!open) return null;
  return <PairingWizard restart={restart} onClose={closePairingWizard} onHelp={onHelp} />;
}

export function FixPairingButton(): preact.JSX.Element | null {
  const supported = useStore((s) => s.pairingRoute?.supported === true);
  if (!supported) return null;
  return (
    <div class="addr-row">
      <button
        class="ctabtn primary"
        id="fix-pairing"
        type="button"
        onClick={() => openPairingWizard()}
      >
        Fix pairing for Stream Deck app 7.6.1+ / 8.0
      </button>
    </div>
  );
}

/** Opens the wizard once when the rule holds; closing it dismisses, which ends the rule. */
export function useAutoOpen(onPairingStage: boolean): void {
  const should = useStore((s) => shouldAutoOpen(s.pairingRoute, onPairingStage));
  useEffect(
    function openWhenAffected() {
      if (should) openPairingWizard();
    },
    [should],
  );
}

/** Shown until a fix is chosen, for any Stream Deck app that may be 7.6.1 or newer. */
export function ElgatoVersionBanner(): preact.JSX.Element | null {
  const show = useStore(
    (s) =>
      s.pairingRoute?.supported === true &&
      s.pairingRoute.route === 'none' &&
      isAffected(s.pairingRoute.elgatoVersion) !== false,
  );
  if (!show) return null;
  return (
    <div class="warnrow conn-banner" role="note">
      <Icon class="w-ico" html={ICON.warn} />
      <span>
        Stream Deck app 7.6.1 or newer (8.0 too) can&apos;t pair with DeckBridge on the same
        computer.
      </span>
      <button class="linkbtn accent" type="button" onClick={() => openPairingWizard()}>
        Fix pairing
      </button>
    </div>
  );
}

function statusLine(s: PairingRouteStatus, wsl: WslRelayStatus | null): string {
  if (s.route === 'none') return 'Not set up';
  const label = ROUTE_LABEL[s.route];
  if (s.route === 'downgrade') return label;
  const addr = relayAddress(s, wsl);
  const head = `${label} · ${relayHealth(s, wsl).label}`;
  return addr === null ? head : `${head} · ${addr}`;
}

export function PairingRouteSetting(): preact.JSX.Element | null {
  const s = useStore((st) => st.pairingRoute);
  // `open` lives in the row, so hiding the row resets it with the Collapsible.
  return s?.supported ? <PairingRouteRow s={s} /> : null;
}

/** One dock's line, details and buttons; `name` is null with a single dock (today's look). */
function DockRouteBlock({
  s,
  dock,
  name,
  open,
}: Readonly<{
  s: PairingRouteStatus;
  dock: number;
  name: string | null;
  open: boolean;
}>): preact.JSX.Element {
  const wsl = useStore((st) => st.wslRelay);
  const connected = useStore((st) => st.status.docks.some((d) => d.index === dock));
  const action = useAsyncAction();
  const d = forDock(s, dock);
  const line = statusLine(d, wsl);
  const where = connected ? ' ·' : ' — not connected ·';
  const text = name === null ? line : `${name}${where} ${line}`;
  const sfx = name === null ? '' : `-${dock}`;
  const turnOff = (): Promise<void> =>
    action.run(async () => {
      patch({
        pairingRoute: await postJson<PairingRouteStatus>('/api/pairing-route', {
          route: 'none',
          // Only past dock 0, so single-dock requests stay as they were.
          ...(dock > 0 && { dock }),
        }),
      });
    }, 'Could not reach DeckBridge.');
  return (
    <>
      <p class="multi-deck-note" id={`pairing-route-status${sfx}`}>
        {text}
      </p>
      {open && isRelayRoute(d.route) && <RouteDetails status={d} dock={dock} />}
      <div class="addr-row">
        <GhostButton
          id={`pairing-route-again${sfx}`}
          onClick={() => openPairingWizard(true, name === null ? undefined : dock)}
        >
          Run setup again
        </GhostButton>
        {isRelayRoute(d.route) && (
          <GhostButton id={`pairing-route-off${sfx}`} disabled={action.busy} onClick={turnOff}>
            Turn off relay
          </GhostButton>
        )}
      </div>
      <Feedback error={action.error} status={null} />
    </>
  );
}

function PairingRouteRow({ s }: Readonly<{ s: PairingRouteStatus }>): preact.JSX.Element {
  const wsl = useStore((st) => st.wslRelay);
  const docks = useStore((st) => st.status.docks);
  const [open, setOpen] = useState(false);
  const many = s.docks.length > 1;
  // With 2+ decks: one block per dock that has a route, saved but unplugged docks included.
  const set = many ? s.docks.filter((d) => d.route !== 'none').map((d) => d.dock) : [0];
  const count = set.length === 0 ? 'Not set up' : `${set.length} of ${s.docks.length} decks set up`;
  const head = many ? count : statusLine(s, wsl);
  return (
    <Collapsible
      title="Stream Deck app 7.6.1+ / 8.0 pairing"
      bodyId="pairing-route-body"
      status={head}
      onToggle={setOpen}
    >
      {set.map((dock) => (
        <DockRouteBlock
          key={dock}
          s={s}
          dock={dock}
          name={many ? deckName(docks, dock) : null}
          open={open}
        />
      ))}
      {set.length === 0 && (
        <div class="addr-row">
          <GhostButton id="pairing-route-again" onClick={() => openPairingWizard(true)}>
            Run setup again
          </GhostButton>
        </div>
      )}
    </Collapsible>
  );
}
