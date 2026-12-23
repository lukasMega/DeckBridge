// One component per wizard screen (flow.ts `ScreenId`). Pure views over the answers and the
// probe; the wizard frame owns navigation and the route POST.
import type { ComponentChildren } from 'preact';
import { GhostButton } from '../../components/GhostButton.js';
import { ICON } from '../../components/Icon.js';
import { StatusChip } from '../../components/StatusChip.js';
import { useStore } from '../../lib/store.js';
import { useFetched, type Fetched } from '../../lib/ui-api.js';
import type { DockUi, PairingProbe, PairingRoute, PairingRouteStatus } from '../../ui-types.js';
import { CopyChip, ManualAddPanel } from '../controls.js';
import { ElgatoAppAction } from '../pairing-flow.js';
import { WslRelaySteps } from '../wsl-relay-card.js';
import type { Answers, ScreenId, VersionAnswer } from './flow.js';
import { deckName, dockPort, forDock, wslOwner } from './dock-status.js';
import { ROUTE_LABEL, routeOptions } from './routes.js';
import { DeviceSetupBody, RelayProgressView, useRelayCommand } from './device-setup.js';
import { orbstackCommands } from './vm-commands.js';

const MSI_760 = 'https://edge.elgato.com/egc/windows/sd/Stream_Deck_7.6.0.23012.msi';
const NOTES_76 =
  'https://help.elgato.com/hc/en-us/articles/51156609278737-Elgato-Stream-Deck-7-6-Release-Notes';
const ORBSTACK_URL = 'https://orbstack.dev';
const CONTAINER_URL = 'https://github.com/apple/container/releases';

type SetAnswers = (patch: Partial<Answers>) => void;

/** Adds the deck's name when there is more than one deck; one deck keeps the plain title. */
const forDeck = (title: string, deck: string | null): string =>
  deck === null ? title : `${title} for ${deck}`;

function Question({ children }: Readonly<{ children: string }>): preact.JSX.Element {
  return <h3 class="survey-q">{children}</h3>;
}

function Choice({
  on,
  title,
  sub,
  onPick,
}: Readonly<{
  on: boolean;
  title: string;
  sub?: string;
  onPick: () => void;
}>): preact.JSX.Element {
  return (
    <GhostButton class="pairing-choice" aria-pressed={on} onClick={onPick}>
      <strong>
        {title}
        {on && ' ✓'}
      </strong>
      {sub && <span>{sub}</span>}
    </GhostButton>
  );
}

function ChoiceGroup({
  label,
  children,
}: Readonly<{ label: string; children: ComponentChildren }>): preact.JSX.Element {
  return (
    <div class="pairing-answers" role="group" aria-label={label}>
      {children}
    </div>
  );
}

function VersionScreen({
  answers,
  set,
  detected,
}: Readonly<{ answers: Answers; set: SetAnswers; detected: string | null }>): preact.JSX.Element {
  const pick = (version: VersionAnswer) => () => set({ version });
  return (
    <>
      <Question>Which Stream Deck app do you use?</Question>
      {detected !== null && (
        <p class="survey-hint">We found Stream Deck app {detected} on this computer.</p>
      )}
      <ChoiceGroup label="Stream Deck app version">
        <Choice
          on={answers.version === 'new'}
          title="7.6.1 or newer (incl. 8.0)"
          onPick={pick('new')}
        />
        <Choice on={answers.version === 'old'} title="7.6.0 or older" onPick={pick('old')} />
        <Choice on={answers.version === 'unsure'} title="Not sure" onPick={pick('unsure')} />
      </ChoiceGroup>
      {answers.version === 'unsure' && (
        <p class="step-sub">Check in the Stream Deck app: Preferences → About.</p>
      )}
    </>
  );
}

function WhereScreen({
  answers,
  set,
}: Readonly<{ answers: Answers; set: SetAnswers }>): preact.JSX.Element {
  return (
    <>
      <Question>Where does the Stream Deck app run?</Question>
      <ChoiceGroup label="Where the Stream Deck app runs">
        <Choice
          on={answers.where === 'here'}
          title="On this computer"
          onPick={() => set({ where: 'here' })}
        />
        <Choice
          on={answers.where === 'elsewhere'}
          title="On another computer"
          onPick={() => set({ where: 'elsewhere' })}
        />
      </ChoiceGroup>
    </>
  );
}

function WhyScreen(): preact.JSX.Element {
  return (
    <>
      <Question>Why pairing fails</Question>
      <p>
        Since version 7.6.1 (8.0 too), the Stream Deck app refuses a Network Dock on its own
        computer. DeckBridge can give your deck a second address: a small relay (about 15 MB of
        memory) runs on another device or in a small Linux system on this computer, and the Stream
        Deck app connects to the relay.
      </p>
      <pre>This computer ──▶ relay (other IP) ──▶ DeckBridge</pre>
    </>
  );
}

