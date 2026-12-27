// The "Today" panel beside the timer: a timeline of today's focus sessions.

import {
  addDays, clockTime as clock, dayKey, fmtDuration, fmtMinutes, fmtTimeOfDay, fmtTimeRange, h, workedSpans,
} from './common.js';
import { day } from './today.js';

const HOUR_MS = 60 * 60 * 1000;
const HOUR_PX = 64;
const MIN_SPAN_HOURS = 2;
const GAP_PX = 2;
const MIN_BLOCK_PX = 4;
const MIN_LIVE_PX = 20;
// Below these heights a block can't fit one line, or two lines, of text.
const ONE_LINE_PX = 18;
const TWO_LINES_PX = 38;
// The group whose items are shown under the day's total. Kept while you visit other pages.
let openGroupId = null;

function floorHour(ms) {
  const date = new Date(ms);
  date.setMinutes(0, 0, 0);
  return date.getTime();
}

function ceilHour(ms) {
  const floored = floorHour(ms);
  return floored === ms ? ms : floored + HOUR_MS;
}

// Where the running session has reached, and where it is planned to end.
function liveBounds(run, now) {
  const pausedFor = run.pausedAt ? now - run.pausedAt : 0;
  const filledUntil = run.pausedAt ?? now;
  const plannedUntil = run.startedAt + run.pausedTotal + pausedFor + run.plannedSec * 1000;
  return { start: run.startedAt, plannedUntil, end: Math.max(plannedUntil, filledUntil) };
}

