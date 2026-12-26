import {
  addDays, api, attempt, clockTime, confirmButton, DAY_ROLLOVER_HOUR, dayKey, fmtDuration, fmtTimeOfDay, fmtTimeRange,
  h, itemOptions, plural, startOfToday, startOfWeek, studyDay, svg, TIME_FORMAT,
} from './common.js';
import {
  daysThisWeek, goalAppliesOn, goalDaysText, goalDescription, goalProgress, goalProgressText, goalStatusChecker, streakFor,
} from './goals.js';
import { load as reloadToday } from './today.js';

const RANGES = [
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
];
// How far back the heat map reaches. Weeks include the current one.
const HEAT_RANGES = [
  { id: '1m', label: '1 month', title: 'Last month', weeks: 5 },
  { id: '3m', label: '3 months', title: 'Last 3 months', weeks: 13 },
  { id: '6m', label: '6 months', title: 'Last 6 months', weeks: 26 },
  { id: '12m', label: '12 months', title: 'Last 12 months', weeks: 53 },
  { id: 'all', label: 'All time', title: 'All time' },
];
// Cells grow to fill the card when fewer weeks are shown, within these sizes.
const MIN_CELL_PX = 14;
const MAX_CELL_PX = 32;
const CELL_GAP_PX = 3;
const HEAT_LEGEND = ['None', 'Under 1h', '1–2h', '2–4h', '4–6h', '6h+'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SESSION_PAGE = 30;

const dateText = (date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const shortDate = (date) => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const parseDay = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
};

function heatBin(seconds) {
  if (!seconds) return 0;
  const hours = seconds / 3600;
  if (hours < 1) return 1;
  if (hours < 2) return 2;
  if (hours < 4) return 3;
  return hours < 6 ? 4 : 5;
}

function summarize(sessions) {
  const seconds = sessions.reduce((sum, s) => sum + s.focus_seconds, 0);
  const pomodoros = sessions.filter((s) => s.completed).length;
  const overtime = sessions.reduce((sum, s) => sum + Math.max(0, s.focus_seconds - s.planned_seconds), 0);
  return { seconds, pomodoros, overtime };
}

function aggregateByDay(sessions) {
  const days = new Map();
  for (const session of sessions) {
    const entry = days.get(session.day) ?? { seconds: 0, pomodoros: 0 };
    entry.seconds += session.focus_seconds;
    entry.pomodoros += session.completed;
    days.set(session.day, entry);
  }
  return days;
}

function rangeBounds(id, sessions) {
  const today = startOfToday();
  const end = addDays(today, 1);
  if (id === '7d') return { start: addDays(today, -6), end };
  if (id === '30d') return { start: addDays(today, -29), end };
  if (id === 'month') return { start: new Date(today.getFullYear(), today.getMonth(), 1), end };
  if (id === 'year') return { start: new Date(today.getFullYear(), 0, 1), end };
  const earliest = sessions.length ? Math.min(...sessions.map((s) => s.studyDate.getTime())) : today.getTime();
  return { start: new Date(earliest), end };
}

function daysBetween(start, end) {
  return Math.round((end - start) / 86400000);
}

// ---- tooltip ---------------------------------------------------------------

const tooltip = document.getElementById('tooltip');

function showTooltip(target, title, rows, pointer) {
  tooltip.replaceChildren(
    h('div', { class: 'tip-title' }, title),
    ...rows.map((row) => h('div', { class: 'tip-row' },
      row.slot ? h('span', { class: 'tip-key', style: `background:var(--series-${row.slot})` }) : null,
      h('strong', null, row.value),
      row.name ? h('span', null, row.name) : null)),
  );
  tooltip.hidden = false;
  const box = target.getBoundingClientRect();
  const x = pointer?.clientX ?? box.left + box.width / 2;
  const y = pointer?.clientY ?? box.top;
  const { offsetWidth: width, offsetHeight: height } = tooltip;
  tooltip.style.left = `${Math.max(8, Math.min(x + 12, window.innerWidth - width - 8))}px`;
  tooltip.style.top = `${y - height - 12 < 8 ? y + 16 : y - height - 12}px`;
}

function hideTooltip() {
  tooltip.hidden = true;
}

function bindTooltip(node, title, rows) {
  node.addEventListener('pointermove', (event) => showTooltip(node, title, rows, event));
  node.addEventListener('pointerleave', hideTooltip);
  node.addEventListener('focus', () => showTooltip(node, title, rows));
  node.addEventListener('blur', hideTooltip);
}

// ---- charts ----------------------------------------------------------------

function niceHourTicks(maxHours) {
  const step = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => maxHours / s <= 4) ?? 2000;
  const ticks = [];
  for (let value = 0; value < maxHours + step; value += step) ticks.push(value);
  return ticks;
}

