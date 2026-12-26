// Small helpers shared by every view.

// Like "Europe/Madrid". The demo uses it so "today" is the visitor's today.
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || '';

export async function request(method, url, body) {
  const options = { method, headers: { 'X-Time-Zone': TIME_ZONE } };
  if (body instanceof Blob) {
    options.body = body;
    options.headers['Content-Type'] = body.type;
  } else if (body !== undefined) {
    options.body = JSON.stringify(body);
    options.headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  patch: (url, body) => request('PATCH', url, body),
  put: (url, body) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
};

// Builds a DOM element. Strings become text nodes, so saved names can't inject HTML.
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}

export function svg(tag, attrs, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null));
  return node;
}

export function uid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fmtClock(totalSeconds) {
  const seconds = Math.max(0, totalSeconds);
  const m = Math.floor(seconds / 60);
  return `${String(m).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function fmtDuration(totalSeconds) {
  if (totalSeconds > 0 && totalSeconds < 60) return `${Math.round(totalSeconds)}s`;
  const minutes = Math.round(totalSeconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// Whole minutes only, never rounded up, for totals that grow while you watch.
export function fmtMinutes(totalSeconds) {
  return fmtDuration(Math.floor(totalSeconds / 60) * 60);
}

export function plural(n, word) {
  return `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
}

export function dayKey(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

// When a day starts (2 AM unless changed in Settings). Work before this hour counts
// for the evening before. The planner uses the same day in minutes: from DAY_START_MIN
// to DAY_END_MIN, which is the same hour the next night.
// These are "live": every module that imports them sees the value set at startup.
export let DAY_ROLLOVER_HOUR = 2;
export let DAY_START_MIN = DAY_ROLLOVER_HOUR * 60;
export let DAY_END_MIN = DAY_START_MIN + 24 * 60;

export function setDayStartHour(hour) {
  DAY_ROLLOVER_HOUR = hour;
  DAY_START_MIN = hour * 60;
  DAY_END_MIN = DAY_START_MIN + 24 * 60;
}

// How times of day are written: "24h" (13:30) or "12h" (1:30 PM). Follows the
// Settings choice, "live" like the day start above.
export let TIME_FORMAT = '24h';

export function setTimeFormat(format) {
  TIME_FORMAT = format === '12h' ? '12h' : '24h';
}

// A time of day from its hour (0–23, or later for after midnight) and minutes.
// short drops ":00" from whole hours in 12-hour time ("1 PM"), for tight labels.
export function fmtTimeOfDay(hours, minutes = 0, { short = false } = {}) {
  const hour = hours % 24;
  const mm = String(minutes).padStart(2, '0');
  if (TIME_FORMAT === '24h') return `${String(hour).padStart(2, '0')}:${mm}`;
  const suffix = hour < 12 ? 'AM' : 'PM';
  const hour12 = hour % 12 || 12;
  return short && !minutes ? `${hour12} ${suffix}` : `${hour12}:${mm} ${suffix}`;
}

// The time of day of a moment (milliseconds since 1970).
export function clockTime(ms) {
  const date = new Date(ms);
  return fmtTimeOfDay(date.getHours(), date.getMinutes());
}

// Two times as a range: "09:00–10:30", or "9:00–10:30 AM" when both share AM or PM.
export function fmtTimeRange(from, to) {
  const sameHalf = TIME_FORMAT === '12h' && from.slice(-2) === to.slice(-2);
  return `${sameHalf ? from.slice(0, -3) : from}–${to}`;
}

// The calendar day a moment counts towards, as midnight of that day.
export function studyDay(date) {
  const day = date.getHours() < DAY_ROLLOVER_HOUR ? date.getDate() - 1 : date.getDate();
  return new Date(date.getFullYear(), date.getMonth(), day);
}

export function startOfToday() {
  return studyDay(new Date());
}

// The exact moment the current day began, for asking the server for today's sessions.
export function todayStartMs() {
  const day = startOfToday();
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), DAY_ROLLOVER_HOUR).getTime();
}

// The stretches of real work in a session between start and end, skipping its pauses.
export function workedSpans(start, end, pauses) {
  const spans = [];
  let cursor = start;
  for (const [from, to] of pauses) {
    if (from > cursor) spans.push([cursor, Math.min(from, end)]);
    cursor = Math.max(cursor, to);
  }
  if (end > cursor) spans.push([cursor, end]);
  return spans;
}

