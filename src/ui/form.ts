/** The parameters panel: what everyone sets on top, where cameras may stand, and the rest folded. */
import {
  ADVANCED,
  changedAdvanced,
  type Field,
  framingDistance,
  INITIAL,
  LIMITS,
  type Limit,
  OF_GOAL,
  PRESETS,
  presetOf,
  presetParams,
  roundUp,
  type Typed,
  typed as typedFrom,
} from '../app/params.ts';
import { lengths, limitsText } from '../app/text.ts';
import { t } from '../text/index.ts';
import { canPlan, setParams, startPlan, type } from './actions.ts';
import { byId, h } from './dom.ts';
import { isOpen, setFold } from './fold.ts';
import { get, on, type State } from './store.ts';

export function setUpForm(): void {
  const form = byId<HTMLFormElement>('form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    startPlan();
  });

  const preset = byId<HTMLSelectElement>('f-preset');
  preset.addEventListener('change', () => {
    const chosen = PRESETS.find(({ id }) => id === preset.value);
    if (!chosen) return;
    // The free one is the limits turned off: they are there again when turned on.
    if (chosen.preset === 'free')
      type({ limited: false, goal: 'views', views: String(chosen.views) });
    else setParams(presetParams(chosen.preset, chosen.views));
  });

  const fields = [...form.querySelectorAll<HTMLElement>('[data-field]')].map((box) => ({
    box,
    field: box.dataset.field as Field,
    inputs: [...box.querySelectorAll('input')],
  }));
  for (const { field, inputs } of fields)
    for (const input of inputs)
      input.addEventListener('input', () => {
        const values = inputs.map((each) => each.value);
        type({ [field]: values.length > 1 ? values : values[0] });
      });
  const select = (id: string, choose: (value: string) => Partial<Typed>) => {
    const element = byId<HTMLSelectElement>(id);
    element.addEventListener('change', () => type(choose(element.value)));
    return element;
  };
  const goal = select('f-goal', (value) => ({ goal: value as Typed['goal'] }));
  const rule = select('f-rule', (value) => ({ limitIncidence: value === 'yes' }));
  const transparent = select('f-transparent', (value) => ({
    transparent: value as Typed['transparent'],
  }));
  const sides = select('f-sides', (value) => ({ sides: value as Typed['sides'] }));
  const none = h('option', { value: 'none' });
  const of = select('f-of', (value) => ({ of: value as Typed['of'] }));
  const tick = (id: string, change: (checked: boolean) => Partial<Typed>) => {
    const box = byId<HTMLInputElement>(id);
    box.addEventListener('change', () => type(change(box.checked)));
    return box;
  };
  const exact = tick('f-exact', (checked) => ({ exact: checked }));
  const frameAll = tick('f-frame-all', (checked) => ({ frameAll: checked }));
  const cavities = tick('f-cavities', (checked) => ({ cavities: checked }));

  /** A field with its name beside it. */
  const partsOf = (field: Field) => [
    ...form.querySelectorAll<HTMLElement>(`[data-field="${field}"], [data-of="${field}"]`),
  ];
  const showLimits = setUpLimits();
  const showMore = setUpMore();

  on(['typed', 'params', 'errors', 'language'], (state) => {
    const { typed, params, errors } = state;
    const current = presetOf(params);
    const { presets, custom, preset: named } = t.form;
    preset.replaceChildren(
      ...(current ? [] : [h('option', { value: 'custom' }, custom(presets[params.preset]))]),
      ...PRESETS.map(({ id, preset: name, views }) =>
        h('option', { value: id }, named(presets[name], views)),
      ),
    );
    preset.value = current ?? 'custom';

    const fit = roundUp(framingDistance(params.fov, params.resolution));
    for (const { box, field, inputs } of fields) {
      const open = openTo(typed, field, fit);
      const value = typed[field as keyof Typed];
      const texts = Array.isArray(value) ? value : [String(value)];
      inputs.forEach((input, i) => {
        const text = open === null ? String(texts[i]) : '';
        if (input.value !== text) input.value = text;
        input.disabled = open !== null;
        input.placeholder = open !== null && i === 0 ? open : '';
        input.setAttribute('aria-invalid', String(errors[field] !== undefined));
      });
      box.classList.toggle('off', open !== null);
      box.classList.toggle('wrong', errors[field] !== undefined);
    }
    goal.value = typed.goal;
    for (const [only, theirs] of Object.entries(OF_GOAL))
      for (const part of theirs.flatMap(partsOf)) part.hidden = only !== typed.goal;
    of.value = typed.of;
    exact.checked = typed.exact;
    rule.value = typed.limitIncidence ? 'yes' : 'no';
    sides.value = typed.sides;
    frameAll.checked = typed.frameAll && typed.limited;
    frameAll.disabled = !typed.limited;
    cavities.checked = typed.cavities && !typed.limited;
    cavities.disabled = typed.limited;
    showLimits(state, fit);
    showMore(state);
    showError(form, fields, errors);
  });

  on(['model', 'typed', 'language'], ({ model, typed }) => {
    none.textContent = t.form.noTransparent;
    const has = model === null || model.info.inspection.transparent_faces > 0;
    if (has) none.remove();
    else transparent.prepend(none);
    transparent.disabled = !has;
    transparent.value = has ? typed.transparent : 'none';
  });

  const start = byId<HTMLButtonElement>('start');
  on(['model', 'busy', 'errors'], () => {
    start.disabled = !canPlan();
  });
}

