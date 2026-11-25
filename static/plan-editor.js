// The window for adding or changing a plan entry, used by both Plan layouts.
//
//   What     a whole group, one item, or one task
//   Measure  Pomodoros, Time, or Tick (tasks only: done when the task is ticked off)
//   Amount   how many Pomodoros, or how long
//   Time     optional start and end
//
// The window remembers how you last measured each group, item and task.

import { addDays, attempt, confirmButton, dayKey, h, showToast, api } from './common.js';
import { itemChooser } from './item-picker.js';
import {
  DAY_END_MIN, dayTitle, inputTime, parseTime, suggestedMinutes, targetKey,
} from './plan-shared.js';

const MEASURES = [
  { id: 'pomodoros', label: 'Pomodoros' },
  { id: 'minutes', label: 'Time' },
  { id: 'tick', label: 'Tick off' },
];
const DEFAULT_START_MIN = 9 * 60;
const TICK_LENGTH_MIN = 30;

function parseWhat(value) {
  const [scope, id] = value.split(':');
  return { scope, id: Number(id) };
}

function whatValue(entry) {
  if (entry.scope === 'group') return `group:${entry.group_id}`;
  if (entry.scope === 'task') return `task:${entry.task_id}`;
  return `item:${entry.item_id}`;
}

function whatSelect(ctx, entry) {
  const activeGroups = ctx.groups.filter((group) => !group.archived);
  const openTasks = ctx.tasks.filter((task) => !task.done || task.id === entry?.task_id);
  const select = h('select', { 'aria-label': 'What', required: true },
    h('optgroup', { label: 'Whole groups' },
      activeGroups.map((group) => h('option', { value: `group:${group.id}` }, `${group.name} (any item)`))),
    activeGroups.map((group) => {
      const items = ctx.items.filter((item) => item.group_id === group.id && !item.archived);
      return items.length
        ? h('optgroup', { label: group.name }, items.map((item) => h('option', { value: `item:${item.id}` }, item.name)))
        : null;
    }),
    openTasks.length
      ? h('optgroup', { label: 'Tasks' }, openTasks.map((task) => h('option', { value: `task:${task.id}` }, task.title)))
      : null);
  // An entry for something archived since keeps showing it.
  if (entry?.scope && !select.querySelector(`option[value="${whatValue(entry)}"]`)) {
    const name = entry.scope === 'group'
      ? ctx.groups.find((g) => g.id === entry.group_id)?.name
      : ctx.items.find((i) => i.id === entry.item_id)?.name;
    select.prepend(h('option', { value: whatValue(entry) }, name ?? 'Archived'));
  }
  return select;
}

function defaultWhat(ctx) {
  const last = ctx.items.find((item) => item.id === ctx.settings.lastItemId && !item.archived);
  const first = last ?? ctx.items.find((item) => !item.archived);
  return first ? `item:${first.id}` : `group:${ctx.groups.find((g) => !g.archived)?.id}`;
}