function hourTick(hours) {
  return hours > 0 && hours < 1 ? `${hours * 60}m` : `${hours}h`;
}

// buckets: [{ tick, title, segments: [{ name, slot, seconds }] }]
function columnChart(buckets, width, tableHeader) {
  const height = 200;
  const margin = { top: 8, right: 4, bottom: 24, left: 42 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const totals = buckets.map((b) => b.segments.reduce((sum, seg) => sum + seg.seconds, 0));
  const ticks = niceHourTicks(Math.max(...totals, 900) / 3600);
  const yMax = ticks[ticks.length - 1];
  const y = (hours) => margin.top + plotH - (hours / yMax) * plotH;
  const band = plotW / buckets.length;
  const barW = Math.min(24, Math.max(3, band - 2));
  const labelEvery = Math.max(1, Math.ceil(46 / band));

  const nodes = [];
  for (const tick of ticks) {
    nodes.push(svg('line', { class: tick ? 'grid' : 'baseline', x1: margin.left, x2: width - margin.right, y1: y(tick), y2: y(tick) }));
    const label = svg('text', { class: 'axis', x: margin.left - 8, y: y(tick) + 4, 'text-anchor': 'end' });
    label.textContent = hourTick(tick);
    nodes.push(label);
  }

  buckets.forEach((bucket, index) => {
    const slotX = margin.left + index * band;
    const x = slotX + (band - barW) / 2;
    const total = totals[index];

    if (index % labelEvery === 0) {
      const label = svg('text', { class: 'axis', x: slotX + band / 2, y: height - 6, 'text-anchor': 'middle' });
      label.textContent = bucket.tick;
      nodes.push(label);
    }

    const hit = svg('rect', { class: 'hit', x: slotX, y: margin.top, width: band, height: plotH, tabindex: 0 });
    bindTooltip(hit, bucket.title, [
      { value: fmtDuration(total), name: bucket.segments.length > 1 ? 'Total' : bucket.segments[0]?.name },
      ...(bucket.segments.length > 1 ? bucket.segments.map((s) => ({ value: fmtDuration(s.seconds), name: s.name, slot: s.slot })) : []),
    ]);
    nodes.push(hit);

    let stacked = 0;
    const drawn = bucket.segments.filter((s) => s.seconds > 0);
    drawn.forEach((segment, segmentIndex) => {
      const hours = segment.seconds / 3600;
      const top = y(stacked + hours);
      const bottom = y(stacked) - (segmentIndex ? 2 : 0);
      const barH = Math.max(1, bottom - top);
      const isTop = segmentIndex === drawn.length - 1;
      const r = isTop ? Math.min(4, barW / 2, barH) : 0;
      nodes.push(svg('path', {
        class: 'bar',
        fill: `var(--series-${segment.slot})`,
        d: `M${x} ${top + barH}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + barW - r}Q${x + barW} ${top} ${x + barW} ${top + r}V${top + barH}Z`,
      }));
      stacked += hours;
    });
  });

  return h('div', null,
    svg('svg', { class: 'chart', width, height, role: 'img', 'aria-label': `${tableHeader} chart. Values are in the table below.` }, nodes),
    h('details', { class: 'table-view' },
      h('summary', null, 'View as table'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, tableHeader), h('th', { class: 'num' }, 'Time'))),
        h('tbody', null, buckets.map((bucket, index) => h('tr', null,
          h('td', null, bucket.title), h('td', { class: 'num' }, fmtDuration(totals[index]))))))),
    ));
}

