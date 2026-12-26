import {
  addDays, api, attempt, clockTime, confirmButton, fmtClock, fmtDuration, fmtMinutes, fmtTimeRange, h, itemOptions, plural, presetLabel, startOfToday,
  svg,
} from './common.js';
import { createDayPanel } from './day-panel.js';
import * as engine from './engine.js';
import {
  daysThisWeek, goalAppliesOn, goalLabel, goalProgress, goalProgressText, streakFor,
} from './goals.js';
import { editRecorded } from './session-editor.js';
import * as todayWork from './today.js';

// Extra minutes on top of what a time goal still needs, before the stopwatch reminds you.
const REMINDER_GRACE_MIN = 5;

// One screen, used for both the Pomodoro and the Stopwatch pages.
export function mount(root, ctx, mode) {
  // Only one timer runs at a time. This says whether it belongs to this page.
  const ownsFrame = (frame) => frame.phase === 'idle' || (frame.phase === 'stopwatch') === (mode === 'stopwatch');
  const updateOwnRun = (changes) => {
    if (ownsFrame(engine.snapshot())) engine.updateRun(changes);
  };

  const activeItems = ctx.items.filter((item) => !item.archived);
  const opening = engine.snapshot();
  const firstRun = ownsFrame(opening) ? opening.run : null;
  // Set when you press Focus on the Tasks page.
  const pendingTask = ctx.pendingTask;
  ctx.pendingTask = null;
  const pendingItem = activeItems.find((item) => item.id === pendingTask?.item_id);
  const savedItem = activeItems.find((item) => item.id === ctx.settings.lastItemId);
  const selectedItemId = firstRun?.itemId ?? pendingItem?.id ?? savedItem?.id ?? activeItems[0]?.id ?? null;

  // Each item remembers the preset it was last started with; otherwise the last preset used.
  const presetFor = (itemId) => ctx.presets.find((p) => p.id === ctx.settings.itemPresets?.[itemId]);
  let preset = presetFor(selectedItemId)
    ?? ctx.presets.find((p) => p.id === ctx.settings.lastPresetId) ?? ctx.presets[0] ?? null;
  let confirming = false;
  let actionsKey = null;
  let previousPhase = 'idle';
  let linkedTaskId = firstRun?.taskId ?? pendingTask?.id ?? null;
  let cycleKey = null;
  let totalsKey = null;
  // Once you change the reminder yourself, it stops following the item and goals.
  let reminderTouched = false;

  const itemSelect = h('select', {
    class: 'scene-field',
    'aria-label': 'What this is for',
    onchange: () => {
      const itemId = Number(itemSelect.value);
      updateOwnRun({ itemId });
      attempt(() => ctx.saveSetting({ lastItemId: itemId }));
      fillReminder();
      const remembered = presetFor(itemId);
      if (mode === 'pomodoro' && remembered && remembered !== preset && engine.snapshot().phase === 'idle') {
        preset = remembered;
        renderPresets();
        renderFrame(engine.snapshot());
      }
    },
  }, itemOptions(ctx, selectedItemId));

  // "Remind me after", on the Stopwatch page before you start.
  const reminderHours = h('input', {
    class: 'scene-field', type: 'number', min: 0, max: 24, value: 0, 'aria-label': 'Remind me after, hours',
  });
  const reminderMinutes = h('input', {
    class: 'scene-field', type: 'number', min: 0, max: 55, step: 5, value: 0, 'aria-label': 'Remind me after, minutes',
  });
  const reminderNote = h('span', { class: 'reminder-note' });
  const reminderRow = h('div', { class: 'reminder-row', hidden: true },
    h('span', null, 'Remind me after'), reminderHours, h('span', null, 'h'), reminderMinutes, h('span', null, 'min'), reminderNote);
  const reminderValue = () => Math.max(0, (Number(reminderHours.value) || 0) * 60 + (Number(reminderMinutes.value) || 0));
  [reminderHours, reminderMinutes].forEach((input) => input.addEventListener('input', () => {
    reminderTouched = true;
    reminderNote.textContent = reminderValue() ? '' : 'off';
  }));

  const noteInput = h('input', {
    class: 'scene-field',
    type: 'text',
    maxLength: 500,
    placeholder: 'Note (optional)',
    'aria-label': 'Note',
    value: firstRun?.note ?? pendingTask?.title ?? '',
    onchange: () => updateOwnRun({ note: noteInput.value.trim() }),
  });

  const ringFill = svg('circle', { class: 'ring-fill', cx: 100, cy: 100, r: 94, pathLength: 1 });
  const phaseLabel = h('div', { class: 'phase' });
  const clock = h('div', { class: 'clock', role: 'timer' });
  const detail = h('div', { class: 'detail' });
  const cycleDots = h('div', { class: 'cycle', role: 'img' });
  const presetRow = h('div', { class: 'chips', role: 'group', 'aria-label': 'Timer length' });
  const actions = h('div', { class: 'actions' });
  const message = h('p', { class: 'notice', 'aria-live': 'polite' });
  const taskLink = h('div', { class: 'task-link', hidden: true });
  const goalRow = h('div', { class: 'goal-row', hidden: true });
  const todayText = h('span');
  const todayAction = h('span', { class: 'today-action' });
  function chooseDayOpen(open) {
    setDayOpen(open);
    attempt(() => ctx.saveSetting({ dayPanelOpen: open }));
  }
  const today = h('button', {
    type: 'button',
    class: 'today',
    onclick: () => chooseDayOpen(!ctx.settings.dayPanelOpen),
  }, todayText, todayAction);
  const dayPanel = createDayPanel(ctx, {
    onClose: () => chooseDayOpen(false), onEdit: editSession, onEditRunning: editRunning,
  });
  // Wide screens only: a tab on the right edge, where the closed panel was.
  const dayTab = h('button', {
    type: 'button', class: 'day-tab', 'aria-label': 'Show Today panel', onclick: () => chooseDayOpen(true),
  }, '‹ Today');

  const timerSection = h('section', { class: 'timer' },
    h('div', { class: 'timer-fields' }, itemSelect, noteInput),
    mode === 'stopwatch' ? reminderRow : null,
    taskLink,
    h('div', { class: 'ring-panel' }, h('div', { class: 'ring' },
      svg('svg', { viewBox: '0 0 200 200', 'aria-hidden': 'true' },
        svg('circle', { class: 'ring-track', cx: 100, cy: 100, r: 94 }),
        ringFill),
      h('div', { class: 'ring-text' }, phaseLabel, clock, detail, cycleDots))),
    mode === 'pomodoro' ? presetRow : null, actions, message, goalRow, today);
  const timerPage = h('div', { class: 'timer-page' }, timerSection, dayPanel.node, dayTab);
  root.append(timerPage);

  function setDayOpen(open) {
    ctx.settings.dayPanelOpen = open;
    timerPage.classList.toggle('day-open', open);
    dayTab.hidden = open;
    todayAction.textContent = open ? 'Hide Today panel' : 'Show Today panel';
    today.setAttribute('aria-expanded', String(open));
    dayPanel.setOpen(open, engine.snapshot());
    totalsKey = null;
    renderTotals(engine.snapshot());
  }

  function renderPresets() {
    presetRow.replaceChildren(...ctx.presets.map((candidate) => h('button', {
      type: 'button',
      class: 'chip',
      'aria-pressed': String(candidate.id === preset?.id),
      onclick: () => {
        preset = candidate;
        renderPresets();
        renderFrame(engine.snapshot());
        attempt(() => ctx.saveSetting({ lastPresetId: candidate.id }));
      },
    }, presetLabel(candidate))));
  }

  // The reminder suggested for an item: what its time goal still needs today, plus a
  // little grace; otherwise what you chose last time for it; otherwise none.
  function suggestReminder() {
    const itemId = Number(itemSelect.value);
    const item = ctx.items.find((candidate) => candidate.id === itemId);
    const covers = (goal) => goal.scope === 'all'
      || (goal.scope === 'item' && goal.scope_id === itemId)
      || (goal.scope === 'group' && goal.scope_id === item?.group_id);
    const specificFirst = { item: 0, group: 1, all: 2 };
    const goals = ctx.goals
      .filter((goal) => goal.measure === 'minutes' && goalAppliesOn(goal, startOfToday()) && covers(goal))
      .sort((a, b) => specificFirst[a.scope] - specificFirst[b.scope]);
    for (const goal of goals) {
      const left = goal.target - goalProgress(goal, todayWork.saved(), ctx);
      if (left > 0) {
        return { minutes: Math.ceil((left + REMINDER_GRACE_MIN) / 5) * 5, why: `to reach your ${goalLabel(goal, ctx)} goal` };
      }
    }
    const last = ctx.settings.stopwatchReminders?.[itemId];
    return last ? { minutes: last, why: 'like last time' } : { minutes: 0, why: 'off' };
  }

  function fillReminder() {
    if (mode !== 'stopwatch' || reminderTouched) return;
    const { minutes, why } = suggestReminder();
    reminderHours.value = Math.floor(minutes / 60);
    reminderMinutes.value = minutes % 60;
    reminderNote.textContent = why;
  }

  function beginSession() {
    if (mode === 'stopwatch') {
      const itemId = Number(itemSelect.value);
      const minutes = Math.min(24 * 60, reminderValue());
      engine.startStopwatch({ itemId, note: noteInput.value.trim(), taskId: linkedTaskId, remindAfterSec: minutes * 60 });
      if (ctx.settings.stopwatchReminders?.[itemId] !== minutes) {
        attempt(() => ctx.saveSetting({ stopwatchReminders: { ...ctx.settings.stopwatchReminders, [itemId]: minutes } }));
      }
      reminderTouched = false;
      return;
    }
    const itemId = Number(itemSelect.value);
    if (ctx.settings.itemPresets?.[itemId] !== preset.id) {
      attempt(() => ctx.saveSetting({ itemPresets: { ...ctx.settings.itemPresets, [itemId]: preset.id } }));
    }
    engine.start({
      itemId,
      note: noteInput.value.trim(),
      focusSec: preset.focus_min * 60,
      breakSec: preset.break_min * 60,
      longBreakSec: preset.long_break_min * 60,
      taskId: linkedTaskId,
    });
  }

  function endEarly(options) {
    confirming = false;
    engine.finishFocus(options);
  }

  const button = (label, onclick, style = 'btn-scene') => h('button', { type: 'button', class: `btn ${style}`, onclick }, label);

  function renderActions(frame) {
    const showConfirm = confirming && frame.phase === 'focus';
    const key = `${frame.phase}|${frame.paused}|${showConfirm}|${Boolean(preset)}|${Boolean(itemSelect.value)}|${Boolean(frame.blocked)}`;
    if (key === actionsKey) return;
    actionsKey = key;

    if (showConfirm) {
      actions.replaceChildren(
        button('Save and take break', () => endEarly({ takeBreak: true }), 'btn-scene-primary'),
        button('Save and stop', () => endEarly({ takeBreak: false })),
        button('Discard', () => endEarly({ takeBreak: false, discard: true })),
        button('Keep going', () => { confirming = false; renderActions(engine.snapshot()); }),
      );
      return;
    }

    const pauseButton = frame.paused ? button('Resume', engine.resume, 'btn-scene-primary') : button('Pause', engine.pause);
    const askToStop = button('Stop early', () => { confirming = true; renderActions(engine.snapshot()); });

    if (frame.phase === 'idle') {
      const startButton = button(mode === 'stopwatch' ? 'Start stopwatch' : 'Start focus', beginSession, 'btn-scene-primary');
      startButton.disabled = frame.blocked || !itemSelect.value || (mode === 'pomodoro' && !preset);
      actions.replaceChildren(startButton);
    } else if (frame.phase === 'stopwatch') {
      actions.replaceChildren(
        pauseButton,
        button('Finish', () => engine.finishStopwatch(), frame.paused ? 'btn-scene' : 'btn-scene-primary'),
        confirmButton('Discard', () => engine.finishStopwatch({ discard: true }), 'btn btn-scene'),
      );
    } else if (frame.phase === 'focus') {
      actions.replaceChildren(pauseButton, askToStop);
    } else if (frame.phase === 'overtime') {
      actions.replaceChildren(
        button('Start break', () => engine.finishFocus({ takeBreak: true }), frame.paused ? 'btn-scene' : 'btn-scene-primary'),
        pauseButton,
        button('Finish, no break', () => engine.finishFocus({ takeBreak: false })),
      );
    } else {
      actions.replaceChildren(button('Skip break', engine.skipBreak));
    }
  }

  function setLinkedTask(taskId) {
    linkedTaskId = taskId;
    updateOwnRun({ taskId });
    const task = ctx.tasks.find((candidate) => candidate.id === taskId);
    taskLink.hidden = !task;
    if (!task) return;
    taskLink.replaceChildren(
      h('span', null, `Task: ${task.title}`),
      h('button', {
        type: 'button',
        'aria-label': 'Stop linking this task',
        onclick: () => {
          if (noteInput.value === task.title) {
            noteInput.value = '';
            updateOwnRun({ note: '' });
          }
          setLinkedTask(null);
        },
      }, '×'),
    );
  }

  function renderCycle(frame) {
    const enabled = frame.run ? frame.run.longBreakSec > 0 : mode === 'pomodoro' && preset?.long_break_min > 0;
    cycleDots.hidden = !enabled;
    if (!enabled) return;
    const total = ctx.settings.longBreakEvery;
    const done = frame.run?.isLongBreak ? total : Math.min(frame.cycleCount, total);
    const key = `${done}/${total}`;
    if (key === cycleKey) return;
    cycleKey = key;
    cycleDots.setAttribute('aria-label', `${done} of ${total} Pomodoros finished before the long break`);
    cycleDots.replaceChildren(...Array.from({ length: total }, (_, index) => (
      h('span', { class: index < done ? 'dot dot-on' : 'dot' })
    )));
  }

  function idleDetail(frame) {
    if (!preset) return '';
    const longIsNext = preset.long_break_min > 0 && frame.cycleCount + 1 >= ctx.settings.longBreakEvery;
    return longIsNext ? `then ${preset.long_break_min} min long break` : `then ${preset.break_min} min break`;
  }

  // Only rebuilds when the text changes, so a link in it stays clickable.
  function setMessage(text, link) {
    const key = link ? `${text}|${link.href}` : text;
    if (message.dataset.key === key) return;
    message.dataset.key = key;
    const parts = text ? [text] : [];
    if (link) parts.push(' ', h('a', { href: link.href }, link.label));
    message.replaceChildren(...parts);
  }

  function renderMessage(frame, actual) {
    if (frame.blocked && mode === 'pomodoro') setMessage('A stopwatch is running.', { href: '#/stopwatch', label: 'Open Stopwatch' });
    else if (frame.blocked) setMessage('A Pomodoro is running.', { href: '#/', label: 'Open Pomodoro' });
    else if (actual.capped && actual.phase === 'stopwatch') setMessage('Still there? Press Resume to keep going.');
    else if (actual.capped) setMessage(`Paused after ${ctx.settings.maxOvertimeMin} minutes of overtime. Still there?`);
    else if (frame.phase === 'idle' && (!activeItems.length || (mode === 'pomodoro' && !ctx.presets.length))) {
      setMessage(mode === 'pomodoro' ? 'Add an item and a preset to start.' : 'Add an item to start.', { href: '#/settings', label: 'Open Settings' });
    } else setMessage(frame.notice ?? '');
  }

  function renderFrame(actual) {
    // While the other page's timer runs, this page stays at rest.
    const frame = ownsFrame(actual) ? actual : { phase: 'idle', cycleCount: actual.cycleCount, blocked: true };
    const idle = frame.phase === 'idle';
    // A note describes one session, so it shouldn't follow you into the next.
    if (idle && previousPhase !== 'idle') {
      noteInput.value = '';
      setLinkedTask(null);
    }
    previousPhase = frame.phase;
    presetRow.hidden = !idle;
    reminderRow.hidden = !(idle && mode === 'stopwatch' && !frame.blocked);
    if (idle && mode === 'stopwatch') {
      phaseLabel.textContent = 'Ready';
      clock.textContent = fmtClock(0);
      detail.textContent = 'counts up until you finish';
    } else if (idle) {
      phaseLabel.textContent = 'Ready';
      clock.textContent = fmtClock((preset?.focus_min ?? 0) * 60);
      detail.textContent = idleDetail(frame);
    } else if (frame.phase === 'stopwatch') {
      phaseLabel.textContent = frame.paused ? 'Paused' : 'Stopwatch';
      clock.textContent = fmtClock(frame.elapsedSec);
      const remindAfter = frame.run.remindAfterSec ?? 0;
      detail.textContent = remindAfter && !frame.run.reminded
        ? `reminder at ${fmtDuration(remindAfter)}`
        : 'counts towards your hours';
    } else if (frame.phase === 'focus') {
      phaseLabel.textContent = frame.paused ? 'Paused' : 'Focus';
      clock.textContent = fmtClock(frame.remainingSec);
      detail.textContent = `of ${fmtDuration(frame.plannedSec)}`;
    } else if (frame.phase === 'overtime') {
      phaseLabel.textContent = frame.paused ? 'Overtime paused' : 'Overtime';
      clock.textContent = `+${fmtClock(frame.overtimeSec)}`;
      detail.textContent = `${fmtClock(frame.elapsedSec)} total so far`;
    } else {
      phaseLabel.textContent = frame.run.isLongBreak ? 'Long break' : 'Break';
      clock.textContent = fmtClock(frame.remainingSec);
      detail.textContent = `of ${fmtDuration(frame.plannedSec)}`;
    }

    ringFill.style.strokeDashoffset = String(1 - (idle ? 0 : frame.progress));
    root.querySelector('.timer').dataset.phase = frame.phase;
    renderCycle(frame);

    renderMessage(frame, actual);
    renderActions(frame);
    dayPanel.update(actual);
    renderTotals(actual);
  }

  // The day's time so far, live. Called on every tick, but only redraws when a number
  // on screen changes: about once a minute.
  function renderTotals(actual) {
    if (!todayWork.isLoaded()) return;
    const extra = todayWork.extra(actual);
    const sessions = [...todayWork.saved(), ...extra];
    const seconds = sessions.reduce((sum, session) => sum + session.focus_seconds, 0);
    const pomodoros = sessions.filter((session) => session.completed).length;
    const byItem = new Map();
    for (const session of sessions) {
      byItem.set(session.item_id, (byItem.get(session.item_id) ?? 0) + session.focus_seconds);
    }
    const goalsDone = ctx.goals.map((goal) => Math.floor(goalProgress(goal, sessions, ctx)));
    const groups = splitByGroup(byItem);
    const minutes = (value) => Math.floor(value / 60);
    const key = JSON.stringify([
      minutes(seconds), pomodoros, groups.map((group) => minutes(group.seconds)),
      [...byItem].map(([id, value]) => [id, minutes(value)]), goalsDone,
    ]);
    if (key === totalsKey) return;
    totalsKey = key;

    // The open panel shows the hours, so this line doesn't repeat them.
    const count = `Today: ${plural(pomodoros, 'pomodoro')}`;
    todayText.textContent = ctx.settings.dayPanelOpen ? count : `${count} · ${fmtMinutes(seconds)}`;
    dayPanel.setTotal(seconds, groups, todayWork.lastWorkedDays(2));
    renderGoals(sessions, [...todayWork.recent(), ...extra]);
  }

  // Seconds by item, gathered into their groups: [{ id, name, color, seconds, items }].
  // Groups and items keep the order they have everywhere else, so they don't swap
  // places as they grow.
  function splitByGroup(byItem) {
    const items = ctx.items.filter((item) => byItem.has(item.id))
      .map((item) => ({ name: item.name, groupId: item.group_id, seconds: byItem.get(item.id) }));
    return ctx.groups.map((group) => {
      const mine = items.filter((item) => item.groupId === group.id);
      return {
        id: group.id, name: group.name, color: group.color, items: mine,
        seconds: mine.reduce((sum, item) => sum + item.seconds, 0),
      };
    }).filter((group) => group.items.length);
  }

  // Today's goals, each with its progress and its own streak.
  function renderGoals(sessions, recent) {
    const today = startOfToday();
    // A stopwatch run is only ever time, so its page leaves Pomodoro goals out.
    const goals = ctx.goals.filter((goal) => goalAppliesOn(goal, today) && (mode === 'pomodoro' || goal.measure === 'minutes'));
    goalRow.hidden = !goals.length;
    const firstDay = addDays(today, -todayWork.STREAK_DAYS);
    goalRow.replaceChildren(...goals.map((goal) => {
      const done = goalProgress(goal, sessions, ctx);
      const reached = done >= goal.target;
      const { current, unit } = streakFor(goal, recent, ctx, firstDay, today);
      const notes = [
        goal.per_week ? `${daysThisWeek(goal, recent, ctx, today)} of ${goal.per_week} days this week` : '',
        current ? `${current}-${unit} streak` : '',
      ].filter(Boolean).join(' · ');
      return h('div', { class: reached ? 'goal-pill goal-reached' : 'goal-pill' },
        h('span', null, reached ? `✓ ${goalLabel(goal, ctx)}` : goalLabel(goal, ctx)),
        h('strong', null, goalProgressText(goal, done)),
        h('span', { class: 'goal-bar' },
          h('span', { style: `width:${Math.min(100, (done / goal.target) * 100)}%` })),
        notes ? h('span', { class: 'goal-streak' }, notes) : null);
    }));
  }

  // Draws everything about today again, after it's loaded or reloaded.
  function renderToday() {
    fillReminder();
    totalsKey = null;
    renderTotals(engine.snapshot());
    dayPanel.setSessions(todayWork.saved());
    dayPanel.update(engine.snapshot());
  }

  // The window may have added a new item, which the menu at the top should offer too.
  function refillItems(selectedId = Number(itemSelect.value)) {
    itemSelect.replaceChildren(...itemOptions(ctx, selectedId));
  }

  const kindOf = (stopwatch) => (stopwatch ? 'stopwatch run' : 'Pomodoro');

  // Clicking something already recorded in the Today panel.
  async function editSession(session) {
    const saved = await editRecorded(ctx, {
      heading: `Change this ${kindOf(session.mode === 'stopwatch')}`,
      when: `${fmtTimeRange(clockTime(session.started_at), clockTime(session.ended_at))} · ${fmtDuration(session.focus_seconds)}`,
      itemId: session.item_id,
      note: session.note,
      save: (changes) => api.patch(`/api/sessions/${session.id}`, changes),
    });
    refillItems();
    if (saved) todayWork.load();
  }

  // Clicking the one that's running.
  async function editRunning() {
    const { run } = engine.snapshot();
    if (!run) return;
    const { id, startedAt } = run;
    const isRunning = () => engine.snapshot().run?.id === id;
    const saved = await editRecorded(ctx, {
      heading: `Change this ${kindOf(run.phase === 'stopwatch')}`,
      when: `Running since ${clockTime(startedAt)}`,
      itemId: run.itemId,
      note: run.note,
      save: async (changes) => {
        if (isRunning()) {
          engine.updateRun({ itemId: changes.item_id, note: changes.note });
          return;
        }
        // It ended while the window was open, so what was recorded is changed instead.
        const recorded = await api.get(`/api/sessions?since=${startedAt}`);
        const session = recorded.find((candidate) => candidate.client_id === id);
        if (!session) throw new Error('This one has ended and was not saved, or is still being saved. Try again in a moment.');
        await api.patch(`/api/sessions/${session.id}`, changes);
      },
    });
    const frame = engine.snapshot();
    if (saved && isRunning() && ownsFrame(frame)) {
      refillItems(saved.item_id);
      noteInput.value = saved.note;
      attempt(() => ctx.saveSetting({ lastItemId: saved.item_id }));
    } else {
      refillItems();
    }
    renderFrame(frame);
    if (saved && !isRunning()) todayWork.load();
  }

  renderPresets();
  setLinkedTask(linkedTaskId);
  setDayOpen(ctx.settings.dayPanelOpen);
  renderFrame(engine.snapshot());
  if (todayWork.isLoaded()) renderToday();

  const stopFrames = engine.subscribe(renderFrame);
  const stopToday = todayWork.onChange(renderToday);
  return () => {
    stopFrames();
    stopToday();
  };
}
