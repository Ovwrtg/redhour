// Today's recorded work, for the whole app: what the server has, plus what it doesn't have
// yet (the running timer, and anything that finished a moment ago).

import { addDays, api, attempt, dayKey, startOfToday, studyDay, todayStartMs } from './common.js';
import * as engine from './engine.js';

// How far back to look when working out goal streaks.
export const STREAK_DAYS = 400;
// How far back to look for the last days you worked, to compare today with.
const COMPARE_DAYS = 7;

let ctx = null;
// The recent past, each session with .day, its planning-day key. null until loaded.
let history = null;
let savedToday = [];
let loadedDay = null;
let latestLoad = 0;
// Finished here but not loaded back from the server yet, by client_id.
const unsaved = new Map();
const listeners = new Set();

const withDay = (session) => ({ ...session, day: dayKey(studyDay(new Date(session.started_at))) });

export async function load() {
  loadedDay = dayKey(startOfToday());
  latestLoad += 1;
  const thisLoad = latestLoad;
  const days = ctx.goals.length ? STREAK_DAYS : COMPARE_DAYS;
  const loaded = await attempt(() => api.get(`/api/sessions?since=${addDays(startOfToday(), -days).getTime()}`));
  // A later load has newer answers, so an older one that arrives late is dropped.
  if (!loaded || thisLoad !== latestLoad) return;
  history = loaded.map(withDay);
  savedToday = history.filter((session) => session.started_at >= todayStartMs());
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
export const saved = () => savedToday;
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
  const known = new Set(savedToday.map((session) => session.client_id));
  // Work belongs to the day it started on, also when it runs past the start of the next.
  return found.filter((session) => !known.has(session.client_id) && session.started_at >= todayStartMs()).map(withDay);
}

// The last days with any recorded work before today, newest first: [{ date, seconds }].
// Days off are skipped, so there's always a real day to compare with.
export function lastWorkedDays(count) {
  const found = [];
  for (let back = 1; back <= COMPARE_DAYS && found.length < count; back += 1) {
    const date = addDays(startOfToday(), -back);
    const key = dayKey(date);
    const seconds = recent().reduce((sum, session) => (session.day === key ? sum + session.focus_seconds : sum), 0);
    if (seconds >= 60) found.push({ date, seconds });
  }
  return found;
}

export function init(appCtx) {
  ctx = appCtx;
  engine.onSaved(load);
  // Keeps it right if the app is open across the start of a day.
  engine.subscribe(() => {
    if (loadedDay && dayKey(startOfToday()) !== loadedDay) load();
  });
}