function legend(entries) {
  if (entries.length < 2) return null;
  return h('ul', { class: 'legend' }, entries.map((entry) => h('li', null,
    h('span', { class: 'legend-swatch', style: `background:var(--series-${entry.slot})` }), entry.name)));
}

function buildBuckets(sessions, start, end) {
  const dayCount = daysBetween(start, end);
  const unit = dayCount <= 45 ? 'day' : dayCount <= 210 ? 'week' : 'month';
  const buckets = [];
  const firstBucket = unit === 'day' ? start : unit === 'week' ? startOfWeek(start) : new Date(start.getFullYear(), start.getMonth(), 1);

  for (let from = firstBucket; from < end;) {
    let to;
    let tick;
    let title;
    if (unit === 'day') {
      to = addDays(from, 1);
      tick = shortDate(from);
      title = from.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    } else if (unit === 'week') {
      to = addDays(from, 7);
      tick = shortDate(from);
      title = `Week of ${dateText(from)}`;
    } else {
      to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
      tick = from.toLocaleDateString(undefined, { month: 'short' });
      title = from.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    }
    buckets.push({ from, to, tick, title });
    from = to;
  }
  return buckets;
}

// ---- view ------------------------------------------------------------------

export async function mount(root, ctx) {
  const itemById = new Map(ctx.items.map((item) => [item.id, item]));
  const groupById = new Map(ctx.groups.map((group) => [group.id, group]));
  const filter = { groupId: '', itemId: '', range: '30d', heat: '12m' };
  let sessions = [];
  let selectedDay = null;
  let sessionLimit = SESSION_PAGE;
  let resizeTimer;

  async function loadSessions() {
    const data = await api.get('/api/sessions');
    sessions = data.map((session) => {
      const date = new Date(session.started_at);
      const item = itemById.get(session.item_id);
      const counted = studyDay(date);
      return { ...session, date, studyDate: counted, day: dayKey(counted), item, group: groupById.get(item.group_id) };
    });
  }

  const scoped = () => sessions.filter((s) => (
    (!filter.groupId || s.group.id === Number(filter.groupId))
    && (!filter.itemId || s.item.id === Number(filter.itemId))
  ));

  // ---- filters -------------------------------------------------------------

  const groupSelect = h('select', {
    'aria-label': 'Filter by group',
    onchange: () => {
      filter.groupId = groupSelect.value;
      filter.itemId = '';
      fillItemSelect();
      renderAll();
    },
  });
  const itemSelect = h('select', {
    'aria-label': 'Filter by item',
    onchange: () => {
      filter.itemId = itemSelect.value;
      renderAll();
    },
  });

  function usedGroups() {
    const used = new Set(sessions.map((s) => s.group.id));
    return ctx.groups.filter((g) => !g.archived || used.has(g.id));
  }

  function fillGroupSelect() {
    groupSelect.replaceChildren(
      h('option', { value: '' }, 'All groups'),
      ...usedGroups().map((g) => h('option', { value: g.id }, g.name)),
    );
    groupSelect.value = filter.groupId;
  }

  function fillItemSelect() {
    const used = new Set(sessions.map((s) => s.item.id));
    const items = ctx.items.filter((i) => (
      (!i.archived || used.has(i.id)) && (!filter.groupId || i.group_id === Number(filter.groupId))
    ));
    itemSelect.replaceChildren(
      h('option', { value: '' }, 'All items'),
      ...items.map((i) => h('option', { value: i.id }, i.name)),
    );
    itemSelect.value = filter.itemId;
  }

  const rangeButtons = RANGES.map((range) => h('button', {
    type: 'button',
    class: 'chip chip-solid',
    onclick: () => {
      filter.range = range.id;
      sessionLimit = SESSION_PAGE;
      renderRange();
    },
  }, range.label));

  const heatButtons = HEAT_RANGES.map((range) => h('button', {
    type: 'button',
    class: 'chip chip-solid chip-small',
    onclick: () => {
      filter.heat = range.id;
      renderHeat();
    },
  }, range.label));

  // ---- sections that re-render ---------------------------------------------

  const tilesEl = h('div', { class: 'tiles' });
  const goalsEl = h('div');
  const heatEl = h('div');
  const heatTitle = h('h2');
  const dayEl = h('div');
  const rangeSummaryEl = h('p', { class: 'range-summary' });
  const rangeEl = h('div', { class: 'range-body' });

  root.append(h('div', { class: 'page' },
    h('h1', null, 'Stats'),
    h('div', { class: 'filters' }, groupSelect, itemSelect),
    tilesEl,
    goalsEl,
    h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        heatTitle,
        h('div', { class: 'filters', role: 'group', 'aria-label': 'Heat map range' }, heatButtons)),
      heatEl,
      dayEl),
    h('div', { class: 'filters range-filters', role: 'group', 'aria-label': 'Time range' }, rangeButtons),
    rangeSummaryEl,
    rangeEl));

  function tile(label, value, sub) {
    return h('div', { class: 'tile' },
      h('div', { class: 'tile-label' }, label),
      h('div', { class: 'tile-value' }, value),
      h('div', { class: 'tile-sub' }, sub));
  }

  function periodTile(label, list) {
    const { seconds, pomodoros } = summarize(list);
    return tile(label, fmtDuration(seconds), plural(pomodoros, 'pomodoro'));
  }

  // The goals the page is looking at: all of them, or those for the group or item
  // the page is filtered to. The heat map dot then means "these goals were met".
  function goalsInView() {
    if (filter.itemId) return ctx.goals.filter((g) => g.scope === 'item' && g.scope_id === Number(filter.itemId));
    if (filter.groupId) return ctx.goals.filter((g) => g.scope === 'group' && g.scope_id === Number(filter.groupId));
    return ctx.goals;
  }

  function goalStatus() {
    const goals = goalsInView();
    if (!goals.length || !sessions.length) return null;
    return goalStatusChecker(sessions, ctx, goals);
  }

  const firstDay = () => new Date(Math.min(...sessions.map((s) => s.studyDate.getTime())));

  // Each goal with today's progress and its own streak. This is the only place
  // streaks are shown, so with no goals yet it says where to add one.
  function renderGoals() {
    if (!ctx.goals.length) {
      goalsEl.replaceChildren(h('section', { class: 'card' },
        h('h2', null, 'Goals'),
        h('p', { class: 'hint goal-empty' },
          'No goals yet. A goal is a daily minimum, like 4 Pomodoros of Studies or 2 hours of Gym, '
            + 'and each one keeps its own streak here. ',
          h('a', { href: '#/settings' }, 'Add one in Settings'), '.')));
      return;
    }
    const today = startOfToday();
    const todayKey = dayKey(today);
    const todays = sessions.filter((s) => s.day === todayKey);
    goalsEl.replaceChildren(h('section', { class: 'card' },
      h('h2', null, 'Goals'),
      h('ul', { class: 'goal-list' }, ctx.goals.map((goal) => {
        const { current, longest, unit } = sessions.length
          ? streakFor(goal, sessions, ctx, firstDay(), today)
          : { current: 0, longest: 0, unit: goal.per_week ? 'week' : 'day' };
        const applies = goalAppliesOn(goal, today);
        const done = goalProgress(goal, todays, ctx);
        let todayText = applies ? `Today ${goalProgressText(goal, done)}` : 'Rest day today';
        if (goal.per_week) todayText += ` · ${daysThisWeek(goal, sessions, ctx, today)} of ${goal.per_week} days this week`;
        return h('li', { class: done >= goal.target && applies ? 'goal-stat goal-reached' : 'goal-stat' },
          h('div', null,
            h('strong', null, goalDescription(goal, ctx)),
            h('span', { class: 'muted' }, ` · ${goalDaysText(goal)}`)),
          h('div', { class: 'goal-stat-today' }, todayText),
          h('div', { class: 'goal-stat-streak' },
            h('strong', null, plural(current, unit)), ` streak · longest ${plural(longest, unit)}`));
      }))));
  }

  function renderTiles(list) {
    const today = startOfToday();
    const weekStart = startOfWeek(today);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    tilesEl.replaceChildren(
      periodTile('Today', list.filter((s) => s.studyDate >= today)),
      periodTile('This week', list.filter((s) => s.studyDate >= weekStart)),
      periodTile('This month', list.filter((s) => s.studyDate >= monthStart)),
    );
  }

  function heatStart(range, today) {
    if (range.weeks) return addDays(startOfWeek(today), -(range.weeks - 1) * 7);
    // All time starts from your first session, whatever the filters say.
    const first = sessions.length ? Math.min(...sessions.map((s) => s.studyDate.getTime())) : today.getTime();
    return startOfWeek(new Date(first));
  }

  function renderHeat() {
    const list = scoped();
    renderHeatmap(aggregateByDay(list), goalStatus());
  }

  function renderHeatmap(byDay, status) {
    const range = HEAT_RANGES.find((entry) => entry.id === filter.heat);
    heatButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(HEAT_RANGES[index] === range)));
    heatTitle.textContent = range.title;

    const today = startOfToday();
    const start = heatStart(range, today);
    const dayCount = daysBetween(start, today) + 1;
    const weeks = Math.ceil(dayCount / 7);
    // 8px of scroll padding and the 30px weekday column sit beside the weeks.
    const perWeek = (chartWidth('full') - 8 - 30) / weeks;
    const cell = Math.max(MIN_CELL_PX, Math.min(MAX_CELL_PX, Math.floor(perWeek - CELL_GAP_PX)));
    // Month names need about 30px, so they span however many weeks that takes.
    const labelSpan = Math.ceil(30 / (cell + CELL_GAP_PX));
    const grid = h('div', { class: 'heatmap', style: `--weeks:${weeks};--cell:${cell}px` });

    ['Mon', '', 'Wed', '', 'Fri', '', ''].forEach((label, row) => {
      if (label) grid.append(h('span', { class: 'hm-weekday', style: `grid-row:${row + 2}` }, label));
    });

    // A month is named above the week holding its first Monday. The first week
    // is named too, but gives way if a real month start would be crowded by it.
    const monthLabels = [];
    for (let week = 0; week < weeks; week += 1) {
      const monday = addDays(start, week * 7);
      const monthStart = monday.getDate() <= 7;
      if (week > 0 && !monthStart) continue;
      const previous = monthLabels[monthLabels.length - 1];
      if (previous && week - previous.week < labelSpan) {
        if (previous.monthStart || !monthStart) continue;
        monthLabels.pop();
      }
      monthLabels.push({ week, monday, monthStart });
    }
    for (const { week, monday } of monthLabels) {
      grid.append(h('span', { class: 'hm-month', style: `grid-column:${week + 2} / span ${labelSpan}` },
        monday.toLocaleDateString(undefined, { month: 'short' })));
    }

    const cells = [];
    for (let index = 0; index < dayCount; index += 1) {
      const date = addDays(start, index);
      const key = dayKey(date);
      const entry = byDay.get(key);
      const column = Math.floor(index / 7) + 2;
      const row = (index % 7) + 2;

      const timeLabel = entry ? fmtDuration(entry.seconds) : 'No focus time';
      const pomoLabel = entry ? plural(entry.pomodoros, 'pomodoro') : '';
      const goalMet = status?.(date) === 'met';
      const cell = h('button', {
        type: 'button',
        class: 'hm-cell',
        style: `grid-column:${column};grid-row:${row}`,
        tabIndex: -1,
        'aria-label': `${dateText(date)}: ${timeLabel}${pomoLabel ? `, ${pomoLabel}` : ''}${goalMet ? ', goal met' : ''}`,
        'aria-pressed': String(key === selectedDay),
        'data-bin': heatBin(entry?.seconds),
        'data-goal': goalMet ? 'met' : null,
        onclick: () => selectDay(key, cell),
      });
      bindTooltip(cell, dateText(date), [{ value: timeLabel, name: pomoLabel }, ...(goalMet ? [{ value: 'Goal met' }] : [])]);
      cells.push(cell);
      grid.append(cell);
    }

    const focusable = cells.find((cell) => cell.getAttribute('aria-pressed') === 'true') ?? cells[cells.length - 1];
    focusable.tabIndex = 0;
    grid.addEventListener('keydown', (event) => {
      const move = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!move) return;
      const next = cells[cells.indexOf(document.activeElement) + move];
      if (next) {
        event.preventDefault();
        next.focus();
      }
    });

    const scroller = h('div', { class: 'heat-scroll' }, grid);
    heatEl.replaceChildren(scroller, h('ul', { class: 'heat-legend', 'aria-label': 'Color scale' },
      HEAT_LEGEND.map((label, bin) => h('li', null, h('span', { class: 'hm-swatch', 'data-bin': bin }), label)),
      status ? h('li', null, h('span', { class: 'hm-goal-key' }), 'Goal met') : null));
    scroller.scrollLeft = scroller.scrollWidth;
  }

  function selectDay(key, cell) {
    selectedDay = selectedDay === key ? null : key;
    heatEl.querySelectorAll('.hm-cell[aria-pressed="true"]').forEach((c) => c.setAttribute('aria-pressed', 'false'));
    if (selectedDay) cell.setAttribute('aria-pressed', 'true');
    renderDay(scoped());
  }

  function renderDay(list) {
    if (!selectedDay) {
      const starts = DAY_ROLLOVER_HOUR ? fmtTimeOfDay(DAY_ROLLOVER_HOUR) : 'midnight';
      dayEl.replaceChildren(h('p', { class: 'hint' }, `Select a day to see what you recorded. Days start at ${starts}.`));
      return;
    }
    const daySessions = list.filter((s) => s.day === selectedDay);
    const { seconds, pomodoros } = summarize(daySessions);
    dayEl.replaceChildren(
      h('h3', null, `${dateText(parseDay(selectedDay))}: ${fmtDuration(seconds)}, ${plural(pomodoros, 'pomodoro')}`),
      daySessions.length ? sessionTable(daySessions) : h('p', { class: 'hint' }, 'Nothing recorded on this day.'),
    );
  }

  function chartWidth(share) {
    const pagePadding = 40;
    const cardChrome = 42; // card padding plus its border
    const content = Math.min(root.clientWidth, 1040) - pagePadding;
    // 696 is where .two-up fits two 340px columns and its 16px gap.
    return share === 'half' && content >= 696 ? Math.floor((content - 16) / 2) - cardChrome : content - cardChrome;
  }

  function renderRange() {
    rangeButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(RANGES[index].id === filter.range)));
    const all = scoped();
    const { start, end } = rangeBounds(filter.range, all);
    const list = all.filter((s) => s.studyDate >= start && s.studyDate < end);
    const total = summarize(list);
    const dayCount = daysBetween(start, end);
    const activeDays = new Set(list.map((s) => s.day)).size;

    rangeSummaryEl.textContent = `${fmtDuration(total.seconds)} total · ${plural(total.pomodoros, 'pomodoro')} · `
      + `${fmtDuration(total.seconds / dayCount)} per day on average · active on ${activeDays} of ${plural(dayCount, 'day')}`
      + (total.overtime ? ` · includes ${fmtDuration(total.overtime)} overtime` : '');

    if (!list.length) {
      rangeEl.replaceChildren(h('section', { class: 'card' }, h('p', { class: 'hint' }, 'Nothing recorded in this period yet.')));
      return;
    }

    rangeEl.replaceChildren(
      focusOverTime(list, start, end),
      h('div', { class: 'two-up' }, whenYouFocus(list), byWeekday(list)),
      breakdown(list),
      h('section', { class: 'card' },
        h('h2', null, 'History'),
        sessionTable(list.slice(0, sessionLimit)),
        list.length > sessionLimit ? h('button', {
          type: 'button',
          class: 'btn btn-quiet',
          onclick: () => { sessionLimit += SESSION_PAGE; renderRange(); },
        }, `Show more (${list.length - sessionLimit} left)`) : null),
    );
  }

  function focusOverTime(list, start, end) {
    const buckets = buildBuckets(list, start, end);
    const groupsInView = [...new Map(list.map((s) => [s.group.id, s.group])).values()].sort((a, b) => a.id - b.id);
    const data = buckets.map((bucket) => ({
      tick: bucket.tick,
      title: bucket.title,
      segments: groupsInView.map((group) => ({
        name: group.name,
        slot: group.color,
        seconds: list.filter((s) => s.group.id === group.id && s.studyDate >= bucket.from && s.studyDate < bucket.to)
          .reduce((sum, s) => sum + s.focus_seconds, 0),
      })),
    }));
    return h('section', { class: 'card' },
      h('h2', null, 'Focus time'),
      legend(groupsInView.map((g) => ({ name: g.name, slot: g.color }))),
      columnChart(data, chartWidth('full'), 'Period'));
  }

  function whenYouFocus(list) {
    const seconds = new Array(24).fill(0);
    for (const session of list) {
      let cursor = session.started_at;
      let left = session.focus_seconds;
      while (left > 0) {
        const date = new Date(cursor);
        const untilNextHour = 3600 - (date.getMinutes() * 60 + date.getSeconds());
        const used = Math.min(left, untilNextHour);
        seconds[date.getHours()] += used;
        left -= used;
        cursor += used * 1000;
      }
    }
    const data = seconds.map((value, hour) => ({
      tick: TIME_FORMAT === '12h' ? fmtTimeOfDay(hour, 0, { short: true }) : String(hour).padStart(2, '0'),
      title: fmtTimeRange(fmtTimeOfDay(hour), fmtTimeOfDay(hour + 1)),
      segments: [{ name: 'Focus time', slot: 1, seconds: value }],
    }));
    return h('section', { class: 'card' },
      h('h2', null, 'Time of day'),
      columnChart(data, chartWidth('half'), 'Hour'));
  }

  function byWeekday(list) {
    const seconds = new Array(7).fill(0);
    for (const session of list) seconds[(session.studyDate.getDay() + 6) % 7] += session.focus_seconds;
    const data = seconds.map((value, index) => ({
      tick: WEEKDAYS[index],
      title: WEEKDAYS[index],
      segments: [{ name: 'Focus time', slot: 1, seconds: value }],
    }));
    return h('section', { class: 'card' },
      h('h2', null, 'Day of week'),
      columnChart(data, chartWidth('half'), 'Day'));
  }

  function breakdown(list) {
    const groups = new Map();
    for (const session of list) {
      const group = groups.get(session.group.id) ?? { group: session.group, seconds: 0, items: new Map() };
      group.seconds += session.focus_seconds;
      const item = group.items.get(session.item.id) ?? { item: session.item, seconds: 0, pomodoros: 0 };
      item.seconds += session.focus_seconds;
      item.pomodoros += session.completed;
      group.items.set(session.item.id, item);
      groups.set(session.group.id, group);
    }
    const total = list.reduce((sum, s) => sum + s.focus_seconds, 0);
    const sortedGroups = [...groups.values()].sort((a, b) => b.seconds - a.seconds);
    const largestItem = Math.max(...sortedGroups.flatMap((g) => [...g.items.values()].map((i) => i.seconds)));

    return h('section', { class: 'card' },
      h('h2', null, 'Breakdown'),
      sortedGroups.map((group) => h('div', { class: 'bd-group' },
        h('div', { class: 'bd-head' },
          h('span', { class: 'legend-swatch', style: `background:var(--series-${group.group.color})` }),
          h('strong', null, group.group.name),
          h('span', { class: 'bd-value' }, `${fmtDuration(group.seconds)} · ${Math.round((group.seconds / total) * 100)}%`)),
        [...group.items.values()].sort((a, b) => b.seconds - a.seconds).map((entry) => h('div', { class: 'bd-row' },
          h('span', { class: 'bd-name' }, entry.item.name),
          h('span', { class: 'bd-track' }, h('span', {
            class: 'bd-bar',
            style: `width:${(entry.seconds / largestItem) * 100}%;background:var(--series-${group.group.color})`,
          })),
          h('span', { class: 'bd-value' }, `${fmtDuration(entry.seconds)} · ${plural(entry.pomodoros, 'pomodoro')}`))))));
  }

  // ---- session table -------------------------------------------------------

  async function afterChange(action) {
    if (await attempt(action) === undefined) return;
    reloadToday();
    await attempt(loadSessions);
    renderAll();
  }

  function sessionTable(list) {
    return h('div', { class: 'table-wrap' }, h('table', { class: 'sessions' },
      h('thead', null, h('tr', null,
        h('th', null, 'When'), h('th', null, 'Item'), h('th', { class: 'num' }, 'Focus'),
        h('th', null, 'Note'), h('th', null, h('span', { class: 'sr-only' }, 'Actions')))),
      h('tbody', null, list.map(sessionRow))));
  }

  function sessionRow(session) {
    const overtime = session.focus_seconds - session.planned_seconds;
    const row = h('tr', null,
      h('td', { class: 'nowrap' }, `${shortDate(session.date)}, ${clockTime(session.started_at)}`),
      h('td', null, h('span', { class: 'item-cell' },
        h('span', { class: 'legend-swatch', style: `background:var(--series-${session.group.color})` }),
        h('span', null, session.item.name))),
      h('td', { class: 'num nowrap' }, fmtDuration(session.focus_seconds),
        overtime >= 60 ? h('span', { class: 'muted' }, ` (+${fmtDuration(overtime)})`) : null,
        session.mode === 'stopwatch' ? h('span', { class: 'muted' }, ' stopwatch run') : null,
        session.completed || session.mode === 'stopwatch' ? null : h('span', { class: 'muted' }, ' unfinished')),
      h('td', { class: 'note' }, session.note),
      h('td', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => row.replaceWith(editRow(session, row)) }, 'Edit'),
        confirmButton('Delete', () => afterChange(() => api.del(`/api/sessions/${session.id}`)))));
    return row;
  }

  function editRow(session, original) {
    const minutes = h('input', {
      type: 'number', min: 1, max: 1440, value: Math.round(session.focus_seconds / 60), 'aria-label': 'Focus minutes',
    });
    const item = h('select', { 'aria-label': 'Item' }, itemOptions(ctx, session.item.id));
    if (session.item.archived) {
      item.prepend(h('option', { value: session.item.id, selected: true }, session.item.name));
    }
    const note = h('input', { type: 'text', maxLength: 500, value: session.note, 'aria-label': 'Note' });

    const save = () => {
      const changes = { item_id: Number(item.value), note: note.value };
      const newMinutes = Number(minutes.value);
      if (newMinutes !== Math.round(session.focus_seconds / 60)) changes.focus_seconds = newMinutes * 60;
      afterChange(() => api.patch(`/api/sessions/${session.id}`, changes));
    };

    const row = h('tr', { class: 'editing' },
      h('td', { class: 'nowrap' }, `${shortDate(session.date)}, ${clockTime(session.started_at)}`),
      h('td', null, item),
      h('td', { class: 'num' }, minutes),
      h('td', { class: 'note' }, note),
      h('td', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn-primary', onclick: save }, 'Save'),
        h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => row.replaceWith(original) }, 'Cancel')));
    return row;
  }

  // ---- lifecycle -----------------------------------------------------------

  function renderAll() {
    fillGroupSelect();
    fillItemSelect();
    const list = scoped();
    const byDay = aggregateByDay(list);
    const status = goalStatus();
    renderTiles(list);
    renderGoals();
    renderHeatmap(byDay, status);
    renderDay(list);
    renderRange();
  }

  await loadSessions();
  renderAll();

  // Watches the page itself, since a scrollbar appearing also narrows it.
  let renderedWidth = root.clientWidth;
  const resizeObserver = new ResizeObserver(() => {
    if (root.clientWidth === renderedWidth) return;
    renderedWidth = root.clientWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderHeat();
      renderRange();
    }, 150);
  });
  resizeObserver.observe(root);
  return () => {
    resizeObserver.disconnect();
    clearTimeout(resizeTimer);
    hideTooltip();
  };
}
