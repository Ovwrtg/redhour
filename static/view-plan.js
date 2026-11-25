// The Plan page. It holds two layouts of the same plan, a calendar and a list,
// and a switch between them that this browser remembers.

import { api, attempt, h, startOfToday } from './common.js';
import * as calendar from './plan-calendar.js';
import * as list from './plan-list.js';

const LAYOUT_KEY = 'pomodoro.planLayout';
const LAYOUTS = [
  { id: 'calendar', label: 'Calendar', view: calendar },
  { id: 'list', label: 'List', view: list },
];

function savedLayout() {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'calendar';
  } catch {
    return 'calendar';
  }
}

export async function mount(root, ctx) {
  // Shared by both layouts, so switching keeps you on the same week.
  const state = { day: startOfToday() };
  let layout = savedLayout();
  let cleanup = null;
  let showing = 0;

  const body = h('div', { class: 'plan-body' });
  const buttons = LAYOUTS.map((entry) => h('button', {
    type: 'button',
    class: 'chip chip-solid chip-small',
    onclick: () => {
      if (layout === entry.id) return;
      layout = entry.id;
      try { localStorage.setItem(LAYOUT_KEY, layout); } catch { /* only a convenience */ }
      show();
    },
  }, entry.label));

  root.append(h('div', { class: 'page plan-page' },
    h('div', { class: 'plan-head' },
      h('h1', null, 'Plan'),
      h('div', { class: 'filters', role: 'group', 'aria-label': 'Layout' }, buttons)),
    body));

  async function show() {
    showing += 1;
    const current = showing;
    cleanup?.();
    cleanup = null;
    LAYOUTS.forEach((entry, index) => buttons[index].setAttribute('aria-pressed', String(entry.id === layout)));
    const view = LAYOUTS.find((entry) => entry.id === layout).view;
    const container = h('div');
    body.replaceChildren(container);
    const done = await attempt(() => view.mount(container, ctx, state));
    // A quick second click may have switched layouts while this one loaded.
    if (current === showing) cleanup = done ?? null;
    else done?.();
  }

  // Tasks may have changed on the Tasks page since the app loaded.
  ctx.tasks = await api.get('/api/tasks');
  await show();
  return () => cleanup?.();
}
