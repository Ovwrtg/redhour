// Today's recorded work, for the whole app: what the server has, plus what it doesn't have
// yet (the running timer, and anything that finished a moment ago).

import { addDays, api, attempt, dayKey, startOfToday, studyDay } from './common.js';
import * as engine from './engine.js';

// How far back to look when working out goal streaks.
export const STREAK_DAYS = 400;
// How far back to look for the last days you worked, to compare today with.
const COMPARE_DAYS = 7;

let ctx = null;
// The recent past, each session with .day, its planning-day key. null until loaded.
let history = null;
// The sessions of one day, picked out of history once rather than on every tick.
let savedToday = { day: null, sessions: [] };
let loadedDay = null;
let latestLoad = 0;
// Finished here but not loaded back from the server yet, by client_id.
const unsaved = new Map();
const listeners = new Set();

// The day being worked on, as midnight of that day. Work belongs to the day it started
// on, so while a timer runs past the start of the next day, this stays on the day it
// started. The new day begins once that timer ends.
export function day() {
  const { run } = engine.snapshot();
  return run && run.phase !== 'break' ? studyDay(new Date(run.startedAt)) : startOfToday();
}

const withDay = (session) => ({ ...session, day: dayKey(studyDay(new Date(session.started_at))) });

export async function load() {
  loadedDay = dayKey(day());
  latestLoad += 1;
  const thisLoad = latestLoad;
  const days = ctx.goals.length ? STREAK_DAYS : COMPARE_DAYS;
  const loaded = await attempt(() => api.get(`/api/sessions?since=${addDays(day(), -days).getTime()}`));
  // A later load has newer answers, so an older one that arrives late is dropped.
  if (!loaded || thisLoad !== latestLoad) return;
  history = loaded.map(withDay);
  savedToday = { day: null, sessions: [] };
  const waiting = new Set(engine.pending().map((session) => session.client_id));
  for (const id of unsaved.keys()) if (!waiting.has(id)) unsaved.delete(id);
  listeners.forEach((listener) => listener());
}

export function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const isLoaded = () => history !== null;
// Today's sessions on the server.
export function saved() {
  const key = dayKey(day());
  if (savedToday.day !== key) savedToday = { day: key, sessions: recent().filter((session) => session.day === key) };
  return savedToday.sessions;
}
// The recent past on the server, today included, for streaks.
export const recent = () => history ?? [];

// What today's totals count besides what's on the server, so they are live and never
// drop while something is being saved.
export function extra(frame) {
  engine.pending().forEach((session) => unsaved.set(session.client_id, session));
  const found = [...unsaved.values()];
  if (['focus', 'overtime', 'stopwatch'].includes(frame.phase)) {
    found.push({
      client_id: frame.run.id,
      item_id: frame.run.itemId,
      started_at: frame.run.startedAt,
      focus_seconds: frame.elapsedSec,
      mode: frame.phase === 'stopwatch' ? 'stopwatch' : 'pomodoro',
      // Counts as a Pomodoro once it's recorded; until then only its time counts.
      completed: false,
    });
  }
  const known = new Set(saved().map((session) => session.client_id));
  const key = dayKey(day());
  return found.map(withDay).filter((session) => !known.has(session.client_id) && session.day === key);
}

// The last days with any recorded work before today, newest first: [{ date, seconds }].
// Days off are skipped, so there's always a real day to compare with.
export function lastWorkedDays(count) {
  const found = [];
  for (let back = 1; back <= COMPARE_DAYS && found.length < count; back += 1) {
    const date = addDays(day(), -back);
    const key = dayKey(date);
    const seconds = recent().reduce((sum, session) => (session.day === key ? sum + session.focus_seconds : sum), 0);
    if (seconds >= 60) found.push({ date, seconds });
  }
  return found;
}

export function init(appCtx) {
  ctx = appCtx;
  engine.onSaved(load);
  // Keeps it right if the app is open when a new day begins.
  engine.subscribe(() => {
    if (loadedDay && dayKey(day()) !== loadedDay) load();
  });
}
