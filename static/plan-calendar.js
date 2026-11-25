// The Plan page's calendar layout, in the style of Google Calendar: days as
// columns and hours down the side. Entries with a time are blocks you can
// drag to move or stretch; entries without one sit in the "No time" row on top.
// Narrow screens show one day at a time.
//
// Each day is split in two: the plan on the left, and on the right the
// Pomodoros and stopwatch runs you actually recorded, which can't be moved.

import {
  addDays, api, attempt, dayKey, fmtDuration, h, plural, startOfToday, startOfWeek, workedSpans,
} from './common.js';
import { onSaved, snapshot, subscribe } from './engine.js';
import { openPlanEditor } from './plan-editor.js';
import {
  amountText, blockMinutes, DAY_END_MIN, DAY_START_MIN, daySummary, dayTitle, dropTargetAt, entryChip, entryLabel,
  entryTarget, fmtMinutes, fmtMinutesRange, isComplete, loadWeek, makeDraggable, markDropTarget, plannedText, planProgress, pomodorosIn,
  progressText, splitPlan, suggestedMinutes, weekLabel, workDetails,
} from './plan-shared.js';

const HOUR_PX = 48;
const SNAP_MIN = 15;
const SHORTEST_MIN = 15;
// Below this width the calendar shows one day instead of seven.
const NARROW_PX = 640;
// A press has to move this far before it counts as a drag rather than a click.
const DRAG_PX = 4;
// Where the hours start scrolled to, unless something is planned earlier.
const FIRST_VISIBLE_MIN = 8 * 60;

const toY = (minutes) => ((minutes - DAY_START_MIN) / 60) * HOUR_PX;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const snap = (minutes) => Math.round(minutes / SNAP_MIN) * SNAP_MIN;

// Side-by-side lanes for blocks that overlap, like a calendar app does.
function layoutLanes(list) {
  const result = new Map();
  let cluster = [];
  let laneEnds = [];
  let clusterEnd = -Infinity;
  const finishCluster = () => {
    for (const entry of cluster) result.get(entry.id).lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const entry of [...list].sort((a, b) => a.start_min - b.start_min || a.end_min - b.end_min)) {
    if (entry.start_min >= clusterEnd) {
      finishCluster();
      clusterEnd = -Infinity;
    }
    let lane = laneEnds.findIndex((end) => end <= entry.start_min);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(entry.end_min);
    } else {
      laneEnds[lane] = entry.end_min;
    }
    clusterEnd = Math.max(clusterEnd, entry.end_min);
    cluster.push(entry);
    result.set(entry.id, { lane, lanes: 1 });
  }
  finishCluster();
  return result;
}

// Where a moment falls in a given planning day, in the same minutes as plan times.
function minutesInDay(ms, key) {
  const date = new Date(ms);
  const minutes = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  // After midnight, the moment still belongs to the evening before.
  return dayKey(date) === key ? minutes : minutes + 24 * 60;
}

// Minutes into the current planning day, for the "now" line.
function nowMinutes() {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  return minutes < DAY_START_MIN ? minutes + 24 * 60 : minutes;
}