function DeviceScreen({
  answers,
  set,
}: Readonly<{ answers: Answers; set: SetAnswers }>): preact.JSX.Element {
  // A new answer can change which routes exist, so the old pick no longer applies.
  const pick = (otherDevice: boolean) => () => set({ otherDevice, route: undefined });
  return (
    <>
      <Question>Do you have another device on this network?</Question>
      <p class="survey-hint">
        It must stay on while you use the deck. For example a Raspberry Pi, a Linux PC, another Mac
        or Windows PC.
      </p>
      <ChoiceGroup label="Another device on this network">
        <Choice on={answers.otherDevice === true} title="Yes" onPick={pick(true)} />
        <Choice
          on={answers.otherDevice === false}
          title="No, only this computer"
          onPick={pick(false)}
        />
      </ChoiceGroup>
    </>
  );
}

function DockScreen({
  answers,
  set,
  status,
  docks,
  probe,
}: Readonly<{
  answers: Answers;
  set: SetAnswers;
  status: PairingRouteStatus;
  docks: readonly DockUi[];
  probe: PairingProbe | null;
}>): preact.JSX.Element {
  return (
    <>
      <Question>Which deck is this for?</Question>
      <p class="survey-hint">Each deck needs its own relay and its own address.</p>
      <ChoiceGroup label="Deck">
        {status.docks.map((d) => {
          const here = docks.some((u) => u.index === d.dock);
          const where = here ? `port ${dockPort(docks, d.dock, probe)}` : 'not connected';
          const now = d.route === 'none' ? 'Not set up' : ROUTE_LABEL[d.route];
          return (
            <Choice
              key={d.dock}
              on={answers.dock === d.dock}
              title={deckName(docks, d.dock)}
              sub={`Dock ${d.dock + 1} · ${where} · ${now}`}
              // The pick for another deck no longer applies.
              onPick={() => set({ dock: d.dock, route: undefined })}
            />
          );
        })}
      </ChoiceGroup>
    </>
  );
}

function ChooseScreen({
  answers,
  set,
  probe,
  deck,
  wslBlockedBy,
}: Readonly<{
  answers: Answers;
  set: SetAnswers;
  probe: Fetched<PairingProbe>;
  deck: string | null;
  /** Name of the deck that already holds the WSL route (WSL has one IP), else null. */
  wslBlockedBy: string | null;
}>): preact.JSX.Element {
  if (probe.data === null) {
    return (
      <>
        <Question>{forDeck('Choose a fix', deck)}</Question>
        <p class="step-sub">
          {probe.error === null ? 'Checking this computer…' : 'Could not check this computer.'}
        </p>
      </>
    );
  }
  return (
    <>
      <Question>{forDeck('Choose a fix', deck)}</Question>
      <ChoiceGroup label="Fix">
        {routeOptions(probe.data, answers.otherDevice === true).map((o) => {
          const taken = o.route === 'wsl' && wslBlockedBy !== null;
          const badge = taken
            ? `WSL has one address and ${wslBlockedBy} uses it. Use another device.`
            : o.badge;
          return (
            <GhostButton
              key={o.route}
              class="pairing-choice"
              aria-pressed={answers.route === o.route}
              disabled={o.disabled || taken}
              onClick={() => set({ route: o.route })}
            >
              <strong>
                {o.title}
                {answers.route === o.route && ' ✓'}{' '}
                {o.recommended && !taken && <StatusChip variant="accent">Recommended</StatusChip>}
              </strong>
              <span>{o.sub}</span>
              <span>
                Memory {o.cost.ram} · Disk {o.cost.disk} · Setup {o.cost.time} · {o.cost.money}
              </span>
              {badge !== null && <span>{badge}</span>}
            </GhostButton>
          );
        })}
      </ChoiceGroup>
    </>
  );
}

function Link({
  href,
  children,
}: Readonly<{ href: string; children: string }>): preact.JSX.Element {
  return (
    <a class="docs-link" href={href} target="_blank" rel="noopener">
      {children}
    </a>
  );
}

function DowngradeSetup({ probe }: Readonly<{ probe: PairingProbe | null }>): preact.JSX.Element {
  const win = probe === null || probe.platform === 'Windows';
  const mac = probe === null || probe.platform === 'macOS';
  return (
    <>
      <Question>Use Stream Deck app 7.6.0</Question>
      <p>
        {win && <Link href={MSI_760}>Download 7.6.0 for Windows</Link>}
        {win && mac && ' · '}
        {mac && <Link href={NOTES_76}>Elgato 7.6 release notes (download link inside)</Link>}
      </p>
      <ol class="help-steps">
        <li>Quit the Stream Deck app.</li>
        <li>Install 7.6.0 over your current version.</li>
        <li>In the Stream Deck app, open Preferences → General and turn off automatic updates.</li>
      </ol>
    </>
  );
}