export function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

// Weeks start on Monday.
export function startOfWeek(date) {
  return addDays(date, -((date.getDay() + 6) % 7));
}

export function presetLabel(preset) {
  const label = `${preset.focus_min} / ${preset.break_min}`;
  return preset.long_break_min ? `${label} / ${preset.long_break_min}` : label;
}

let toastTimer;
export function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
}

// Runs an action and reports a failure instead of leaving the page silently stale.
export async function attempt(action) {
  try {
    return await action();
  } catch (error) {
    showToast(error.message);
    return undefined;
  }
}

// A delete button that needs a second click, so a stray click can't lose data.
export function confirmButton(label, onConfirm, className = 'btn btn-quiet') {
  const button = h('button', { type: 'button', class: className }, label);
  let timer;
  button.addEventListener('click', () => {
    if (button.dataset.armed) {
      clearTimeout(timer);
      onConfirm();
      return;
    }
    button.dataset.armed = '1';
    button.textContent = 'Sure?';
    timer = setTimeout(() => {
      delete button.dataset.armed;
      button.textContent = label;
    }, 3000);
  });
  return button;
}

export function itemOptions(ctx, selectedId) {
  const options = [];
  for (const group of ctx.groups.filter((g) => !g.archived)) {
    const items = ctx.items.filter((i) => i.group_id === group.id && !i.archived);
    if (!items.length) continue;
    options.push(h('optgroup', { label: group.name },
      items.map((item) => h('option', { value: item.id, selected: item.id === selectedId }, item.name))));
  }
  return options;
}

export const SCENES = {
  midnight: { label: 'Midnight', css: 'radial-gradient(120% 90% at 20% 10%, #2a3c7c 0%, transparent 60%), radial-gradient(100% 80% at 85% 90%, #4d2f76 0%, transparent 55%), #0b1023' },
  dawn: { label: 'Dawn', css: 'radial-gradient(110% 70% at 75% 100%, #f2a65a 0%, transparent 60%), radial-gradient(90% 70% at 15% 75%, #c8577f 0%, transparent 60%), linear-gradient(180deg, #27325f 0%, #6a4a86 100%)' },
  forest: { label: 'Forest', css: 'radial-gradient(90% 70% at 25% 15%, #3f7d5a 0%, transparent 60%), radial-gradient(110% 80% at 85% 95%, #1f5a55 0%, transparent 60%), #0c1f1a' },
  ocean: { label: 'Ocean', css: 'radial-gradient(100% 70% at 80% 10%, #1f8fa8 0%, transparent 60%), radial-gradient(110% 80% at 10% 95%, #1a4f96 0%, transparent 60%), #06182b' },
  slate: { label: 'Slate', css: 'linear-gradient(160deg, #3a4656 0%, #1c222b 60%, #12161c 100%)' },
  redhour: { label: 'Redhour', css: 'radial-gradient(100% 80% at 15% 10%, #e5483a 0%, transparent 55%), radial-gradient(100% 80% at 90% 100%, #7a1f2b 0%, transparent 60%), #1a0b0d' },
  aero: { label: 'Aero', css: 'radial-gradient(80% 50% at 50% 0%, rgba(255, 255, 255, 0.55) 0%, transparent 70%), radial-gradient(120% 60% at 50% 115%, #5fbf3a 0%, transparent 60%), linear-gradient(180deg, #1e7fd6 0%, #5ab4ef 55%, #9fd8f5 100%)' },
  aqua: { label: 'Aqua', css: 'radial-gradient(90% 60% at 30% 0%, rgba(255, 255, 255, 0.45) 0%, transparent 60%), radial-gradient(100% 80% at 80% 100%, #0aa6a6 0%, transparent 60%), linear-gradient(180deg, #0b5fa5 0%, #0a3d6b 100%)' },
};

export function sceneStyle(background) {
  if (background.startsWith('image:')) {
    return `url("/backgrounds/${background.slice(6)}") center / cover no-repeat, #111`;
  }
  return (SCENES[background.slice(6)] || SCENES.midnight).css;
}