// onEdit(session) and onEditRunning() are called when a block is clicked.
export function createDayPanel(ctx, { onClose, onEdit, onEditRunning }) {
  const dateLabel = h('span', { class: 'day-date' });
  const total = h('strong', { class: 'day-total', title: 'Everything recorded today, including what is running' });
  const split = h('div', { class: 'day-split' });
  const summary = h('div', { class: 'day-summary', hidden: true }, split);
  let groups = [];
  let earlier = [];
  const body = h('div', { class: 'day-body' });
  const node = h('aside', { class: 'day-panel', 'aria-label': "Today's timeline" },
    h('div', { class: 'day-head' },
      h('h2', null, 'Today'),
      dateLabel,
      total,
      // An arrow towards the edge on wide screens, where the panel folds into the
      // "‹ Today" tab; a cross on narrow ones, where it sits below the timer.
      h('button', { type: 'button', class: 'day-close', 'aria-label': 'Hide Today panel', onclick: onClose },
        h('span', { class: 'day-close-wide' }, '›'), h('span', { class: 'day-close-narrow' }, '×'))),
    summary,
    body);

  let sessions = [];
  let version = 0;
  let layoutKey = null;
  let rangeStart = 0;
  let rangeEnd = 0;
  let scrollPending = false;

  const toY = (ms) => ((ms - rangeStart) / HOUR_MS) * HOUR_PX;

  function details(item) {
    const group = ctx.groups.find((candidate) => candidate.id === item?.group_id);
    return { name: item?.name ?? 'Unknown item', slot: group?.color ?? 1 };
  }

  function blockText(name, secondary, height) {
    return h('div', { class: height < ONE_LINE_PX ? 'day-text sr-only' : 'day-text' },
      h('strong', null, name), h('span', null, secondary));
  }

  // A see-through button over a whole session, pauses included: one thing to click or
  // tab to, however many pieces it's drawn in.
  function hitArea(onclick) {
    return h('button', { type: 'button', class: 'day-hit', onclick });
  }

  function placeHitArea(button, from, to, { label, title, minHeight = MIN_BLOCK_PX }) {
    const top = toY(from);
    button.style.top = `${top}px`;
    button.style.height = `${Math.max(minHeight, toY(to) - top - GAP_PX)}px`;
    button.setAttribute('aria-label', label);
    if (button.title !== title) button.title = title;
  }

  function groupPart(group) {
    const content = [
      h('span', { class: 'day-split-dot', style: `background:var(--series-${group.color})` }),
      h('span', { class: 'day-split-name' }, group.name),
      h('strong', null, fmtMinutes(group.seconds)),
    ];
    // With one item there's nothing to open: it would repeat the group's number.
    if (group.items.length < 2) return h('span', { class: 'day-split-part' }, content);
    const open = group.id === openGroupId;
    return h('button', {
      type: 'button',
      class: 'day-split-part',
      'aria-expanded': String(open),
      'data-group': group.id,
      onclick: () => {
        openGroupId = open ? null : group.id;
        renderSummary();
      },
    }, content, h('span', { class: 'day-split-arrow', 'aria-hidden': 'true' }, open ? '▴' : '▾'));
  }

  function renderSummary() {
    // Redrawn every minute, so a button being used with the keyboard keeps its focus.
    const focused = split.contains(document.activeElement) ? document.activeElement.dataset.group : null;
    split.replaceChildren(...groups.map(groupPart));

    const opened = groups.find((group) => group.id === openGroupId && group.items.length > 1);
    const yesterday = dayKey(addDays(day(), -1));
    const dayName = (date) => (dayKey(date) === yesterday ? 'Yesterday' : date.toLocaleDateString(undefined, { weekday: 'long' }));
    summary.replaceChildren(...[
      groups.length ? split : null,
      opened && h('ul', { class: 'day-items', 'aria-label': opened.name, style: `--block:var(--series-${opened.color})` },
        opened.items.map((item) => h('li', null, h('span', null, item.name), h('strong', null, fmtMinutes(item.seconds))))),
      earlier.length ? h('p', { class: 'day-earlier', title: 'The last days you recorded any work' },
        earlier.map(({ date, seconds }) => `${dayName(date)} ${fmtMinutes(seconds)}`).join(' · ')) : null,
    ].filter(Boolean));
    summary.hidden = !summary.children.length;
    if (focused) split.querySelector(`[data-group="${focused}"]`)?.focus();
  }

  // One piece of a session. Pieces of the same session share a color and
  // are joined by connectors, so a paused Pomodoro still reads as one.
  function piece(from, to, { slot, minHeight = MIN_BLOCK_PX, classes = [], text, fill }) {
    const top = toY(from);
    const height = Math.max(minHeight, toY(to) - top - GAP_PX);
    // How much of the box is filled, as a share of its height: a short piece is drawn taller
    // than its time, and must still look full when it's done.
    const filled = fill == null ? 0 : Math.min(1, (fill - from) / Math.max(1, to - from));
    const compact = height >= ONE_LINE_PX && height < TWO_LINES_PX;
    return h('div', {
      class: ['day-block', compact && 'day-compact', ...classes].filter(Boolean).join(' '),
      style: `top:${top}px;height:${height}px;--block:var(--series-${slot})`,
    }, fill == null ? null : h('div', { class: 'day-fill', style: `height:${filled * 100}%` }),
    text ? blockText(text.name, text.secondary, height) : null);
  }

  function connector(from, to, slot) {
    const top = toY(from) - GAP_PX;
    return h('div', {
      class: 'day-gap',
      style: `top:${top}px;height:${Math.max(0, toY(to) - top)}px;--block:var(--series-${slot})`,
      'aria-hidden': 'true',
    });
  }

  function sessionBlocks(session) {
    const { name, slot } = details(ctx.items.find((item) => item.id === session.item_id));
    const pauses = session.pauses ?? [];
    const spans = workedSpans(session.started_at, session.ended_at, pauses);
    const times = fmtTimeRange(clock(session.started_at), clock(session.ended_at));
    const duration = fmtDuration(session.focus_seconds);
    const stopwatch = session.mode === 'stopwatch';
    // Sessions saved before pauses were recorded only know how long they were.
    const pausedSec = Math.round((session.ended_at - session.started_at) / 1000) - session.focus_seconds;
    const title = [
      `${name}: ${duration}`, times, pausedSec >= 60 ? `Paused ${fmtDuration(pausedSec)}` : '', session.note,
      'Click to change the item or note',
    ].filter(Boolean).join('\n');
    // The name goes in the tallest piece, where it has the most room.
    const lengths = spans.map(([from, to]) => to - from);
    const labelled = lengths.indexOf(Math.max(...lengths));
    const nodes = [];
    spans.forEach(([from, to], index) => {
      if (index > 0) nodes.push(connector(spans[index - 1][1], from, slot));
      nodes.push(piece(from, to, {
        slot,
        classes: [stopwatch && 'day-stopwatch'],
        text: index === labelled ? { name, secondary: `${times} · ${duration}${stopwatch ? ' · stopwatch run' : ''}` } : null,
      }));
    });
    const button = hitArea(() => onEdit(session));
    placeHitArea(button, session.started_at, session.ended_at, { label: `Change ${name}, ${times}`, title });
    nodes.push(button);
    return nodes;
  }

  // The running session, redrawn on every tick.
  function liveBlocks(run, now) {
    const { name, slot } = details(ctx.items.find((item) => item.id === run.itemId));
    const live = liveBounds(run, now);
    const pauses = run.pauses ?? [];
    const resumedAt = pauses.length ? pauses[pauses.length - 1][1] : run.startedAt;
    // When it will finish, until it does. A pause pushes this later as it goes on.
    const showEnd = run.phase === 'focus' && live.plannedUntil > now;
    const text = {
      name,
      secondary: [
        `Since ${clock(run.startedAt)}`, run.pausedAt && 'paused', showEnd && `until ${clock(live.plannedUntil)}`,
      ].filter(Boolean).join(' · '),
    };
    placeHitArea(liveHit, live.start, live.end, {
      label: `Change ${name}, running now`, title: `${name}\nClick to change the item or note`, minHeight: MIN_LIVE_PX,
    });
    const classes = ['day-live'];
    const nodes = [];

    // Pieces already finished before the latest pause.
    const done = workedSpans(run.startedAt, resumedAt, pauses);
    done.forEach(([from, to], index) => {
      if (index > 0) nodes.push(connector(done[index - 1][1], from, slot));
      nodes.push(piece(from, to, { slot, classes, fill: to }));
    });
    if (done.length) nodes.push(connector(done[done.length - 1][1], resumedAt, slot));

    if (!run.pausedAt) {
      // Tall enough for one line of text even on very short timers.
      nodes.push(piece(resumedAt, live.end, { slot, classes, text, fill: now, minHeight: MIN_LIVE_PX }));
      return nodes;
    }

    // While paused: the piece just worked, a growing gap, then what's left of the plan.
    const left = live.end - now;
    nodes.push(piece(resumedAt, run.pausedAt, {
      slot, classes, fill: run.pausedAt, text: left > 0 ? null : text, minHeight: left > 0 ? MIN_BLOCK_PX : MIN_LIVE_PX,
    }));
    nodes.push(connector(run.pausedAt, now, slot));
    if (left > 0) nodes.push(piece(now, live.end, { slot, classes, text, minHeight: MIN_LIVE_PX }));
    return nodes;
  }

  function build() {
    const hours = [];
    for (let at = rangeStart; at <= rangeEnd; at += HOUR_MS) {
      hours.push(h('div', { class: 'day-hour', style: `top:${toY(at)}px` },
        at < rangeEnd ? h('span', null, fmtTimeOfDay(new Date(at).getHours(), 0, { short: true })) : null));
    }
    const nowLine = h('div', { class: 'day-now', hidden: true });
    const blocks = [...sessions].sort((a, b) => a.started_at - b.started_at).flatMap(sessionBlocks);
    liveLayer = h('div');
    // Kept apart from the live blocks, which are redrawn on every tick.
    liveHit = hitArea(onEditRunning);
    liveHit.hidden = true;
    const track = h('div', {
      class: 'day-track',
      style: `height:${toY(rangeEnd) + 1}px`,
    }, hours, blocks, liveLayer, liveHit, nowLine);
    body.replaceChildren(track);
    return nowLine;
  }

  let nowLine = null;
  let liveLayer = null;
  let liveHit = null;

  function update(frame) {
    if (node.hidden) return;
    const now = Date.now();
    const run = ['focus', 'stopwatch'].includes(frame.run?.phase) ? frame.run : null;
    const live = run ? liveBounds(run, now) : null;

    if (!sessions.length && !run) {
      if (layoutKey !== 'empty') {
        layoutKey = 'empty';
        body.replaceChildren(h('p', { class: 'day-empty' }, 'Nothing yet today. Your Pomodoros will appear here.'));
      }
      return;
    }

    const starts = sessions.map((session) => session.started_at);
    const ends = sessions.map((session) => session.ended_at);
    if (live) {
      starts.push(live.start);
      ends.push(live.end);
    }
    rangeStart = floorHour(Math.min(...starts));
    rangeEnd = Math.max(ceilHour(Math.max(...ends)), rangeStart + MIN_SPAN_HOURS * HOUR_MS);

    const key = [version, run?.id, run?.itemId, rangeStart, rangeEnd].join('|');
    if (key !== layoutKey) {
      layoutKey = key;
      nowLine = build();
    }

    // Waits for the first load, since the panel can open before sessions arrive.
    if (scrollPending && version > 0) {
      scrollPending = false;
      body.scrollTop = body.scrollHeight;
    }

    liveHit.hidden = !run;
    liveLayer.replaceChildren(...(run ? liveBlocks(run, now) : []));
    const nowVisible = now >= rangeStart && now <= rangeEnd;
    nowLine.hidden = !nowVisible;
    if (nowVisible) nowLine.style.top = `${toY(now)}px`;
  }

  return {
    node,
    update,
    setSessions(next) {
      sessions = next;
      dateLabel.textContent = day().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
      version += 1;
    },
    // The day's time so far, how it splits between groups and their items, and the last
    // days worked, to compare with.
    setTotal(seconds, nextGroups, nextEarlier) {
      total.textContent = fmtMinutes(seconds);
      groups = nextGroups;
      earlier = nextEarlier;
      renderSummary();
    },
    setOpen(open, frame) {
      node.hidden = !open;
      if (!open) return;
      layoutKey = null;
      // The most recent sessions are the useful ones on a long day.
      scrollPending = true;
      update(frame);
    },
  };
}
