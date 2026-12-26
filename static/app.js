import {
  api, attempt, confirmButton, fmtClock, h, SCENES, sceneStyle, setDayStartHour, setTimeFormat, showToast,
} from './common.js';
import * as engine from './engine.js';
import * as goalAlerts from './goal-alerts.js';
import { tabIconUrl } from './icons.js';
import * as today from './today.js';
import * as timerView from './view-timer.js';
import * as tasksView from './view-tasks.js';
import * as planView from './view-plan.js';
import * as statsView from './view-stats.js';
import * as settingsView from './view-settings.js';

const pomodoroView = { mount: (root, ctx) => timerView.mount(root, ctx, 'pomodoro') };
const stopwatchView = { mount: (root, ctx) => timerView.mount(root, ctx, 'stopwatch') };
const ROUTES = { '': pomodoroView, stopwatch: stopwatchView, plan: planView, tasks: tasksView, stats: statsView, settings: settingsView };
const SCENE_ROUTES = new Set(['', 'stopwatch']);

function currentRoute() {
  const name = location.hash.replace(/^#\/?/, '');
  return Object.hasOwn(ROUTES, name) ? name : '';
}

const view = document.getElementById('view');
const scene = document.getElementById('scene');
const badge = document.getElementById('run-badge');

const systemDark = matchMedia('(prefers-color-scheme: dark)');

const ctx = {
  settings: {},
  groups: [],
  items: [],
  presets: [],
  goals: [],
  tasks: [],
  pendingTask: null,
  backgrounds: [],
  // Title, author and licence of each built-in photo, by file name.
  backgroundCredits: {},
  // In the demo: { expiresAt } for this visitor's sandbox. null in the personal instance.
  demo: null,
  async refresh() {
    const data = await api.get('/api/bootstrap');
    Object.assign(ctx.settings, data.settings);
    // A gradient taken out of the app gives way to the default. (The server does the
    // same for photos, but only the page knows the gradients.)
    if (!(ctx.settings.background.startsWith('image:') || ctx.settings.background.slice(6) in SCENES)) {
      ctx.settings.background = 'scene:midnight';
    }
    setDayStartHour(ctx.settings.dayStartHour);
    setTimeFormat(ctx.settings.timeFormat);
    ctx.groups = data.groups;
    ctx.items = data.items;
    ctx.presets = data.presets;
    ctx.goals = data.goals;
    ctx.tasks = data.tasks;
    ctx.backgrounds = data.backgrounds;
    ctx.backgroundCredits = data.backgroundCredits;
    ctx.demo = data.demo;
  },
  async saveSetting(changes) {
    Object.assign(ctx.settings, changes);
    await api.put('/api/settings', changes);
  },
  applyTabIcon() {
    document.getElementById('tab-icon').href = tabIconUrl(ctx.settings.tabIcon);
  },
  applyTheme() {
    // Light or dark pages: the choice in Settings, or with "auto" the computer's setting.
    // The browser keeps a copy so index.html can apply it before the page is drawn.
    const theme = ctx.settings.theme;
    document.documentElement.dataset.theme = theme === 'auto' ? (systemDark.matches ? 'dark' : 'light') : theme;
    try { localStorage.setItem('theme', theme); } catch { /* only a head start */ }
  },
  applyScene() {
    // Set on the page root so the timer and the Settings preview both use them.
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--scene', sceneStyle(ctx.settings.background));
    rootStyle.setProperty('--dim', ctx.settings.dim / 100);
    rootStyle.setProperty('--panel', ctx.settings.panelDark / 100);
  },
};

let unmount = null;
let navigation = 0;

async function route() {
  const key = currentRoute();
  navigation += 1;
  const current = navigation;

  unmount?.();
  unmount = null;
  document.body.classList.toggle('on-scene', SCENE_ROUTES.has(key));
  scene.hidden = !SCENE_ROUTES.has(key);
  document.querySelectorAll('[data-route]').forEach((link) => {
    if (link.dataset.route === key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  // Goals or recorded work may have been changed on the page being left.
  today.load();
  const root = h('div');
  view.replaceChildren(root);
  try {
    const cleanup = await ROUTES[key].mount(root, ctx);
    if (current === navigation) unmount = cleanup;
    else cleanup?.();
  } catch (error) {
    if (current === navigation) showToast(error.message);
  }
  renderBadge(engine.snapshot());
}

function renderBadge(frame) {
  const running = frame.phase !== 'idle';
  const runningRoute = frame.phase === 'stopwatch' ? 'stopwatch' : '';
  badge.hidden = !running || currentRoute() === runningRoute;
  badge.href = `#/${runningRoute}`;

  let text = 'Redhour';
  if (running) {
    let clock = fmtClock(frame.remainingSec);
    if (frame.phase === 'overtime') clock = `+${fmtClock(frame.overtimeSec)}`;
    if (frame.phase === 'stopwatch') clock = fmtClock(frame.elapsedSec);
    const item = ctx.items.find((candidate) => candidate.id === frame.run.itemId);
    const breakName = frame.run.isLongBreak ? 'Long break' : 'Break';
    const label = frame.phase === 'break' ? breakName : item?.name ?? 'Focus';
    text = `${clock} · ${label}`;
    badge.textContent = frame.paused ? `Paused · ${text}` : text;
  }
  document.title = ctx.settings.tabTimer ? text : 'Redhour';
}
ctx.applyTabTitle = () => renderBadge(engine.snapshot());

// The demo's banner: what this is, when the visitor's changes are deleted, and Start over.
function showDemoBanner() {
  const language = navigator.language?.startsWith('en') ? navigator.language : 'en-GB';
  const ends = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(ctx.demo.expiresAt));
  const text = navigator.cookieEnabled
    ? `Demo with made-up data. Try anything: your changes are private and are deleted on ${ends}.`
    : 'This demo needs cookies to keep your changes. Please allow cookies for this site.';
  const startOver = confirmButton('Start over', async () => {
    if (await attempt(() => api.post('/api/demo/start-over', {})) === undefined) return;
    engine.forget();
    goalAlerts.forget();
    location.reload();
  });
  document.body.prepend(h('div', { class: 'demo-banner', role: 'note' }, h('span', null, text), startOver));
}

async function boot() {
  try {
    await ctx.refresh();
  } catch (error) {
    showToast(`Could not load the app: ${error.message}`);
    return;
  }
  if (ctx.demo) showDemoBanner();
  ctx.applyTheme();
  // With "Automatic", follow the computer when it switches between light and dark.
  systemDark.addEventListener('change', () => ctx.applyTheme());
  ctx.applyScene();
  ctx.applyTabIcon();
  today.init(ctx);
  goalAlerts.init(ctx);
  engine.init(ctx.settings);
  engine.subscribe(renderBadge);
  window.addEventListener('hashchange', route);
  route();
}

boot();
