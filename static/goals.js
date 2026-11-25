// Daily goals: a minimum per day, of what, on which weekdays.
//
// A goal is measured in finished Pomodoros ("4 Studies Pomodoros"), or in time
// ("2 hours of Gym"). Time goals count every minute recorded in their scope:
// stopwatch runs, and Pomodoros too, finished or not. Each goal has its own streak.
//
// A goal applies on fixed weekdays, or, with per_week set, on any N days of the
// week ("3 days a week"). A weekly goal's streak is counted in weeks. See DESIGN.md.

import { addDays, dayKey, fmtDuration, plural, startOfWeek } from './common.js';

// Days are stored as one number with a bit per weekday, Monday first.
export const dayBit = (mondayIndex) => 1 << mondayIndex;
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// A weekly goal can be done on any day, so it applies every day.
export function goalAppliesOn(goal, date) {
  if (goal.per_week) return true;
  return Boolean(goal.days & dayBit((date.getDay() + 6) % 7));
}

// "every day", "Mon–Fri", "weekends", "Mon, Wed, Fri" or "3 days a week".
export function goalDaysText(goal) {
  if (goal.per_week) return `${plural(goal.per_week, 'day')} a week`;
  if (goal.days === 127) return 'every day';
  if (goal.days === 31) return 'Mon–Fri';
  if (goal.days === 96) return 'weekends';
  return SHORT_DAYS.filter((_, index) => goal.days & dayBit(index)).join(', ');
}

function countsTowards(goal, session, ctx) {
  if (goal.scope === 'all') return true;
  if (goal.scope === 'item') return session.item_id === goal.scope_id;
  return ctx.items.find((item) => item.id === session.item_id)?.group_id === goal.scope_id;
}

// Finished Pomodoros, or minutes of recorded work, that count towards a goal.
export function goalProgress(goal, sessions, ctx) {
  const mine = sessions.filter((session) => countsTowards(goal, session, ctx));
  if (goal.measure === 'minutes') return mine.reduce((sum, session) => sum + session.focus_seconds, 0) / 60;
  return mine.filter((session) => session.mode === 'pomodoro' && session.completed).length;
}

export function goalLabel(goal, ctx) {
  if (goal.scope === 'all') return goal.measure === 'minutes' ? 'Time' : 'Daily goal';
  const source = goal.scope === 'item' ? ctx.items : ctx.groups;
  return source.find((entry) => entry.id === goal.scope_id)?.name ?? 'Goal';
}

// "4 pomodoros of Studies" or "2h of Gym".
export function goalDescription(goal, ctx) {
  const what = goal.scope === 'all' ? 'anything' : goalLabel(goal, ctx);
  const amount = goal.measure === 'minutes' ? fmtDuration(goal.target * 60) : plural(goal.target, 'pomodoro');
  return `${amount} of ${what}`;
}

// "3 / 4" or "1h 10m / 2h".
export function goalProgressText(goal, done) {
  if (goal.measure === 'minutes') return `${fmtDuration(Math.floor(done) * 60) || '0m'} / ${fmtDuration(goal.target * 60)}`;
  return `${done} / ${goal.target}`;
}

// Returns a function that says whether a date was 'met', 'missed' or a 'rest' day for
// the given goals together. The sessions need the .day key of their planning day.
// A weekly goal never makes a day "missed": skipping it today is allowed.
export function goalStatusChecker(sessions, ctx, goals = ctx.goals) {
  const byDay = new Map();
  for (const session of sessions) {
    if (!byDay.has(session.day)) byDay.set(session.day, []);
    byDay.get(session.day).push(session);
  }
  return (date) => {
    const list = byDay.get(dayKey(date)) ?? [];
    const reached = (goal) => goalProgress(goal, list, ctx) >= goal.target;
    const fixed = goals.filter((goal) => !goal.per_week && goalAppliesOn(goal, date));
    if (fixed.some((goal) => !reached(goal))) return 'missed';
    if (fixed.length || goals.some((goal) => goal.per_week && reached(goal))) return 'met';
    return 'rest';
  };
}

// How many days this week a weekly goal has been reached.
export function daysThisWeek(goal, sessions, ctx, today) {
  const status = goalStatusChecker(sessions, ctx, [goal]);
  let count = 0;
  for (let date = startOfWeek(today); date <= today; date = addDays(date, 1)) {
    if (status(date) === 'met') count += 1;
  }
  return count;
}

// A weekly goal's streak, in weeks. This week only counts once it's done, and not
// having done it yet doesn't break anything, just like today for a daily goal.
function weeklyStreaks(goal, sessions, ctx, firstDay, today) {
  const status = goalStatusChecker(sessions, ctx, [goal]);
  const thisWeek = startOfWeek(today);
  const weekDone = (start) => {
    let count = 0;
    for (let i = 0; i < 7; i += 1) {
      const date = addDays(start, i);
      if (date <= today && status(date) === 'met') count += 1;
    }
    return count >= goal.per_week;
  };
  let longest = 0;
  let run = 0;
  for (let week = startOfWeek(firstDay); week <= thisWeek; week = addDays(week, 7)) {
    if (weekDone(week)) {
      run += 1;
      longest = Math.max(longest, run);
    } else if (week < thisWeek) {
      run = 0;
    }
  }
  let current = weekDone(thisWeek) ? 1 : 0;
  for (let week = addDays(thisWeek, -7); week >= startOfWeek(firstDay) && weekDone(week); week = addDays(week, -7)) {
    current += 1;
  }
  return { current, longest, unit: 'week' };
}

// Rest days neither add to a streak nor break it.
export function goalStreaks(status, firstDay, today) {
  let longest = 0;
  let run = 0;
  for (let date = firstDay; date <= today; date = addDays(date, 1)) {
    const state = status(date);
    if (state === 'met') {
      run += 1;
      longest = Math.max(longest, run);
    } else if (state === 'missed' && date < today) {
      run = 0;
    }
  }

  // Today only counts once it's met, and not having met it yet doesn't break anything.
  let current = status(today) === 'met' ? 1 : 0;
  for (let date = addDays(today, -1); date >= firstDay; date = addDays(date, -1)) {
    const state = status(date);
    if (state === 'missed') break;
    if (state === 'met') current += 1;
  }
  return { current, longest };
}

// One goal's own streak: { current, longest, unit } where unit is 'day' or 'week'.
export function streakFor(goal, sessions, ctx, firstDay, today) {
  if (goal.per_week) return weeklyStreaks(goal, sessions, ctx, firstDay, today);
  return { ...goalStreaks(goalStatusChecker(sessions, ctx, [goal]), firstDay, today), unit: 'day' };
}