function Unreachable({ title }: Readonly<{ title: string }>): preact.JSX.Element {
  return (
    <>
      <Question>{title}</Question>
      <p class="warnrow">
        No relay can reach DeckBridge: it has no network address, or it is bound to 127.0.0.1.
        Connect to a network, or remove the bind setting, then open this again.
      </p>
    </>
  );
}

function DeviceSetup({
  probe,
  dock,
  deck,
}: Readonly<{
  probe: PairingProbe | null;
  dock: number;
  deck: string | null;
}>): preact.JSX.Element {
  const title = forDeck('Relay on another device', deck);
  if (probe?.lanIp === '') return <Unreachable title={title} />;
  return (
    <>
      <Question>{title}</Question>
      <DeviceSetupBody probe={probe} dock={dock} />
    </>
  );
}

function OrbstackSetup({
  probe,
  dock,
  deck,
}: Readonly<{
  probe: PairingProbe | null;
  dock: number;
  deck: string | null;
}>): preact.JSX.Element {
  const title = forDeck('Relay in OrbStack on this Mac', deck);
  const install = useRelayCommand('curl', dock);
  if (probe?.lanIp === '') return <Unreachable title={title} />;
  const cmd = orbstackCommands(probe, install, dock);
  const chip = (label: string, value: string | undefined): preact.JSX.Element => (
    <div class="addr-row">
      <CopyChip label={label} value={value ?? ''} cls="addr-chip" pending={cmd === null} />
    </div>
  );
  return (
    <>
      <Question>{title}</Question>
      <ol class="help-steps">
        <li>
          {probe?.mac?.orbstack === true ? (
            'OrbStack is installed.'
          ) : (
            <>
              Install OrbStack from <Link href={ORBSTACK_URL}>orbstack.dev</Link> and open it once.
            </>
          )}
        </li>
        <li>In Terminal, create a small Ubuntu machine (once): {chip('Create', cmd?.create)}</li>
        <li>
          Start the relay in it. Keep the Terminal window open while you use the deck.
          {chip('Run', cmd?.run)}
        </li>
        <li>The relay prints its IP addresses. To see the IP later, run: {chip('IP', cmd?.ip)}</li>
      </ol>
      <p class="step-sub">
        OrbStack is free for personal use; commercial use needs a paid licence.
      </p>
    </>
  );
}

function ContainerSetup({
  dock,
  deck,
}: Readonly<{ dock: number; deck: string | null }>): preact.JSX.Element {
  const title = forDeck('Relay in Apple container on this Mac', deck);
  const command = useRelayCommand('container', dock);
  // Fresh on mount and on Check again: the 30 s probe cache would hide a tool installed a moment ago.
  const probe = useFetched<PairingProbe>('/api/pairing-route/probe?fresh=1');
  if (probe.data?.lanIp === '') return <Unreachable title={title} />;
  const missing = probe.data !== null && probe.data.mac?.container !== true;
  return (
    <>
      <Question>{title}</Question>
      {missing ? (
        <>
          <p>
            Install Apple container (the .pkg on <Link href={CONTAINER_URL}>GitHub</Link>), then run{' '}
            <code>container system start</code> in Terminal.
          </p>
          <GhostButton id="pw-recheck" onClick={probe.reload}>
            Check again
          </GhostButton>
        </>
      ) : (
        <>
          <p>Run this in Terminal on this Mac.</p>
          <div class="addr-row">
            <CopyChip
              label="Command"
              value={command ?? ''}
              cls="addr-chip"
              pending={command === null}
            />
          </div>
          <RelayProgressView dock={dock} />
        </>
      )}
    </>
  );
}

function SetupScreen({
  route,
  probe,
  dock,
  deck,
  onTurnedOff,
}: Readonly<{
  route: PairingRoute | undefined;
  probe: PairingProbe | null;
  dock: number;
  deck: string | null;
  onTurnedOff: () => void;
}>): preact.JSX.Element | null {
  if (route === 'container') return <ContainerSetup dock={dock} deck={deck} />;
  if (route === 'downgrade') return <DowngradeSetup probe={probe} />;
  if (route === 'wsl') {
    return (
      <>
        <Question>{forDeck('Relay in WSL on this PC', deck)}</Question>
        <WslRelaySteps onTurnedOff={onTurnedOff} />
      </>
    );
  }
  if (route === 'orbstack') return <OrbstackSetup probe={probe} dock={dock} deck={deck} />;
  return route === 'device' ? <DeviceSetup probe={probe} dock={dock} deck={deck} /> : null;
}

