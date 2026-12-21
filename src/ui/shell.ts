/** What frames the page: the status bar, the progress box and the line over the view. */
import type { Step } from '../app/session.ts';
import { t } from '../text/index.ts';
import { nextStep } from './actions.ts';
import { runCommand } from './commands.ts';
import { byId, h } from './dom.ts';
import { on, set } from './store.ts';

export function setUpShell(): void {
  setUpStatus();
  setUpProgress();
  setUpNote();
}

function setUpStatus(): void {
  const bar = byId('status');
  const tip = byId('tip');
  const keys = ['model', 'planned', 'rest', 'busy', 'step', 'errors', 'params', 'done'] as const;
  on([...keys, 'language'], ({ planned }) => {
    const { text, bad } = nextStep();
    tip.textContent = text;
    tip.classList.toggle('bad', bad === true);
    const facts: string[] = [];
    if (planned) {
      const { settings } = planned.outcome.document;
      const words = t.status;
      if (planned.seconds !== null) facts.push(words.seconds(planned.seconds.toFixed(1)));
      facts.push(
        words.candidates(Number(settings.candidates)),
        words.samples(Number(settings.samples), Number(settings.check_samples)),
      );
    }
    bar.replaceChildren(tip, ...facts.map((fact) => h('span', {}, fact)));
  });
}

/**
 * About how long each step takes to the draft of a plan, of the whole: how far the bar moves with
 * it. The steps after that are not waited for.
 */
const WEIGHTS: Partial<Record<Step, number>> = {
  prepare: 5,
  sampling: 3,
  visibility: 50,
  aiming: 6,
  searching: 6,
  selecting: 4,
  verifying: 18,
  colouring: 8,
};
const OPENING: Partial<Record<Step, number>> = { read: 40, inspect: 60 };
const PARTS = { plan: WEIGHTS, open: OPENING, render: { rendering: 100 } };
/** An open shorter than this shows no box: it would only flash. */
const BOX_AFTER_MS = 300;

function setUpProgress(): void {
  const box = byId('progress');
  const bar = byId('progress-bar');
  const time = byId('progress-time');
  let timer = 0;
  on(['busy'], ({ busy }) => {
    clearInterval(timer);
    box.hidden = true;
    if (!busy) return;
    bar.style.width = '0';
    const tick = () => {
      const passed = performance.now() - busy.since;
      time.textContent = `${Math.floor(passed / 1000)} s`;
      box.hidden = busy.kind === 'open' && passed < BOX_AFTER_MS;
    };
    tick();
    timer = window.setInterval(tick, 200);
  });
  on(['busy', 'language'], ({ busy }) => {
    byId('progress-title').textContent = busy?.title() ?? '';
  });
  on(['step', 'language'], ({ busy, step }) => {
    const part = step?.total ? (step.done ?? 0) / step.total : 0;
    byId('progress-step').textContent = step
      ? `${t.steps[step.step]}${step.total ? `　${Math.floor(100 * part)}%` : ''}`
      : '';
    if (!busy || !step) return;
    let before = 0;
    for (const [name, weight] of Object.entries(PARTS[busy.kind])) {
      if (name === step.step) {
        bar.style.width = `${before + weight * part}%`;
        return;
      }
      before += weight;
    }
  });
}

/** What went wrong, until it is closed or something else is asked for; or whose model this is. */
function setUpNote(): void {
  const note = byId('note');
  on(['model', 'problem', 'noteClosed', 'busy', 'language'], (state) => {
    const { model, problem, noteClosed, busy } = state;
    const sample = model?.sample === true && !noteClosed && !busy;
    note.hidden = !problem && !sample;
    note.className = problem ? 'note error' : 'note';
    note.setAttribute('role', problem ? 'alert' : 'note');
    if (note.hidden) return;
    const close = h('button', { type: 'button', class: 'close', 'aria-label': t.close }, '×');
    close.addEventListener('click', () => set(problem ? { problem: null } : { noteClosed: true }));
    if (problem) return note.replaceChildren(h('span', {}, problem()), close);
    const button = h('button', { type: 'button', class: 'btn' }, t.commands.import);
    button.addEventListener('click', () => runCommand('import'));
    note.replaceChildren(h('span', {}, t.status.sample), button, close);
  });
  on(['model', 'busy'], ({ model, busy }) => {
    byId('empty').hidden = model !== null || busy !== null;
    byId('keys').hidden = model === null;
  });
}