/** What a field that is not in use says in place of its value; `null`: it is in use. */
function openTo({ limited, limits, limitIncidence }: Typed, field: Field, fit: string) {
  if (field === 'maxIncidence') return limitIncidence ? null : t.form.unlimited;
  if (!isLimit(field) || (limited && limits[field])) return null;
  return field === 'distance' ? t.form.automatic(fit) : t.form.unlimited;
}

const isLimit = (field: Field): field is Limit => (LIMITS as readonly Field[]).includes(field);

/** Where the cameras may stand: anywhere, or within limits that are taken one by one. */
function setUpLimits() {
  const fold = byId('limits-fold');
  const limited = byId<HTMLInputElement>('f-limited');
  const boxes = LIMITS.map((limit) => {
    const box = document.querySelector<HTMLInputElement>(`[data-limit="${limit}"]`);
    if (!box) throw new Error(`no box for ${limit}`);
    return { limit, box };
  });
  setFold(fold, false);
  fold.addEventListener('click', () => setFold(fold, !isOpen(fold)));
  limited.addEventListener('change', () => {
    type({ limited: limited.checked });
    setFold(fold, limited.checked);
  });
  for (const { limit, box } of boxes)
    box.addEventListener('change', () => {
      const { typed, params } = get();
      const limits = { ...typed.limits, [limit]: box.checked };
      // Taken up with nothing to it yet, it starts from where the cameras stand now.
      const fit = roundUp(framingDistance(params.fov, params.resolution));
      const empty = limit === 'distance' && typed.distance.every((text) => text.trim() === '');
      type({ limits, ...(empty && box.checked ? { distance: [fit, fit] } : {}) });
    });

  return ({ typed, errors, model }: Readonly<State>, fit: string) => {
    limited.checked = typed.limited;
    for (const { limit, box } of boxes) box.checked = typed.limits[limit];
    const wrong = LIMITS.some((limit) => errors[limit] !== undefined);
    if (wrong || !typed.limited) setFold(fold, wrong);
    fold.hidden = !typed.limited;
    byId('limits-now').textContent = limitsText(typed);
    const hint = byId('free-hint');
    hint.hidden = typed.limited;
    hint.textContent = t.form.free(typed.cavities, fit);
    const { radius, units } = model?.info ?? {};
    byId('distance-hint').textContent = t.form.distance(
      radius === undefined ? null : lengths(radius, units ?? null)(radius),
      fit,
    );
  };
}

/** The parameters few need: how many are not as they were is said on the line above them. */
function setUpMore() {
  const form = byId('form');
  const more = byId('more');
  const fold = byId('more-fold');
  const reset = byId('more-reset');
  const labels = [...more.querySelectorAll<HTMLElement>('[data-of]')];
  setFold(fold, false);
  fold.addEventListener('click', () => {
    setFold(fold, !isOpen(fold));
    // It opens below the edge of a short window.
    if (isOpen(fold)) form.scrollTop = more.offsetTop - 10;
  });
  reset.addEventListener('click', () => {
    const usual = typedFrom(INITIAL);
    type(Object.fromEntries(ADVANCED.map((key) => [key, usual[key]])));
  });
  return ({ params, errors }: Readonly<State>) => {
    const changed = new Set<Field>(changedAdvanced(params));
    for (const key of ADVANCED) if (errors[key]) changed.add(key);
    byId('more-changed').textContent = changed.size > 0 ? t.form.changed(changed.size) : '';
    reset.hidden = changed.size === 0;
    for (const label of labels)
      label.classList.toggle('changed', changed.has(label.dataset.of as Field));
    if (ADVANCED.some((key) => errors[key])) setFold(fold, true);
  };
}

/** What is wrong with the field the cursor is in, or with the first that is wrong, beside it. */
function showError(
  form: HTMLElement,
  fields: { box: HTMLElement; field: Field }[],
  errors: Partial<Record<Field, string>>,
): void {
  const bubble = byId('field-error');
  const wrong = fields.filter(({ field }) => errors[field] !== undefined);
  const at = wrong.find(({ box }) => box.contains(document.activeElement)) ?? wrong[0];
  bubble.hidden = at === undefined;
  if (!at) return;
  bubble.textContent = errors[at.field] ?? '';
  const box = at.box.getBoundingClientRect();
  const around = form.getBoundingClientRect();
  const left = Math.min(
    box.left - around.left,
    Math.max(10, form.clientWidth - bubble.offsetWidth - 10),
  );
  bubble.style.left = `${left}px`;
  bubble.style.top = `${box.bottom - around.top + form.scrollTop + 3}px`;
}
