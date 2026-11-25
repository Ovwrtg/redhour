// Pieces shared by the Plan page's two layouts, the calendar and the list.
//
// A plan entry has a scope (a group, an item or a task) and a measure
// (finished Pomodoros, minutes of recorded time, or a task's tick). See DESIGN.md.

import {
  addDays, api, DAY_END_MIN, DAY_ROLLOVER_HOUR, DAY_START_MIN, dayKey, fmtDuration, fmtTimeOfDay, fmtTimeRange, h, plural,
  studyDay,
} from './common.js';

// A planning day runs from the day-start hour to the same hour the next night.
// Times are minutes after midnight at the start of the day, so 01:00 that
// night is 25 * 60. (Both values come from common.js and follow the setting.)
export { DAY_END_MIN, DAY_START_MIN } from './common.js';

export const dayTitle = (date) => date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export function weekLabel(start) {
  const end = addDays(start, 6);
  const sameMonth = start.getMonth() === end.getMonth();
  const from = start.toLocaleDateString(undefined, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
  const to = end.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${from} – ${to}`;
}

// 1500 → "01:00", or "1:00 AM" in 12-hour time (see Settings).
// short writes whole hours in 12-hour time as "1 AM", for the calendar's hour labels.
export function fmtMinutes(minutes, { short = false } = {}) {
  const wrapped = minutes % (24 * 60);
  return fmtTimeOfDay(Math.floor(wrapped / 60), wrapped % 60, { short });
}

// A start and end as "09:00–10:30", or "9:00–10:30 AM".
export const fmtMinutesRange = (start, end) => fmtTimeRange(fmtMinutes(start), fmtMinutes(end));

// 1500 → "01:00" always, because time boxes (<input type="time">) only take 24-hour values.
export function inputTime(minutes) {
  const wrapped = minutes % (24 * 60);
  return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

// "01:00" → 1500, because 1 AM belongs to the night of the day before.
export function parseTime(text) {
  const [hours, minutes] = text.split(':').map(Number);
  const value = hours * 60 + minutes;
  return value < DAY_START_MIN ? value + 24 * 60 : value;
}

// How long a number of Pomodoros takes with your usual preset, breaks between them included.
export function suggestedMinutes(ctx, pomodoros) {
  const preset = ctx.presets.find((p) => p.id === ctx.settings.lastPresetId) ?? ctx.presets[0];
  const focus = preset?.focus_min ?? 25;
  const rest = preset?.break_min ?? 5;
  return Math.ceil((pomodoros * focus + (pomodoros - 1) * rest) / 5) * 5;
}

// The other way round: how many Pomodoros fit in this many minutes (at least one).
export function pomodorosIn(ctx, minutes) {
  let count = 1;
  while (count < 50 && suggestedMinutes(ctx, count + 1) <= minutes) count += 1;
  return count;
}

// ---- what an entry is about ---------------------------------------------------

const colourOf = (group) => (group ? `var(--series-${group.color})` : 'var(--muted)');

// The name and colour of what a plan entry is for.
export function entryTarget(ctx, entry) {
  if (entry.scope === 'group') {
    const group = ctx.groups.find((g) => g.id === entry.group_id);
    return { name: group?.name ?? 'Unknown group', colour: colourOf(group), kind: 'group' };
  }
  if (entry.scope === 'task') {
    const task = ctx.tasks.find((t) => t.id === entry.task_id);
    const item = ctx.items.find((i) => i.id === task?.item_id);
    return {
      name: task?.title ?? 'Deleted task',
      colour: colourOf(ctx.groups.find((g) => g.id === item?.group_id)),
      kind: 'task',
      task,
    };
  }
  const item = ctx.items.find((i) => i.id === entry.item_id);
  return { name: item?.name ?? 'Unknown item', colour: colourOf(ctx.groups.find((g) => g.id === item?.group_id)), kind: 'item' };
}

// The name and colour of a recorded Pomodoro or stopwatch run.
export function workDetails(ctx, session) {
  const item = ctx.items.find((i) => i.id === session.item_id);
  return { name: item?.name ?? 'Unknown item', colour: colourOf(ctx.groups.find((g) => g.id === item?.group_id)) };
}

// The key under which the planner remembers how something was last measured.
export const targetKey = (entry) => `${entry.scope}:${entry.scope === 'group' ? entry.group_id : entry.scope === 'item' ? entry.item_id : entry.task_id}`;

// "3 × ", "1 h 30 ", or nothing for a tick.
export function amountText(entry) {
  if (entry.measure === 'pomodoros') return `${entry.amount} × `;
  if (entry.measure === 'minutes') return `${fmtDuration(entry.amount * 60)} `;
  return '';
}

export function entryLabel(ctx, entry) {
  const { name, kind } = entryTarget(ctx, entry);
  const what = kind === 'group' ? `any ${name} item` : name;
  if (entry.measure === 'tick') return `Do: ${what}`;
  if (entry.measure === 'minutes') return `${fmtDuration(entry.amount * 60)} of ${what}`;
  return `${plural(entry.amount, 'pomodoro')} of ${what}`;
}

// ---- planned vs done ----------------------------------------------------------

function matches(ctx, entry, session) {
  if (entry.scope === 'task') return session.task_id === entry.task_id;
  if (entry.scope === 'item') return session.item_id === entry.item_id;
  return ctx.items.find((item) => item.id === session.item_id)?.group_id === entry.group_id;
}

const SPECIFIC_FIRST = { task: 0, item: 1, group: 2 };

// How far each entry has got, as a Map of entry id → Pomodoros, minutes, or 1 when ticked.
// Within each measure, recorded work fills the most specific plan it fits first (task, then
// item, then group), so nothing is counted twice. Whatever is left over goes to the most
// specific match, which can then show more than planned.
export function planProgress(ctx, entries, sessions) {
  const progress = new Map(entries.map((entry) => [entry.id, 0]));
  const days = new Set(entries.map((entry) => entry.day));
  for (const day of days) {
    const plans = entries.filter((entry) => entry.day === day)
      .sort((a, b) => SPECIFIC_FIRST[a.scope] - SPECIFIC_FIRST[b.scope] || (a.start_min ?? -1) - (b.start_min ?? -1) || a.position - b.position);
    const work = sessions.filter((session) => session.day === day).sort((a, b) => a.started_at - b.started_at);
    for (const measure of ['pomodoros', 'minutes']) {
      const candidates = plans.filter((entry) => entry.measure === measure);
      if (!candidates.length) continue;
      for (const session of work) {
        let left = measure === 'pomodoros'
          ? Number(session.mode === 'pomodoro' && Boolean(session.completed))
          : session.focus_seconds / 60;
        const fits = left ? candidates.filter((entry) => matches(ctx, entry, session)) : [];
        for (const entry of fits) {
          const take = Math.min(left, Math.max(0, entry.amount - progress.get(entry.id)));
          progress.set(entry.id, progress.get(entry.id) + take);
          left -= take;
          if (left <= 0) break;
        }
        if (left > 0 && fits.length) progress.set(fits[0].id, progress.get(fits[0].id) + left);
      }
    }
    for (const entry of plans.filter((e) => e.measure === 'tick')) {
      progress.set(entry.id, entryTarget(ctx, entry).task?.done ? 1 : 0);
    }
  }
  return progress;
}

export const isComplete = (entry, done) => done >= (entry.measure === 'tick' ? 1 : entry.amount);

// "1/3", "1 h 10 / 2 h" or "" for ticks (their checkbox says it).
export function progressText(entry, done) {
  if (entry.measure === 'pomodoros') return `${done}/${entry.amount}`;
  if (entry.measure === 'minutes') return `${done ? fmtDuration(Math.round(done) * 60) : '0m'} / ${fmtDuration(entry.amount * 60)}`;
  return '';
}

// What's planned, in one line: "4 planned", or "4 · 2h · 1 to-do planned" when a day
// mixes Pomodoros, time and to-dos (a bare number is Pomodoros). How far each plan
// has got shows on the plan itself.
export function plannedText(entries) {
  const pomodoros = entries.filter((e) => e.measure === 'pomodoros').reduce((sum, e) => sum + e.amount, 0);
  const minutes = entries.filter((e) => e.measure === 'minutes').reduce((sum, e) => sum + e.amount, 0);
  const todos = entries.filter((e) => e.measure === 'tick').length;
  const parts = [
    pomodoros ? String(pomodoros) : '',
    minutes ? fmtDuration(minutes * 60) : '',
    todos ? plural(todos, 'to-do') : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} planned` : '';
}

// A day's header: what's planned, with a ✓ once all of it is done.
export function daySummary(ctx, key, entries, progress, future) {
  const plans = entries.filter((entry) => entry.day === key);
  const text = plannedText(plans);
  const allDone = !future && plans.length && plans.every((entry) => isComplete(entry, progress.get(entry.id) ?? 0));
  return allDone ? `${text} ✓` : text;
}

// ---- splitting ---------------------------------------------------------------------

// Splits "N × a group" into Pomodoros of some of its items: parts is [{ item_id, amount }].
// A timed entry's parts follow one another from its start time. For a goal's entry, the
// server takes each new item plan from it, as it does for any plan you add. Your own
// group entry is shrunk here instead (the goal's entry is left alone: you're only
// reshuffling your own plan), and goes if nothing is left.
export async function splitPlan(ctx, entry, parts) {
  let at = entry.start_min;
  for (const { item_id: itemId, amount } of parts) {
    let times = { start_min: null, end_min: null };
    if (at != null && at < DAY_END_MIN) {
      times = { start_min: at, end_min: Math.min(DAY_END_MIN, at + suggestedMinutes(ctx, amount)) };
      at = times.end_min;
    }
    await api.post('/api/plans', {
      day: entry.day, scope: 'item', item_id: itemId, measure: 'pomodoros', amount, ...times, take_from_goals: Boolean(entry.goal_id),
    });
  }
  if (entry.goal_id) return true;
  const left = entry.amount - parts.reduce((sum, part) => sum + part.amount, 0);
  if (left > 0) await api.patch(`/api/plans/${entry.id}`, { amount: left });
  else await api.del(`/api/plans/${entry.id}`);
  return true;
}

// ---- loading ------------------------------------------------------------------

// A week's plans and recorded work. The week's work runs from the day-start hour on
// Monday to the same hour a week later, and each piece is given its planning day.
export async function loadWeek(ctx, start) {
  const since = new Date(start.getFullYear(), start.getMonth(), start.getDate(), DAY_ROLLOVER_HOUR).getTime();
  const until = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, DAY_ROLLOVER_HOUR).getTime();
  const [entries, work] = await Promise.all([
    api.get(`/api/plans?from=${dayKey(start)}&to=${dayKey(addDays(start, 7))}`),
    api.get(`/api/sessions?since=${since}&until=${until}`),
  ]);
  return {
    entries,
    sessions: work.map((session) => ({ ...session, day: dayKey(studyDay(new Date(session.started_at))) })),
  };
}