export async function mount(root, ctx, state) {
  let entries = [];
  let sessions = [];
  let progress = new Map();
  let loadedWeek = null;
  let narrow = root.clientWidth < NARROW_PX;
  let columns = [];
  let scroller = null;
  let scrollTo = null;
  // Where the running Pomodoro or stopwatch is drawn, in today's "done" lane.
  let liveLayer = null;

  const weekStart = () => startOfWeek(state.day);
  const shownDays = () => (narrow ? [state.day] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(), i)));

  async function load() {
    const start = weekStart();
    ({ entries, sessions } = await loadWeek(ctx, start));
    progress = planProgress(ctx, entries, sessions);
    loadedWeek = start.getTime();
    return entries;
  }

  async function goTo(day) {
    state.day = day;
    scrollTo = 'start';
    if (weekStart().getTime() !== loadedWeek && await attempt(load) === undefined) return;
    render();
  }

  async function save(action) {
    const ok = await attempt(action) !== undefined;
    await attempt(load);
    render();
    return ok;
  }

  // ---- editing ---------------------------------------------------------------

  function openEditor(entry) {
    openPlanEditor({
      ctx,
      entry,
      weekStart: weekStart(),
      onSave: (body) => save(() => (entry.id != null ? api.patch(`/api/plans/${entry.id}`, body) : api.post('/api/plans', body))),
      onDelete: () => save(() => api.del(`/api/plans/${entry.id}`)),
      onSplit: (parts) => save(() => splitPlan(ctx, entry, parts)),
      // The preview block from pressing an empty time goes away, saved or not.
      onClose: () => root.querySelector('.cal-ghost')?.remove(),
    });
  }

  // Ticking a to-do here ticks the task itself.
  async function toggleTask(entry) {
    const task = entryTarget(ctx, entry).task;
    if (!task) return;
    if (await attempt(() => api.patch(`/api/tasks/${task.id}`, { done: !task.done })) === undefined) return;
    ctx.tasks = await api.get('/api/tasks');
    progress = planProgress(ctx, entries, sessions);
    render();
  }

  // ---- dragging --------------------------------------------------------------

  // A chip dropped on another day's "No time" row moves there; dropped on a time,
  // it becomes a block starting there, as long as the plan needs.
  function dropEntry(entry, target, event) {
    const day = target.dataset.dropDay;
    if (target.dataset.dropKind === 'time') {
      const length = Math.min(blockMinutes(ctx, entry), DAY_END_MIN - DAY_START_MIN);
      const at = DAY_START_MIN + ((event.clientY - target.getBoundingClientRect().top) / HOUR_PX) * 60;
      const start = clamp(snap(at), DAY_START_MIN, DAY_END_MIN - length);
      save(() => api.patch(`/api/plans/${entry.id}`, { day, start_min: start, end_min: start + length }));
    } else if (day !== entry.day || entry.start_min != null) {
      save(() => api.patch(`/api/plans/${entry.id}`, { day, start_min: null, end_min: null }));
    }
  }

  function columnAt(x) {
    return columns.find(({ node }) => {
      const box = node.getBoundingClientRect();
      return x >= box.left && x < box.right;
    });
  }

  // Mouse and pen drag blocks around. On touch, a press scrolls and a tap opens the editor.
  function pressBlock(event, entry, node, timeText) {
    if (event.button !== 0 || event.target.closest('input')) return;
    const resizing = event.target.classList.contains('cal-resize');
    const canDrag = event.pointerType !== 'touch';
    const from = { x: event.clientX, y: event.clientY };
    const length = entry.end_min - entry.start_min;
    const moved = { day: entry.day, start: entry.start_min, end: entry.end_min };
    let dragging = false;
    // Set while the block is held over a "No time" row, where dropping it removes its time.
    let untimedTarget = null;
    if (canDrag) {
      event.preventDefault();
      node.setPointerCapture(event.pointerId);
    }

    const onMove = (move) => {
      if (!canDrag) return;
      const dy = move.clientY - from.y;
      if (!dragging && Math.hypot(move.clientX - from.x, dy) < DRAG_PX) return;
      dragging = true;
      node.classList.add('cal-dragging');
      const over = dropTargetAt(move.clientX, move.clientY);
      untimedTarget = !resizing && over?.dataset.dropKind === 'untimed' ? over : null;
      markDropTarget(untimedTarget);
      const shift = snap((dy / HOUR_PX) * 60);
      if (resizing) {
        moved.end = clamp(entry.end_min + shift, entry.start_min + SHORTEST_MIN, DAY_END_MIN);
      } else {
        moved.start = clamp(entry.start_min + shift, DAY_START_MIN, DAY_END_MIN - length);
        moved.end = moved.start + length;
        const column = columnAt(move.clientX);
        if (column && column.key !== moved.day) {
          moved.day = column.key;
          column.node.append(node);
        }
      }
      node.style.top = `${toY(moved.start)}px`;
      node.style.height = `${toY(moved.end) - toY(moved.start) - 2}px`;
      node.style.left = '0';
      node.style.width = 'calc(var(--plan-w) - 4px)';
      timeText.textContent = fmtMinutesRange(moved.start, moved.end);
    };

    const finish = (cancelled) => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      markDropTarget(null);
      if (cancelled) {
        if (dragging) render();
        return;
      }
      if (!dragging) {
        openEditor(entry);
        return;
      }
      if (untimedTarget) {
        save(() => api.patch(`/api/plans/${entry.id}`, { day: untimedTarget.dataset.dropDay, start_min: null, end_min: null }));
        return;
      }
      const unchanged = moved.day === entry.day && moved.start === entry.start_min && moved.end === entry.end_min;
      if (unchanged) {
        render();
        return;
      }
      // A plan measured in time grows and shrinks with its block (the server sees to that).
      save(() => api.patch(`/api/plans/${entry.id}`, { day: moved.day, start_min: moved.start, end_min: moved.end }));
    };
    const onUp = () => finish(false);
    const onCancel = () => finish(true);
    // Listening on the whole page, because moving the block into another day's column
    // makes the browser let go of it, and the release can land outside the block.
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
  }

  // What the preview block says: Pomodoros, or a length if you usually plan
  // your current item in time.
  function previewText(minutes) {
    const usual = ctx.settings.planMeasures?.[`item:${ctx.settings.lastItemId}`];
    return usual === 'minutes' ? fmtDuration(minutes * 60) : plural(pomodorosIn(ctx, minutes), 'pomodoro');
  }

  // Pressing an empty time shows a new block there straight away, like
  // a calendar app. Dragging stretches it; letting go opens the editor.
  function pressEmpty(event, key, column) {
    if (event.button !== 0) return;
    const touch = event.pointerType === 'touch';
    const minuteAt = (y) => DAY_START_MIN + ((y - column.getBoundingClientRect().top) / HOUR_PX) * 60;
    const anchor = clamp(Math.floor(minuteAt(event.clientY) / SNAP_MIN) * SNAP_MIN, DAY_START_MIN, DAY_END_MIN - SHORTEST_MIN);
    const from = event.clientY;
    const span = { start: anchor, end: Math.min(DAY_END_MIN, anchor + suggestedMinutes(ctx, 1)) };
    let stretched = false;

    const title = h('div', { class: 'cal-block-title' });
    const sub = h('div', { class: 'cal-block-sub' });
    const ghost = h('div', { class: 'cal-block cal-ghost', 'aria-hidden': 'true' }, title, sub);
    const draw = () => {
      const top = toY(span.start);
      ghost.style.top = `${top}px`;
      ghost.style.height = `${Math.max(16, toY(span.end) - top - 2)}px`;
      ghost.classList.toggle('cal-compact', toY(span.end) - top < 38);
      title.textContent = previewText(span.end - span.start);
      sub.textContent = fmtMinutesRange(span.start, span.end);
    };
    const showGhost = () => {
      root.querySelector('.cal-ghost')?.remove();
      draw();
      column.append(ghost);
    };

    // On touch, the press might be the start of a scroll, so wait for the tap to finish.
    if (!touch) {
      event.preventDefault();
      column.setPointerCapture(event.pointerId);
      showGhost();
    }

    const onMove = (move) => {
      if (touch) return;
      if (!stretched && Math.abs(move.clientY - from) < DRAG_PX) return;
      stretched = true;
      const at = clamp(snap(minuteAt(move.clientY)), DAY_START_MIN, DAY_END_MIN);
      if (at > anchor) {
        span.start = anchor;
        span.end = Math.max(at, anchor + SHORTEST_MIN);
      } else {
        span.start = at;
        span.end = anchor + SHORTEST_MIN;
      }
      draw();
    };
    const finish = (cancelled) => {
      column.removeEventListener('pointermove', onMove);
      column.removeEventListener('pointerup', onUp);
      column.removeEventListener('pointercancel', onCancel);
      if (cancelled) {
        ghost.remove();
        return;
      }
      if (touch) showGhost();
      openEditor({
        day: key,
        start_min: span.start,
        end_min: span.end,
        amount: pomodorosIn(ctx, span.end - span.start),
        endChosen: stretched,
      });
    };
    const onUp = () => finish(false);
    const onCancel = () => finish(true);
    column.addEventListener('pointermove', onMove);
    column.addEventListener('pointerup', onUp);
    column.addEventListener('pointercancel', onCancel);
  }

  // ---- drawing ---------------------------------------------------------------

  function timedBlock(entry, lane, showProgress) {
    const { name, colour } = entryTarget(ctx, entry);
    const done = progress.get(entry.id) ?? 0;
    const complete = isComplete(entry, done);
    const top = toY(entry.start_min);
    const height = Math.max(16, toY(entry.end_min) - top - 2);
    const timeText = h('span', null, fmtMinutesRange(entry.start_min, entry.end_min));
    const status = progressText(entry, done);
    const node = h('div', {
      class: [
        'cal-block', height < 36 && 'cal-compact', entry.scope === 'group' && 'cal-group', complete && 'cal-complete',
      ].filter(Boolean).join(' '),
      style: `top:${top}px;height:${height}px;left:calc(${lane.lane} * var(--plan-w) / ${lane.lanes});`
        + `width:calc(var(--plan-w) / ${lane.lanes} - 4px);--block:${colour}`,
      role: 'button',
      tabindex: 0,
      'aria-label': `${entryLabel(ctx, entry)}, ${fmtMinutes(entry.start_min)} to ${fmtMinutes(entry.end_min)}`
        + `${showProgress && status ? `, ${status} done` : ''}. Edit`,
      onkeydown: (event) => {
        if (event.target !== node) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openEditor(entry);
        }
      },
    },
    h('div', { class: 'cal-block-title' },
      entry.measure === 'tick' ? h('input', {
        type: 'checkbox', class: 'plan-tick', checked: complete, 'aria-label': `${name}: done`, onchange: () => toggleTask(entry),
      }) : null,
      h('span', null, `${amountText(entry)}${name}`)),
    h('div', { class: 'cal-block-sub' }, timeText,
      showProgress && status ? h('span', { class: 'cal-progress' }, ` · ${status}`) : null),
    h('div', { class: 'cal-resize', 'aria-hidden': 'true' }));
    node.addEventListener('pointerdown', (event) => pressBlock(event, entry, node, timeText));
    return node;
  }

  // What you actually did, drawn like the Today panel: one piece per stretch
  // of work, with a dotted line across each pause.
  function doneBlocks(key) {
    const nodes = [];
    for (const session of sessions.filter((s) => s.day === key)) {
      const { name, colour } = workDetails(ctx, session);
      const stopwatch = session.mode === 'stopwatch';
      const unfinished = !stopwatch && !session.completed;
      const pausedSec = Math.round((session.ended_at - session.started_at) / 1000) - session.focus_seconds;
      const start = minutesInDay(session.started_at, key);
      const end = minutesInDay(session.ended_at, key);
      const title = [
        `${name}: ${fmtDuration(session.focus_seconds)}${stopwatch ? ' (stopwatch run)' : ''}${unfinished ? ' (unfinished Pomodoro)' : ''}`,
        fmtMinutesRange(Math.floor(start), Math.floor(end)),
        pausedSec >= 60 ? `Paused ${fmtDuration(pausedSec)}` : '',
        session.note,
      ].filter(Boolean).join('\n');
      let previousEnd = null;
      let labelled = false;
      for (const [from, to] of workedSpans(session.started_at, session.ended_at, session.pauses ?? [])) {
        const top = toY(clamp(minutesInDay(from, key), DAY_START_MIN, DAY_END_MIN));
        const bottom = toY(clamp(minutesInDay(to, key), DAY_START_MIN, DAY_END_MIN));
        if (previousEnd != null) {
          nodes.push(h('div', {
            class: 'cal-done-gap', style: `top:${previousEnd}px;height:${top - previousEnd}px;--block:${colour}`,
          }));
        }
        const height = Math.max(3, bottom - top - 1);
        const showName = !labelled && height >= 15;
        labelled ||= showName;
        nodes.push(h('div', {
          class: ['cal-done', stopwatch && 'cal-done-stopwatch', unfinished && 'cal-done-partial'].filter(Boolean).join(' '),
          style: `top:${top}px;height:${height}px;--block:${colour}`,
          title,
        }, showName ? h('span', null, name) : null));
        previousEnd = bottom;
      }
    }
    return nodes;
  }

  // The Pomodoro or stopwatch running right now, filling in as it goes, like the
  // Today panel. It's drawn from the timer itself, so it moves every tick.
  function drawLive(frame) {
    if (!liveLayer) return;
    const run = frame.run;
    if (!run || !['focus', 'overtime', 'stopwatch'].includes(frame.phase)) {
      liveLayer.replaceChildren();
      return;
    }
    const key = dayKey(startOfToday());
    const now = Date.now();
    const { name, colour } = workDetails(ctx, { item_id: run.itemId });
    const nodes = [];
    let previousEnd = null;
    const spans = workedSpans(run.startedAt, run.pausedAt ?? now, run.pauses ?? []);
    spans.forEach(([from, to], index) => {
      const top = toY(clamp(minutesInDay(from, key), DAY_START_MIN, DAY_END_MIN));
      const bottom = toY(clamp(minutesInDay(to, key), DAY_START_MIN, DAY_END_MIN));
      if (previousEnd != null) {
        nodes.push(h('div', { class: 'cal-done-gap', style: `top:${previousEnd}px;height:${top - previousEnd}px;--block:${colour}` }));
      }
      const height = Math.max(3, bottom - top - 1);
      nodes.push(h('div', {
        class: ['cal-done', 'cal-live', frame.phase === 'stopwatch' && 'cal-done-stopwatch'].filter(Boolean).join(' '),
        style: `top:${top}px;height:${height}px;--block:${colour}`,
        title: `${name}: running now${frame.paused ? ' (paused)' : ''}`,
      }, index === 0 && height >= 15 ? h('span', null, name) : null));
      previousEnd = bottom;
    });
    // While paused, a dotted line grows from the pause to now.
    if (run.pausedAt && previousEnd != null) {
      const nowY = toY(clamp(minutesInDay(now, key), DAY_START_MIN, DAY_END_MIN));
      nodes.push(h('div', { class: 'cal-done-gap', style: `top:${previousEnd}px;height:${Math.max(0, nowY - previousEnd)}px;--block:${colour}` }));
    }
    liveLayer.replaceChildren(...nodes);
  }

  function dayColumn(date, todayKey) {
    const key = dayKey(date);
    const timed = entries.filter((entry) => entry.day === key && entry.start_min != null);
    const lanes = layoutLanes(timed);
    const node = h('div', {
      class: key === todayKey ? 'cal-col cal-col-today' : 'cal-col',
      style: `height:${toY(DAY_END_MIN)}px;background-size:100% ${HOUR_PX}px`,
      'data-drop-day': key,
      'data-drop-kind': 'time',
    }, timed.map((entry) => timedBlock(entry, lanes.get(entry.id), key <= todayKey)));
    // Days still to come have nothing done yet, so they don't get the lane.
    if (key <= todayKey) {
      const lane = h('div', { class: 'cal-done-lane', 'aria-hidden': 'true' }, doneBlocks(key));
      if (key === todayKey) {
        liveLayer = h('div');
        lane.append(liveLayer);
      }
      node.append(lane);
    }

    node.addEventListener('pointerdown', (event) => {
      if (event.target === node) pressEmpty(event, key, node);
    });

    if (key === todayKey) node.append(h('div', { class: 'cal-now', style: `top:${toY(nowMinutes())}px` }));
    columns.push({ key, node });
    return node;
  }

  function render() {
    const days = shownDays();
    const todayKey = dayKey(startOfToday());
    const canPlan = ctx.items.some((item) => !item.archived);
    const style = `--days:${days.length}`;
    const previousScroll = scroller?.scrollTop ?? 0;
    columns = [];
    liveLayer = null;

    const head = h('div', { class: 'cal-row cal-head', style },
      h('div', { class: 'cal-corner' }),
      days.map((date) => {
        const key = dayKey(date);
        return h('div', { class: key === todayKey ? 'cal-day cal-day-today' : 'cal-day' },
          h('span', { class: 'cal-weekday' }, date.toLocaleDateString(undefined, { weekday: 'short' })),
          h('span', { class: 'cal-date' }, date.getDate()),
          h('span', { class: 'plan-total' }, daySummary(ctx, key, entries, progress, key > todayKey)));
      }));

    const allDay = h('div', { class: 'cal-row cal-allday', style },
      h('div', { class: 'cal-corner cal-gutter-label' }, 'No time'),
      days.map((date) => {
        const key = dayKey(date);
        return h('div', { class: 'cal-allday-cell', 'data-drop-day': key, 'data-drop-kind': 'untimed' },
          entries.filter((entry) => entry.day === key && entry.start_min == null).map((entry) => {
            const chip = entryChip(
              ctx, entry, key <= todayKey || entry.measure === 'tick' ? (progress.get(entry.id) ?? 0) : 0,
              { onOpen: openEditor, onToggle: toggleTask, compact: true },
            );
            makeDraggable(chip, (target, event) => dropEntry(entry, target, event));
            return chip;
          }),
          canPlan ? h('button', {
            type: 'button',
            class: 'cal-add',
            'aria-label': `Plan something on ${dayTitle(date)} without a time`,
            onclick: () => openEditor({ day: key, start_min: null, end_min: null }),
          }, '+') : null);
      }));

    const hours = [];
    for (let minutes = DAY_START_MIN; minutes < DAY_END_MIN; minutes += 60) {
      hours.push(h('div', { class: 'cal-hour', style: `top:${toY(minutes)}px` }, minutes === DAY_START_MIN ? '' : fmtMinutes(minutes, { short: true })));
    }
    scroller = h('div', { class: 'cal-scroll' },
      h('div', { class: 'cal-row cal-grid', style },
        h('div', { class: 'cal-gutter', style: `height:${toY(DAY_END_MIN)}px` }, hours),
        days.map((date) => dayColumn(date, todayKey))));

    const weekShown = weekStart();
    const onToday = narrow ? dayKey(state.day) === todayKey : weekShown.getTime() === startOfWeek(startOfToday()).getTime();
    const stepDays = narrow ? 1 : 7;
    const shownKeys = new Set(days.map(dayKey));
    const shownEntries = entries.filter((entry) => shownKeys.has(entry.day));


    root.replaceChildren(
      h('div', { class: 'plan-nav' },
        h('button', {
          type: 'button', class: 'btn btn-quiet', 'aria-label': narrow ? 'Previous day' : 'Previous week',
          onclick: () => goTo(addDays(state.day, -stepDays)),
        }, '‹'),
        h('strong', { class: 'plan-week', 'aria-live': 'polite' }, narrow ? dayTitle(state.day) : weekLabel(weekShown)),
        h('button', {
          type: 'button', class: 'btn btn-quiet', 'aria-label': narrow ? 'Next day' : 'Next week',
          onclick: () => goTo(addDays(state.day, stepDays)),
        }, '›'),
        onToday ? null : h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => goTo(startOfToday()) }, 'Today'),
        h('span', { class: 'plan-total' }, plannedText(shownEntries))),
      canPlan ? '' : h('p', { class: 'hint' }, 'Add an item in Settings to start planning.'),
      h('div', { class: 'cal' }, head, allDay, scroller),
      h('p', { class: 'hint' }, narrow
        ? 'Tap an empty time to plan there, or tap a plan to change it. '
        : 'Click an empty time to plan there. Drag a plan to another day or time (or up into "No time"), '
          + 'or a block\'s bottom edge to change its length. ',
      'Each day shows your plan on the left and what you actually did on the right.'),
    );
    drawLive(snapshot());

    // Opens on the morning, or earlier if something is planned earlier. Recorded
    // work doesn't count here: something just after the day starts would open the view at 2 AM.
    if (scrollTo === 'start') {
      const timedStarts = shownEntries.filter((e) => e.start_min != null).map((e) => e.start_min);
      scroller.scrollTop = toY(Math.min(FIRST_VISIBLE_MIN, ...timedStarts.map((m) => m - 30)));
      scrollTo = null;
    } else {
      scroller.scrollTop = previousScroll;
    }
  }

  // Switches between one day and seven as the page gets narrower or wider.
  const resizeObserver = new ResizeObserver(() => {
    const nowNarrow = root.clientWidth < NARROW_PX;
    if (nowNarrow === narrow || !root.clientWidth) return;
    narrow = nowNarrow;
    scrollTo = 'start';
    render();
  });
  // Moves the "now" line along.
  const clockTimer = setInterval(() => {
    const line = root.querySelector('.cal-now');
    if (line) line.style.top = `${toY(nowMinutes())}px`;
  }, 60000);

  // A Pomodoro finishing while this page is open shows up straight away.
  const stopListening = onSaved(async () => {
    if (await attempt(load) !== undefined) render();
  });
  const stopFrames = subscribe(drawLive);

  await load();
  scrollTo = 'start';
  render();
  resizeObserver.observe(root);

  return () => {
    stopListening();
    stopFrames();
    resizeObserver.disconnect();
    clearInterval(clockTimer);
  };
}