// entry: an existing entry, or a new one's starting values
// ({ day, start_min, end_min, amount, endChosen }).
// onSave(body) and onDelete() do the saving; onClose() runs however the window closes.
export function openPlanEditor({ ctx, entry, weekStart, onSave, onDelete, onSplit, onClose }) {
  const existing = entry.id != null;
  const dialog = h('dialog', { class: 'plan-dialog' });

  const day = h('select', { 'aria-label': 'Day' }, Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    return h('option', { value: dayKey(date) }, dayTitle(date));
  }));
  day.value = entry.day;

  const what = whatSelect(ctx, existing ? entry : null);
  what.value = existing ? whatValue(entry) : defaultWhat(ctx);

  // Measure, as a row of three choices.
  let measure = existing ? entry.measure : null;
  const measureButtons = MEASURES.map((option) => h('button', {
    type: 'button',
    class: 'chip chip-solid chip-small',
    onclick: () => setMeasure(option.id),
  }, option.label));
  const measureRow = h('div', { class: 'filters', role: 'group', 'aria-label': 'Measure' }, measureButtons);

  // Amounts: a Pomodoro count, or a duration in hours and minutes.
  const count = h('input', {
    type: 'number', min: 1, max: 50, value: !existing || entry.measure === 'pomodoros' ? (entry.amount ?? 1) : 1, 'aria-label': 'Pomodoros',
  });
  const step = (delta) => {
    count.value = Math.min(50, Math.max(1, (Number(count.value) || 1) + delta));
    fitEnd();
  };
  const countField = h('div', { class: 'plan-stepper' },
    h('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': 'One fewer', onclick: () => step(-1) }, '−'),
    count,
    h('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': 'One more', onclick: () => step(1) }, '+'));
  const startMinutes = entry.measure === 'minutes' ? entry.amount : 60;
  const hours = h('input', { type: 'number', min: 0, max: 24, value: Math.floor(startMinutes / 60), 'aria-label': 'Hours' });
  const minutes = h('input', { type: 'number', min: 0, max: 55, step: 5, value: startMinutes % 60, 'aria-label': 'Minutes' });
  const durationField = h('div', { class: 'plan-duration' }, hours, h('span', null, 'h'), minutes, h('span', null, 'min'));
  const duration = () => (Number(hours.value) || 0) * 60 + (Number(minutes.value) || 0);
  const amountLabel = h('span');
  const amountRow = h('div', { class: 'plan-field' }, amountLabel, countField, durationField);

  // Time of day.
  const timed = h('input', { type: 'checkbox', checked: entry.start_min != null });
  const start = h('input', { type: 'time', step: 300, 'aria-label': 'Start time' });
  const end = h('input', { type: 'time', step: 300, 'aria-label': 'End time' });
  const firstStart = entry.start_min ?? DEFAULT_START_MIN;
  start.value = inputTime(firstStart);
  end.value = inputTime(entry.end_min ?? firstStart + suggestedMinutes(ctx, Number(count.value) || 1));
  const times = h('div', { class: 'plan-times' }, start, h('span', null, 'to'), end);

  // The end follows the plan's length until you set it yourself.
  let endChosen = existing || Boolean(entry.endChosen);
  function lengthMinutes() {
    if (measure === 'pomodoros') return suggestedMinutes(ctx, Number(count.value) || 1);
    if (measure === 'minutes') return Math.max(5, duration());
    return TICK_LENGTH_MIN;
  }
  function fitEnd() {
    if (endChosen || !start.value) return;
    end.value = inputTime(Math.min(DAY_END_MIN, parseTime(start.value) + lengthMinutes()));
  }
  start.addEventListener('change', fitEnd);
  count.addEventListener('input', fitEnd);
  hours.addEventListener('input', fitEnd);
  minutes.addEventListener('input', fitEnd);
  end.addEventListener('change', () => { endChosen = true; });
  end.addEventListener('input', () => end.setCustomValidity(''));
  start.addEventListener('input', () => end.setCustomValidity(''));

  // "What does this count under?", for a task with no item planned in Pomodoros or time.
  const chooser = itemChooser(ctx);
  const countsUnder = h('div', { class: 'plan-field' }, h('span', null, 'Counts under'), chooser.node);

  const selectedTask = () => {
    const { scope, id } = parseWhat(what.value);
    return scope === 'task' ? ctx.tasks.find((task) => task.id === id) : null;
  };

  function sync() {
    const task = selectedTask();
    if (!task && measure === 'tick') measure = 'pomodoros';
    measureButtons.forEach((button, index) => {
      const option = MEASURES[index];
      button.hidden = option.id === 'tick' && !task;
      button.setAttribute('aria-pressed', String(option.id === measure));
    });
    amountRow.hidden = measure === 'tick' || (measure === 'minutes' && timed.checked);
    countField.hidden = measure !== 'pomodoros';
    durationField.hidden = measure !== 'minutes';
    amountLabel.textContent = measure === 'minutes' ? 'How long' : 'Pomodoros';
    countsUnder.hidden = !(task && task.item_id == null && measure !== 'tick');
    chooser.select.required = !countsUnder.hidden;
    times.hidden = !timed.checked;
    start.required = timed.checked;
    end.required = timed.checked;
  }

  function setMeasure(id) {
    measure = id;
    sync();
    fitEnd();
  }

  // New entries take the measure you last used for what's chosen; to-dos start as a tick.
  function rememberedMeasure() {
    const { scope, id } = parseWhat(what.value);
    const key = `${scope}:${id}`;
    return ctx.settings.planMeasures?.[key] ?? (scope === 'task' ? 'tick' : 'pomodoros');
  }
  what.addEventListener('change', () => {
    if (!existing) measure = rememberedMeasure();
    sync();
    fitEnd();
  });
  timed.addEventListener('change', () => {
    sync();
    fitEnd();
  });
  if (!measure) measure = rememberedMeasure();
  // A block you stretched on the calendar keeps its length as a duration.
  if (!existing && measure === 'minutes' && entry.start_min != null && entry.end_min != null) {
    const length = entry.end_min - entry.start_min;
    hours.value = Math.floor(length / 60);
    minutes.value = length % 60;
  }

  // "Split into items", for Pomodoros of a whole group: hand some of them to its items.
  // Whatever isn't handed out stays as "any item" of the group.
  function splitSection() {
    const group = ctx.groups.find((g) => g.id === entry.group_id);
    const items = ctx.items.filter((item) => item.group_id === entry.group_id && !item.archived);
    if (!items.length) return null;
    const counts = items.map((item) => h('input', {
      type: 'number', min: 0, max: entry.amount, value: 0, 'aria-label': `Pomodoros of ${item.name}`,
    }));
    const status = h('p', { class: 'dialog-text' });
    const total = () => counts.reduce((sum, input) => sum + (Number(input.value) || 0), 0);
    const apply = h('button', {
      type: 'button',
      class: 'btn btn-primary',
      onclick: async () => {
        const parts = items.map((item, index) => ({ item_id: item.id, amount: Number(counts[index].value) || 0 }))
          .filter((part) => part.amount > 0);
        dialog.close();
        await onSplit(parts);
      },
    }, 'Split');
    const update = () => {
      const assigned = total();
      const left = entry.amount - assigned;
      if (assigned > entry.amount) status.textContent = `That's ${assigned}, more than the ${entry.amount} planned.`;
      else if (!assigned) status.textContent = `Choose how many of the ${entry.amount} go to each item.`;
      else status.textContent = left ? `${left} stay as ${group?.name ?? 'the group'} (any item).` : 'All of them are assigned.';
      apply.disabled = !assigned || assigned > entry.amount;
    };
    counts.forEach((input) => input.addEventListener('input', update));
    update();
    return h('details', { class: 'plan-split' },
      h('summary', null, 'Split into items'),
      h('div', { class: 'plan-split-rows' }, items.map((item, index) => h('label', null, h('span', null, item.name), counts[index]))),
      status,
      h('div', { class: 'plan-dialog-actions' }, apply));
  }

  const form = h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      const { scope, id } = parseWhat(what.value);
      let startMin = null;
      let endMin = null;
      if (timed.checked) {
        startMin = parseTime(start.value);
        endMin = parseTime(end.value);
        if (endMin <= startMin) {
          end.setCustomValidity('The end needs to be after the start.');
          end.reportValidity();
          return;
        }
      }
      if (measure === 'minutes' && !timed.checked && duration() < 5) {
        minutes.setCustomValidity('Plan at least 5 minutes.');
        minutes.reportValidity();
        minutes.addEventListener('input', () => minutes.setCustomValidity(''), { once: true });
        return;
      }
      // Ask once: the task keeps the item from now on.
      if (!countsUnder.hidden) {
        const itemId = await chooser.choose();
        if (!itemId) return;
        if (await attempt(() => api.patch(`/api/tasks/${id}`, { item_id: itemId })) === undefined) return;
        const task = ctx.tasks.find((t) => t.id === id);
        if (task) task.item_id = itemId;
      }
      const body = {
        day: day.value,
        scope,
        group_id: scope === 'group' ? id : null,
        item_id: scope === 'item' ? id : null,
        task_id: scope === 'task' ? id : null,
        measure,
        amount: measure === 'pomodoros' ? Number(count.value) : measure === 'minutes' ? duration() : null,
        start_min: startMin,
        end_min: endMin,
      };
      const key = targetKey(body);
      if (ctx.settings.planMeasures?.[key] !== measure) {
        attempt(() => ctx.saveSetting({ planMeasures: { ...ctx.settings.planMeasures, [key]: measure } }));
      }
      dialog.close();
      await onSave(body);
    },
  },
  h('h2', null, existing ? 'Edit plan' : 'Plan'),
  h('label', { class: 'plan-field' }, h('span', null, 'Day'), day),
  h('label', { class: 'plan-field' }, h('span', null, 'What'), what),
  countsUnder,
  h('div', { class: 'plan-field' }, h('span', null, 'Measure'), measureRow),
  amountRow,
  h('label', { class: 'plan-check' }, timed, 'At a set time'),
  times,
  existing && onSplit && entry.scope === 'group' && entry.measure === 'pomodoros' ? splitSection() : null,
  h('div', { class: 'plan-dialog-actions' },
    existing ? confirmButton('Delete', async () => {
      dialog.close();
      await onDelete();
    }) : null,
    h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => dialog.close() }, 'Cancel'),
    h('button', { type: 'submit', class: 'btn btn-primary' }, existing ? 'Save' : 'Add')));

  if (!ctx.items.some((item) => !item.archived)) {
    showToast('Add an item in Settings to start planning.');
    onClose?.();
    return;
  }

  dialog.append(form);
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.();
  });
  document.body.append(dialog);
  sync();
  fitEnd();
  dialog.showModal();
  what.focus();
}