// ---- chips --------------------------------------------------------------------

// An entry shown as a chip (the list layout, and the calendar's "No time" row).
// A to-do gets a checkbox that ticks the task off directly.
export function entryChip(ctx, entry, done, { onOpen, onToggle, compact = false }) {
  const { name, colour } = entryTarget(ctx, entry);
  const complete = isComplete(entry, done);
  const progress = progressText(entry, done);
  const open = h('button', {
    type: 'button',
    class: 'plan-chip-open',
    'aria-label': `${entryLabel(ctx, entry)}${entry.goal_id ? ', from your daily goal' : ''}${progress ? `, ${progress} done` : ''}. Edit`,
    title: entry.goal_id
      ? `${entryLabel(ctx, entry)}\nAdded by your daily goal. Delete it from this day if you like: the goal still counts.`
      : entryLabel(ctx, entry),
    onclick: () => onOpen(entry),
  },
  entry.start_min == null || compact ? null : h('span', { class: 'plan-time' }, `${fmtMinutes(entry.start_min)} `),
  entry.measure === 'tick' ? null : h('span', { class: 'plan-count' }, amountText(entry).trim()),
  h('span', { class: 'plan-name' }, name),
  entry.goal_id ? h('span', { class: 'plan-goal-tag', 'aria-hidden': 'true' }, 'goal') : null,
  progress ? h('span', { class: 'plan-progress' }, progress) : null);

  return h('span', {
    class: ['plan-chip', compact && 'cal-chip', complete && 'plan-complete', entry.scope === 'group' && 'plan-group'].filter(Boolean).join(' '),
    style: `--chip:${colour}`,
  },
  entry.measure === 'tick' ? h('input', {
    type: 'checkbox',
    class: 'plan-tick',
    checked: complete,
    'aria-label': `${name}: done`,
    onchange: () => onToggle(entry),
  }) : null,
  open);
}

