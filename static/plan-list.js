// The Plan page's list layout: one row per day, with each entry as a chip.
// It shows the same plan as the calendar and edits it in the same window.

import {
  addDays, api, attempt, dayKey, h, startOfToday, startOfWeek,
} from './common.js';
import { onSaved } from './engine.js';
import { openPlanEditor } from './plan-editor.js';
import {
  daySummary, dayTitle, entryChip, entryTarget, loadWeek, makeDraggable, plannedText, planProgress, splitPlan, weekLabel,
} from './plan-shared.js';

// Entries without a time first, then by time.
const byTime = (a, b) => (a.start_min ?? -1) - (b.start_min ?? -1) || a.position - b.position || a.id - b.id;

export async function mount(root, ctx, state) {
  let entries = [];
  let sessions = [];
  let progress = new Map();

  const weekStart = () => startOfWeek(state.day);

  async function load() {
    ({ entries, sessions } = await loadWeek(ctx, weekStart()));
    entries.sort(byTime);
    progress = planProgress(ctx, entries, sessions);
    return entries;
  }

  async function save(action) {
    await attempt(action);
    await attempt(load);
    render();
  }

  async function goTo(day) {
    state.day = day;
    if (await attempt(load) === undefined) return;
    render();
  }

  function openEditor(entry) {
    openPlanEditor({
      ctx,
      entry,
      weekStart: weekStart(),
      onSave: (body) => save(() => (entry.id != null ? api.patch(`/api/plans/${entry.id}`, body) : api.post('/api/plans', body))),
      onDelete: () => save(() => api.del(`/api/plans/${entry.id}`)),
      onSplit: (parts) => save(() => splitPlan(ctx, entry, parts)),
    });
  }

  async function toggleTask(entry) {
    const task = entryTarget(ctx, entry).task;
    if (!task) return;
    if (await attempt(() => api.patch(`/api/tasks/${task.id}`, { done: !task.done })) === undefined) return;
    ctx.tasks = await api.get('/api/tasks');
    progress = planProgress(ctx, entries, sessions);
    render();
  }

  function dayRow(date) {
    const key = dayKey(date);
    const today = startOfToday();
    const todayKey = dayKey(today);
    const isToday = key === todayKey;
    const summary = daySummary(ctx, key, entries, progress, key > todayKey);
    return h('section', {
      class: ['plan-day', isToday && 'plan-today', date < today && 'plan-past'].filter(Boolean).join(' '),
      'aria-label': dayTitle(date),
      // Drop a chip here to move it to this day (it keeps its time, if it has one).
      'data-drop-day': key,
      'data-drop-kind': 'untimed',
    },
    h('div', { class: 'plan-day-head' },
      h('h2', null, dayTitle(date)),
      isToday ? h('span', { class: 'plan-tag' }, 'Today') : null,
      h('span', { class: 'plan-total' }, summary || 'Nothing planned')),
    h('div', { class: 'plan-chips' },
      entries.filter((entry) => entry.day === key).map((entry) => {
        const chip = entryChip(
          ctx, entry, key <= todayKey || entry.measure === 'tick' ? (progress.get(entry.id) ?? 0) : 0,
          { onOpen: openEditor, onToggle: toggleTask },
        );
        makeDraggable(chip, (target) => {
          if (target.dataset.dropDay !== entry.day) save(() => api.patch(`/api/plans/${entry.id}`, { day: target.dataset.dropDay }));
        });
        return chip;
      }),
      ctx.items.some((item) => !item.archived) ? h('button', {
        type: 'button',
        class: 'plan-chip plan-add',
        'aria-label': `Add to ${dayTitle(date)}`,
        onclick: () => openEditor({ day: key, start_min: null, end_min: null }),
      }, '+ Add') : null));
  }

  function render() {
    const start = weekStart();
    const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));

    const thisWeek = startOfWeek(startOfToday());

    root.replaceChildren(
      h('div', { class: 'plan-nav' },
        h('button', {
          type: 'button', class: 'btn btn-quiet', 'aria-label': 'Previous week', onclick: () => goTo(addDays(start, -7)),
        }, '‹'),
        h('strong', { class: 'plan-week', 'aria-live': 'polite' }, weekLabel(start)),
        h('button', {
          type: 'button', class: 'btn btn-quiet', 'aria-label': 'Next week', onclick: () => goTo(addDays(start, 7)),
        }, '›'),
        start.getTime() === thisWeek.getTime()
          ? null
          : h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => goTo(startOfToday()) }, 'This week'),
        h('span', { class: 'plan-total' }, plannedText(entries))),
      // replaceChildren would print null as text, so an empty string stands in.
      ctx.items.some((item) => !item.archived)
        ? ''
        : h('p', { class: 'hint' }, 'Add an item in Settings to start planning.'),
      h('div', { class: 'plan-days' }, days.map(dayRow)),
    );
  }

  const stopListening = onSaved(async () => {
    if (await attempt(load) !== undefined) render();
  });

  await load();
  render();
  return stopListening;
}
