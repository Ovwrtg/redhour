// The timer itself. It runs for the whole app, whichever view is open.
//
// Time is always computed from saved timestamps rather than counted up, so a
// slow background tab or a page reload can't make the timer drift.

import { api, fmtDuration, showToast, uid } from './common.js';

const RUN_KEY = 'pomodoro.run';
const OUTBOX_KEY = 'pomodoro.outbox';
const CYCLE_KEY = 'pomodoro.cycle';
const NOTIFY_WINDOW_MS = 5000;
// Coming back after this long starts a new set towards the long break.
const CYCLE_RESET_MS = 3 * 60 * 60 * 1000;

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

let settings = {};
let run = load(RUN_KEY, null);
let outbox = load(OUTBOX_KEY, []);
let cycle = load(CYCLE_KEY, { count: 0, lastEndedAt: 0 });
let notice = '';
let flushing = false;
let audio = null;
// When the last chime ends, so two at the same moment play one after the other.
let audioFreeAt = 0;
const frameListeners = new Set();
const savedListeners = new Set();

function saveRun() {
  localStorage.setItem(RUN_KEY, JSON.stringify(run));
}

function saveCycle(next) {
  cycle = next;
  localStorage.setItem(CYCLE_KEY, JSON.stringify(cycle));
}

function currentCycleCount(now) {
  return now - cycle.lastEndedAt > CYCLE_RESET_MS ? 0 : cycle.count;
}

function elapsedMs(now) {
  return (run.pausedAt ?? now) - run.startedAt - run.pausedTotal;
}

function emit() {
  const frame = snapshot();
  frameListeners.forEach((listener) => listener(frame));
}

export function snapshot() {
  if (!run) return { phase: 'idle', notice, cycleCount: currentCycleCount(Date.now()) };
  const elapsed = elapsedMs(Date.now());
  if (run.phase === 'stopwatch') {
    const elapsedSec = Math.floor(elapsed / 1000);
    return {
      phase: 'stopwatch',
      run,
      notice,
      cycleCount: cycle.count,
      elapsedSec,
      progress: (elapsedSec % 3600) / 3600,
      paused: Boolean(run.pausedAt),
      capped: Boolean(run.capped),
    };
  }
  const planned = run.plannedSec * 1000;
  const inOvertime = run.phase === 'focus' && elapsed >= planned;
  return {
    phase: inOvertime ? 'overtime' : run.phase,
    run,
    notice,
    cycleCount: cycle.count,
    elapsedSec: Math.floor(elapsed / 1000),
    plannedSec: run.plannedSec,
    remainingSec: Math.ceil((planned - elapsed) / 1000),
    overtimeSec: Math.floor((elapsed - planned) / 1000),
    progress: Math.min(1, elapsed / planned),
    paused: Boolean(run.pausedAt),
    capped: Boolean(run.capped),
  };
}

export function subscribe(listener) {
  frameListeners.add(listener);
  return () => frameListeners.delete(listener);
}

export function onSaved(listener) {
  savedListeners.add(listener);
  return () => savedListeners.delete(listener);
}

// ---- alerts ----------------------------------------------------------------

function unlockAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
  } catch {
    audio = null;
  }
}

function playNotes(notes, gap) {
  unlockAudio();
  if (!audio) return;
  const start = Math.max(audio.currentTime + 0.02, audioFreeAt);
  audioFreeAt = start + notes.length * gap + 0.6;
  notes.forEach((frequency, index) => {
    const at = start + index * gap;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 1);
  });
}

export function playChime() {
  playNotes([659.25, 783.99, 1046.5], 0.22);
}

// Quicker and with one more note, so it isn't mistaken for the end of a Pomodoro.
function playGoalChime() {
  playNotes([523.25, 659.25, 783.99, 1046.5], 0.13);
}