// ---- dragging chips -------------------------------------------------------------

// Places a plan can be dropped on carry data-drop-day (the day) and data-drop-kind:
// "untimed" (a day's "No time" row or a list row) or "time" (a calendar column).
export function dropTargetAt(x, y) {
  return document.elementFromPoint(x, y)?.closest('[data-drop-day]') ?? null;
}

export function markDropTarget(target) {
  document.querySelectorAll('.plan-drop').forEach((node) => node.classList.remove('plan-drop'));
  target?.classList.add('plan-drop');
}

// The click that ends a drag shouldn't also open the plan.
export function swallowNextClick() {
  const swallow = (event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}

// Lets a chip be dragged to another day, or in the calendar onto a time. Mouse and
// pen only: on a touch screen a press scrolls the page, and a tap opens the plan.
// onDrop(target, event) is called with the drop target (see dropTargetAt).
export function makeDraggable(chip, onDrop) {
  chip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.pointerType === 'touch' || event.target.closest('input')) return;
    event.preventDefault();
    const from = { x: event.clientX, y: event.clientY };
    let ghost = null;

    const move = (moveEvent) => {
      if (!ghost) {
        if (Math.hypot(moveEvent.clientX - from.x, moveEvent.clientY - from.y) < 5) return;
        ghost = chip.cloneNode(true);
        ghost.classList.add('plan-chip-ghost');
        document.body.append(ghost);
        chip.classList.add('plan-chip-moving');
      }
      ghost.style.left = `${moveEvent.clientX + 10}px`;
      ghost.style.top = `${moveEvent.clientY + 6}px`;
      markDropTarget(dropTargetAt(moveEvent.clientX, moveEvent.clientY));
    };
    const finish = (endEvent, cancelled) => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
      if (!ghost) return;
      ghost.remove();
      chip.classList.remove('plan-chip-moving');
      markDropTarget(null);
      swallowNextClick();
      const target = cancelled ? null : dropTargetAt(endEvent.clientX, endEvent.clientY);
      if (target) onDrop(target, endEvent);
    };
    const up = (upEvent) => finish(upEvent, false);
    const cancel = (cancelEvent) => finish(cancelEvent, true);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
  });
}

// How long a plan's block is when it's given a time.
export function blockMinutes(ctx, entry) {
  if (entry.measure === 'pomodoros') return suggestedMinutes(ctx, entry.amount);
  if (entry.measure === 'minutes') return entry.amount;
  return 30;
}
