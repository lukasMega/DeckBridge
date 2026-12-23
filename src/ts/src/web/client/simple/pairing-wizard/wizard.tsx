// "Fix pairing" wizard for Stream Deck app 7.6.1 (issue #257). Frame copied from the verify
// wizard; flow.ts decides the screens, screens.tsx draws them.
import { useState } from 'preact/hooks';
import { GhostButton } from '../../components/GhostButton.js';
import { Modal } from '../../components/Modal.js';
import { patch, useStore } from '../../lib/store.js';
import { fire, postJson, useFetched } from '../../lib/ui-api.js';
import { Feedback, useAsyncAction } from '../../lib/ui-async.js';
import type { PairingProbe, PairingRouteStatus } from '../../ui-types.js';
import { forDock } from './dock-status.js';
import { screens, versionDefault, type Answers } from './flow.js';
import { ScreenView } from './screens.js';

/** Whether the screen has what Next needs; screens without a question always do. */
function answered(id: string, a: Answers, status: PairingRouteStatus | null): boolean {
  switch (id) {
    // A script-started relay must report running before there is an IP to add.
    case 'setup':
      return (
        (a.route !== 'device' && a.route !== 'container') ||
        (status !== null && forDock(status, a.dock ?? 0).relay?.stage === 'running')
      );
    case 'version':
      return a.version !== undefined;
    case 'where':
      return a.where !== undefined;
    case 'device':
      return a.otherDevice !== undefined;
    case 'dock':
      return a.dock !== undefined;
    case 'choose':
      return a.route !== undefined && a.route !== 'none';
    default:
      return true;
  }
}

/** The deck the wizard starts on: the one it was opened for, else the selected one. */
function startDock(
  status: PairingRouteStatus | null,
  selected: number,
  asked: number | null,
): number {
  const known = status?.docks ?? [];
  if (known.length < 2) return 0;
  const want = asked ?? selected;
  return known.some((d) => d.dock === want) ? want : known[0]!.dock;
}

/** A route already set reopens at its setup screen; `restart` and a fresh start begin at the top. */
function initial(
  status: PairingRouteStatus | null,
  restart: boolean,
  dock: number,
): { answers: Answers; idx: number } {
  const many = (status?.docks.length ?? 0) > 1;
  const mine = status === null ? null : forDock(status, dock);
  const at = many ? { dock } : {};
  if (!restart && mine !== null && mine.route !== 'none') {
    const answers: Answers = {
      version: 'new',
      where: 'here',
      otherDevice: mine.route === 'device',
      route: mine.route,
      ...at,
    };
    return { answers, idx: screens(answers, many).indexOf('setup') };
  }
  const version = versionDefault(status?.elgatoVersion ?? null);
  return { answers: version === undefined ? at : { version, ...at }, idx: 0 };
}

export function PairingWizard({
  restart,
  onClose,
  onHelp,
}: Readonly<{
  restart: boolean;
  onClose: () => void;
  onHelp: (id: string) => void;
}>): preact.JSX.Element {
  const status = useStore((s) => s.pairingRoute);
  const probe = useFetched<PairingProbe>('/api/pairing-route/probe');
  const selected = useStore((s) => s.status.selectedDock);
  const asked = useStore((s) => s.pairingWizardDock);
  const many = (status?.docks.length ?? 0) > 1;
  const [start] = useState(() => initial(status, restart, startDock(status, selected, asked)));
  const [answers, setAnswers] = useState<Answers>(start.answers);
  const [idx, setIdx] = useState(start.idx);
  const action = useAsyncAction();
  const list = screens(answers, many);
  const at = Math.min(idx, list.length - 1);
  const id = list[at]!;
  const final = at === list.length - 1 && answered(id, answers, status);

  const set = (change: Partial<Answers>): void => {
    action.reset();
    setAnswers((prev) => ({ ...prev, ...change }));
  };
  // Any close counts as seen, so a later "Turn off relay" doesn't auto-reopen it; the optimistic
  // patch stops an auto-reopen race.
  const close = (): void => {
    if (status && !status.wizardDismissed) {
      patch({ pairingRoute: { ...status, wizardDismissed: true } });
      fire('/api/pairing-route/dismiss');
    }
    onClose();
  };
  const next = (): Promise<void> =>
    action.run(async () => {
      const dock = answers.dock ?? 0;
      if (id === 'choose' && !(status !== null && answers.route === forDock(status, dock).route)) {
        patch({
          pairingRoute: await postJson<PairingRouteStatus>('/api/pairing-route', {
            route: answers.route,
            // Only past dock 0, so single-dock requests stay as they were.
            ...(dock > 0 && { dock }),
          }),
        });
      }
      setIdx(at + 1);
    }, 'Could not reach DeckBridge.');
  const turnedOff = (): void => {
    setAnswers((prev) => ({ ...prev, route: undefined }));
    setIdx(screens({ ...answers, route: undefined }, many).indexOf('choose'));
  };

  return (
    <Modal
      id="pairing-wizard"
      class="survey"
      title="Fix pairing"
      titleId="pw-title"
      onClose={close}
    >
      <label class="survey-progress">
        Step {at + 1} of {list.length}
        <progress value={at + 1} max={list.length} />
      </label>
      <fieldset class="survey-body verify-body" disabled={action.busy}>
        <ScreenView
          id={id}
          answers={answers}
          set={set}
          probe={probe}
          detected={status?.elgatoVersion ?? null}
          status={status}
          onHelp={(helpId) => {
            close();
            onHelp(helpId);
          }}
          onTurnedOff={turnedOff}
        />
        <Feedback error={action.error} status={null} />
      </fieldset>
      <div class="settings-actions survey-nav">
        <GhostButton id="pw-back" disabled={action.busy || at === 0} onClick={() => setIdx(at - 1)}>
          Back
        </GhostButton>
        <span class="grow" />
        <GhostButton id="pw-cancel" onClick={close}>
          {final ? 'Done' : 'Cancel'}
        </GhostButton>
        {!final && (
          <button
            class="ctabtn primary"
            id="pw-next"
            type="button"
            disabled={action.busy || !answered(id, answers, status)}
            onClick={() => void next()}
          >
            Next
          </button>
        )}
      </div>
    </Modal>
  );
}