// Returns whether it was still recent enough to announce.
function alert(title, body, dueAt, chime = playChime) {
  // Don't ring for something that finished long ago while the tab was closed.
  if (Date.now() - dueAt > NOTIFY_WINDOW_MS) return false;
  if (settings.sound) chime();
  if (settings.notifications && 'Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
  return true;
}

export function alertGoal(title, body, reachedAt) {
  return alert(title, body, reachedAt, playGoalChime);
}

// ---- saving ----------------------------------------------------------------

// Finished sessions wait here until the server confirms them, so one
// survives the server being stopped when the Pomodoro ends.
async function flushOutbox() {
  if (flushing || !outbox.length) return;
  flushing = true;
  let saved = false;
  try {
    while (outbox.length) {
      try {
        await api.post('/api/sessions', outbox[0]);
        saved = true;
      } catch (error) {
        if (!error.status || error.status >= 500) throw error;
        showToast(`Something you recorded could not be saved: ${error.message}`);
      }
      outbox.shift();
      localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
    }
  } catch {
    showToast('Could not reach the server. What you recorded is kept and will be saved when it is back.');
  } finally {
    flushing = false;
    if (saved) savedListeners.forEach((listener) => listener());
  }
}

// Recorded work the server hasn't confirmed yet.
export function pending() {
  return [...outbox];
}

function recordFocus(focusSec, endedAt) {
  const isStopwatch = run.phase === 'stopwatch';
  outbox.push({
    client_id: run.id,
    item_id: run.itemId,
    started_at: run.startedAt,
    ended_at: endedAt,
    planned_seconds: isStopwatch ? focusSec : run.plannedSec,
    mode: isStopwatch ? 'stopwatch' : 'pomodoro',
    focus_seconds: focusSec,
    completed: focusSec >= run.plannedSec,
    note: run.note,
    task_id: run.taskId ?? null,
    pauses: run.pauses ?? [],
  });
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
  // Only finished Pomodoros move you towards a long break.
  if (focusSec >= run.plannedSec && run.longBreakSec > 0) {
    saveCycle({ count: cycle.count + 1, lastEndedAt: endedAt });
  }
  flushOutbox();
}

// ---- phase changes ---------------------------------------------------------

function beginFocus(options, startedAt, round) {
  run = {
    id: uid(),
    phase: 'focus',
    itemId: options.itemId,
    note: options.note,
    taskId: options.taskId ?? null,
    plannedSec: options.focusSec,
    focusSec: options.focusSec,
    breakSec: options.breakSec,
    longBreakSec: options.longBreakSec,
    startedAt,
    pausedTotal: 0,
    pausedAt: null,
    pauses: [],
    alerted: false,
    capped: false,
    capAt: null,
    round,
  };
  saveRun();
}

function beginBreak(startedAt) {
  const isLongBreak = run.longBreakSec > 0 && cycle.count >= settings.longBreakEvery;
  if (isLongBreak) saveCycle({ ...cycle, count: 0 });
  run = {
    ...run,
    id: uid(),
    phase: 'break',
    isLongBreak,
    plannedSec: isLongBreak ? run.longBreakSec : run.breakSec,
    startedAt,
    pausedTotal: 0,
    pausedAt: null,
    pauses: [],
    alerted: false,
    capped: false,
  };
  saveRun();
}

function clearRun(message) {
  run = null;
  notice = message;
  saveRun();
}

// Moves on if the current phase has run out. Returns true when another phase
// started, because a tab closed for a while can owe several changes at once.
function advance(now) {
  const elapsed = elapsedMs(now);
  if (run.phase === 'stopwatch') {
    // "Remind me after": a nudge at the chosen time. The stopwatch keeps running.
    const remindAfter = (run.remindAfterSec ?? 0) * 1000;
    if (remindAfter > 0 && !run.reminded && elapsed >= remindAfter) {
      run.reminded = true;
      saveRun();
      const reached = fmtDuration(run.remindAfterSec);
      notice = `Reminder: the stopwatch has reached ${reached}. It keeps going until you press Finish.`;
      alert('Stopwatch reminder', `You've reached ${reached}. Finish when you're done.`, run.startedAt + run.pausedTotal + remindAfter);
    }
    // A forgotten stopwatch pauses itself rather than inflating your hours.
    const stopwatchLimit = settings.maxStopwatchHours * 3600000;
    const stopwatchCap = run.capAt ?? stopwatchLimit;
    if (stopwatchLimit > 0 && !run.pausedAt && elapsed >= stopwatchCap) {
      run.pausedAt = run.startedAt + run.pausedTotal + stopwatchCap;
      run.capped = true;
      saveRun();
    }
    return false;
  }
  const planned = run.plannedSec * 1000;
  if (elapsed < planned) return false;
  const dueAt = run.startedAt + run.pausedTotal + planned;

  if (run.phase === 'break') {
    alert('Break over', 'Time to get back to it.', dueAt);
    if (settings.autoStartFocus && run.round < settings.maxAutoRounds) {
      beginFocus(run, dueAt, run.round + 1);
      return true;
    }
    clearRun('Break over. Ready when you are.');
    return false;
  }

  if (settings.autoStartBreak && !run.alerted) {
    alert('Pomodoro complete', 'Starting your break.', dueAt);
    recordFocus(run.plannedSec, dueAt);
    beginBreak(dueAt);
    return true;
  }

  if (!run.alerted) {
    run.alerted = true;
    saveRun();
    alert('Pomodoro complete', 'Keep going, or start your break when ready.', dueAt);
  }

  // Protects your stats if you walk away and forget the overtime is counting.
  const limit = settings.maxOvertimeMin * 60000;
  const capAt = run.capAt ?? planned + limit;
  if (limit > 0 && !run.pausedAt && elapsed >= capAt) {
    run.pausedAt = run.startedAt + run.pausedTotal + capAt;
    run.capped = true;
    saveRun();
  }
  return false;
}

function tick() {
  const now = Date.now();
  for (let guard = 0; run && guard < 64 && advance(now); guard += 1);
  emit();
}

// ---- actions called by the screens -----------------------------------------

export function start(options) {
  notice = '';
  unlockAudio();
  saveCycle({ ...cycle, count: currentCycleCount(Date.now()) });
  beginFocus(options, Date.now(), 1);
  emit();
}

export function pause() {
  if (!run || run.pausedAt) return;
  run.pausedAt = Date.now();
  saveRun();
  emit();
}

export function resume() {
  if (!run || !run.pausedAt) return;
  // Resuming after the overtime limit grants one more limit's worth of time.
  if (run.capped) {
    const extra = run.phase === 'stopwatch' ? settings.maxStopwatchHours * 3600000 : settings.maxOvertimeMin * 60000;
    run.capAt = elapsedMs(run.pausedAt) + extra;
  }
  const now = Date.now();
  // Each pause is kept as [from, to] so the Today panel can show the gap.
  run.pauses = [...(run.pauses ?? []), [run.pausedAt, now]];
  run.pausedTotal += now - run.pausedAt;
  run.pausedAt = null;
  run.capped = false;
  saveRun();
  emit();
}

export function updateRun(changes) {
  if (!run) return;
  Object.assign(run, changes);
  saveRun();
}

// Ends the focus phase. Whatever has been worked so far is what gets recorded,
// and that includes any overtime past the planned length.
export function finishFocus({ takeBreak, discard = false }) {
  if (!run || run.phase !== 'focus') return;
  const now = run.pausedAt ?? Date.now();
  const focusSec = Math.floor((now - run.startedAt - run.pausedTotal) / 1000);
  if (!discard && focusSec >= 1) recordFocus(focusSec, now);
  if (takeBreak) {
    beginBreak(Date.now());
  } else {
    let message = 'Pomodoro saved.';
    if (discard) message = 'Pomodoro discarded.';
    else if (focusSec < run.plannedSec) message = 'Unfinished Pomodoro saved. Its time counts, but not as a Pomodoro.';
    clearRun(message);
  }
  emit();
}

export function startStopwatch({ itemId, note, taskId, remindAfterSec = 0 }) {
  notice = '';
  unlockAudio();
  run = {
    id: uid(),
    phase: 'stopwatch',
    itemId,
    note,
    taskId: taskId ?? null,
    plannedSec: 0,
    startedAt: Date.now(),
    pausedTotal: 0,
    pausedAt: null,
    pauses: [],
    capped: false,
    capAt: null,
    remindAfterSec,
    reminded: false,
  };
  saveRun();
  emit();
}

export function finishStopwatch({ discard = false } = {}) {
  if (!run || run.phase !== 'stopwatch') return;
  const now = run.pausedAt ?? Date.now();
  const focusSec = Math.min(86400, Math.floor((now - run.startedAt - run.pausedTotal) / 1000));
  if (discard) {
    clearRun('Stopwatch run discarded.');
  } else if (focusSec < 60) {
    clearRun('Under a minute, so it was not saved.');
  } else {
    recordFocus(focusSec, now);
    clearRun('Stopwatch run saved.');
  }
  emit();
}

export function skipBreak() {
  if (!run || run.phase !== 'break') return;
  clearRun('Break skipped. Ready when you are.');
  emit();
}

// The demo's Start over: forgets this browser's running timer and unsent sessions, which
// belonged to the old sandbox. The page reloads straight after.
export function forget() {
  for (const key of [RUN_KEY, OUTBOX_KEY, CYCLE_KEY]) localStorage.removeItem(key);
}

export function init(appSettings) {
  settings = appSettings;
  ['pointerdown', 'keydown'].forEach((type) => {
    window.addEventListener(type, unlockAudio, { capture: true, passive: true });
  });
  // Keeps two open tabs showing the same timer.
  window.addEventListener('storage', (event) => {
    if (event.key === RUN_KEY) {
      run = event.newValue ? JSON.parse(event.newValue) : null;
      emit();
    } else if (event.key === CYCLE_KEY && event.newValue) {
      cycle = JSON.parse(event.newValue);
      emit();
    }
  });
  try {
    new Worker('/static/tick-worker.js').onmessage = tick;
  } catch {
    setInterval(tick, 500);
  }
  setInterval(flushOutbox, 30000);
  flushOutbox();
  tick();
}
