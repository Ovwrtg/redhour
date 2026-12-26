// A chime, a notification (if turned on) and a message the moment a time goal is reached,
// on whichever page you are, also in the middle of a Pomodoro.
//
// Only time goals: a Pomodoro goal is reached by finishing a Pomodoro, which chimes already.

import { dayKey, fmtDuration, showToast, startOfToday } from './common.js';
import * as engine from './engine.js';
import { goalAppliesOn, goalLabel, goalProgress } from './goals.js';
import * as today from './today.js';

const ANNOUNCED_KEY = 'pomodoro.goalsReached';

// Which goals were announced today. Kept in the browser so a second tab, or stopping and
// starting again around the target, doesn't announce the same goal twice.
function announcedToday(day) {
  try {
    const stored = JSON.parse(localStorage.getItem(ANNOUNCED_KEY));
    return stored?.day === day ? stored.goals : [];
  } catch {
    return [];
  }
}

export function forget() {
  localStorage.removeItem(ANNOUNCED_KEY);
}

export function init(ctx) {
  // Each goal's minutes at the last tick. A goal is announced only when it's seen
  // crossing its target, never because it was already reached when the page opened.
  const before = new Map();

  engine.subscribe((frame) => {
    if (!today.isLoaded()) return;
    const date = startOfToday();
    const day = dayKey(date);
    const goals = ctx.goals.filter((goal) => goal.measure === 'minutes' && goalAppliesOn(goal, date));
    if (!goals.length) return;
    const sessions = [...today.saved(), ...today.extra(frame)];
    for (const goal of goals) {
      // The target is part of the key, so raising a goal gives it a new moment to reach.
      const key = [day, goal.id, goal.scope, goal.scope_id, goal.target].join('|');
      const done = goalProgress(goal, sessions, ctx);
      const crossed = before.has(key) && before.get(key) < goal.target && done >= goal.target;
      before.set(key, done);
      if (!crossed) continue;
      const announced = announcedToday(day);
      if (announced.includes(key)) continue;
      localStorage.setItem(ANNOUNCED_KEY, JSON.stringify({ day, goals: [...announced, key] }));
      const amount = fmtDuration(goal.target * 60);
      const text = goal.scope === 'all' ? `${amount} recorded today.` : `${amount} of ${goalLabel(goal, ctx)} today.`;
      // When it was really reached: the engine stays quiet about things long past, such as
      // a goal passed while the computer was asleep.
      const reachedAt = Date.now() - (done - goal.target) * 60000;
      if (engine.alertGoal('Goal reached', text, reachedAt)) showToast(`Goal reached: ${text}`);
    }
  });
}