function AddScreen({
  route,
  blocked,
  dock,
  deck,
  onHelp,
}: Readonly<{
  route: PairingRoute | undefined;
  blocked: boolean;
  dock: number;
  deck: string | null;
  onHelp: (helpId: string) => void;
}>): preact.JSX.Element {
  const paired = useStore((s) => s.pairingRoute !== null && forDock(s.pairingRoute, dock).paired);
  const ip = useStore((s) => (s.pairingRoute ? forDock(s.pairingRoute, dock).relayIp : null));
  // These VMs NAT the relay, so the IP to add is the VM's, not the Mac's.
  const vm = route === 'orbstack' || route === 'container';
  return (
    <>
      <Question>{forDeck('Add the relay in the Stream Deck app', deck)}</Question>
      <p>
        In the Stream Deck app, add a Network Dock by IP address. Use the IP of{' '}
        {vm ? 'the relay machine, shown below.' : 'the device that runs the relay.'}
      </p>
      {ip !== null && (
        <div class="addr-row">
          <CopyChip label="Relay IP" value={ip} cls="addr-chip" />
        </div>
      )}
      {!paired && vm && blocked && (
        <p class="warnrow">
          The Stream Deck app is blocked from the local network. Quit it, turn it off and on in
          System Settings, Privacy &amp; Security, Local Network, then start it again. If that does
          not help, restart the Mac.
        </p>
      )}
      {paired ? (
        <StatusChip variant="ok" icon={ICON.check}>
          Paired
        </StatusChip>
      ) : (
        <>
          <StatusChip variant="wait" spin>
            Waiting for the Stream Deck app…
          </StatusChip>
          {/* The app runs on this computer: a restart often makes it find the new dock. */}
          <ElgatoAppAction onHelp={onHelp} />
        </>
      )}
    </>
  );
}

function useDockContext(
  status: PairingRouteStatus | null,
  answers: Answers,
): Readonly<{ docks: DockUi[]; dock: number; deck: string | null; wslBlockedBy: string | null }> {
  const docks = useStore((s) => s.status.docks);
  const dock = answers.dock ?? 0;
  const deck = (status?.docks.length ?? 0) > 1 ? deckName(docks, dock) : null;
  const owner = wslOwner(status);
  const wslBlockedBy = owner !== null && owner !== dock ? deckName(docks, owner) : null;
  return { docks, dock, deck, wslBlockedBy };
}

export function ScreenView({
  id,
  answers,
  set,
  probe,
  detected,
  status,
  onHelp,
  onTurnedOff,
}: Readonly<{
  id: ScreenId;
  answers: Answers;
  set: SetAnswers;
  probe: Fetched<PairingProbe>;
  detected: string | null;
  status: PairingRouteStatus | null;
  onHelp: (helpId: string) => void;
  onTurnedOff: () => void;
}>): preact.JSX.Element | null {
  const { docks, dock, deck, wslBlockedBy } = useDockContext(status, answers);
  switch (id) {
    case 'version':
      return <VersionScreen answers={answers} set={set} detected={detected} />;
    case 'where':
      return <WhereScreen answers={answers} set={set} />;
    case 'why':
      return <WhyScreen />;
    case 'device':
      return <DeviceScreen answers={answers} set={set} />;
    case 'dock':
      return (
        status && (
          <DockScreen
            answers={answers}
            set={set}
            status={status}
            docks={docks}
            probe={probe.data}
          />
        )
      );
    case 'choose':
      return (
        <ChooseScreen
          answers={answers}
          set={set}
          probe={probe}
          deck={deck}
          wslBlockedBy={wslBlockedBy}
        />
      );
    case 'setup':
      return (
        <SetupScreen
          route={answers.route}
          probe={probe.data}
          dock={dock}
          deck={deck}
          onTurnedOff={onTurnedOff}
        />
      );
    case 'add':
      return (
        <AddScreen
          route={answers.route}
          blocked={probe.data?.mac?.localNetworkBlocked === true}
          dock={dock}
          deck={deck}
          onHelp={onHelp}
        />
      );
    case 'done-old':
      return <p>No fix needed. Stream Deck app 7.6.0 and older pair with DeckBridge directly.</p>;
    case 'done-elsewhere':
      return (
        <>
          <p>No fix needed. Pair the Stream Deck app on the other computer with this address:</p>
          <ManualAddPanel onHelp={onHelp} expanded />
        </>
      );
  }
}
