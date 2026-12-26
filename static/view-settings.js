import {
  api, attempt, confirmButton, fmtTimeOfDay, h, SCENES, sceneStyle, setDayStartHour, setTimeFormat, showToast,
} from './common.js';
import { playChime } from './engine.js';
import { dayBit } from './goals.js';
import { resolveTabIcon, TAB_ICONS, tabIconUrl } from './icons.js';

const COLOR_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export async function mount(root, ctx) {
  const container = h('div', { class: 'page narrow' });
  root.append(container);
  let draggedFile = null;
  let orderSaves = Promise.resolve();

  async function mutate(action) {
    if (await attempt(action) === undefined) return;
    await attempt(ctx.refresh);
    render();
  }

  function nameInput(value, label, url) {
    const input = h('input', {
      type: 'text',
      maxLength: 80,
      value,
      'aria-label': label,
      onchange: () => mutate(() => api.patch(url, { name: input.value })),
    });
    return input;
  }

  function addForm(placeholder, submit) {
    const input = h('input', { type: 'text', maxLength: 80, placeholder, 'aria-label': placeholder, required: true });
    return h('form', {
      class: 'add-row',
      onsubmit: (event) => {
        event.preventDefault();
        submit(input.value);
      },
    }, input, h('button', { type: 'submit', class: 'btn btn-quiet' }, 'Add'));
  }

  function colorPicker(group) {
    return h('div', { class: 'swatches', role: 'group', 'aria-label': `Color for ${group.name}` },
      COLOR_SLOTS.map((slot) => h('button', {
        type: 'button',
        class: 'swatch',
        style: `background:var(--series-${slot})`,
        'aria-label': `Color ${slot}`,
        'aria-pressed': String(group.color === slot),
        onclick: () => mutate(() => api.patch(`/api/groups/${group.id}`, { color: slot })),
      })));
  }

  function groupsSection() {
    const groups = ctx.groups.filter((g) => !g.archived);
    const nextColor = (groups.length % 8) + 1;
    return h('section', { class: 'card' },
      h('h2', null, 'Groups and items'),
      h('p', { class: 'hint' }, 'Deleting hides a group or item from the timer. Its recorded Pomodoros and stopwatch runs stay in your stats.'),
      groups.map((group) => h('div', { class: 'group' },
        h('div', { class: 'group-head' },
          nameInput(group.name, 'Group name', `/api/groups/${group.id}`),
          confirmButton('Delete group', () => mutate(() => api.del(`/api/groups/${group.id}`)))),
        colorPicker(group),
        h('ul', { class: 'item-list' }, ctx.items.filter((i) => i.group_id === group.id && !i.archived).map((item) => h('li', null,
          nameInput(item.name, 'Item name', `/api/items/${item.id}`),
          confirmButton('Delete', () => mutate(() => api.del(`/api/items/${item.id}`)))))),
        addForm('New item', (name) => mutate(() => api.post('/api/items', { group_id: group.id, name }))))),
      addForm('New group', (name) => mutate(() => api.post('/api/groups', { name, color: nextColor }))));
  }

  function presetRow(preset) {
    const focus = h('input', { type: 'number', min: 1, max: 600, value: preset.focus_min, 'aria-label': 'Focus minutes' });
    const rest = h('input', { type: 'number', min: 1, max: 240, value: preset.break_min, 'aria-label': 'Break minutes' });
    const long = h('input', { type: 'number', min: 0, max: 240, value: preset.long_break_min, 'aria-label': 'Long break minutes' });
    const save = () => mutate(() => api.patch(`/api/presets/${preset.id}`, {
      focus_min: Number(focus.value), break_min: Number(rest.value), long_break_min: Number(long.value),
    }));
    [focus, rest, long].forEach((input) => input.addEventListener('change', save));
    return h('li', { class: 'preset' },
      h('label', null, 'Focus ', focus, ' min'),
      h('label', null, 'Break ', rest, ' min'),
      h('label', null, 'Long break ', long, ' min'),
      confirmButton('Delete', () => mutate(() => api.del(`/api/presets/${preset.id}`))));
  }

  function presetsSection() {
    const focus = h('input', { type: 'number', min: 1, max: 600, value: 30, required: true, 'aria-label': 'New preset focus minutes' });
    const rest = h('input', { type: 'number', min: 1, max: 240, value: 5, required: true, 'aria-label': 'New preset break minutes' });
    const long = h('input', { type: 'number', min: 0, max: 240, value: 0, required: true, 'aria-label': 'New preset long break minutes' });
    return h('section', { class: 'card' },
      h('h2', null, 'Timer presets'),
      h('p', { class: 'hint' }, 'A long break of 0 turns it off for that preset.'),
      h('ul', { class: 'item-list' }, ctx.presets.map(presetRow)),
      h('form', {
        class: 'add-row',
        onsubmit: (event) => {
          event.preventDefault();
          mutate(() => api.post('/api/presets', {
            focus_min: Number(focus.value), break_min: Number(rest.value), long_break_min: Number(long.value),
          }));
        },
      },
      h('label', null, 'Focus ', focus, ' min'),
      h('label', null, 'Break ', rest, ' min'),
      h('label', null, 'Long break ', long, ' min'),
      h('button', { type: 'submit', class: 'btn btn-quiet' }, 'Add preset')),
      h('div', { class: 'add-row' },
        confirmButton('Restore default presets', () => mutate(() => api.post('/api/presets/reset', {})))));
  }

  function defaultsSection() {
    return h('section', { class: 'card' },
      h('h2', null, 'Restore defaults'),
      h('p', { class: 'hint' },
        'Puts timer behavior, the theme, the browser tab, the background and the time settings back as they were '
        + 'at the start. Your groups, items, presets, goals, tasks and recorded work stay as they are.'),
      confirmButton('Restore default settings', () => mutate(async () => {
        const settings = await api.post('/api/settings/reset', {});
        Object.assign(ctx.settings, settings);
        ctx.applyTheme();
        ctx.applyTabIcon();
        ctx.applyScene();
        return settings;
      })));
  }

  function parseGoalScope(value) {
    if (value === 'all') return { scope: 'all', scope_id: null };
    const [scope, id] = value.split(':');
    return { scope, scope_id: Number(id) };
  }

  function goalScopeSelect(goal) {
    const select = h('select', { 'aria-label': 'What counts towards this goal' },
      h('option', { value: 'all' }, 'Everything'),
      ctx.groups.filter((group) => !group.archived).map((group) => h('optgroup', { label: group.name },
        h('option', { value: `group:${group.id}` }, `All of ${group.name}`),
        ctx.items.filter((item) => item.group_id === group.id && !item.archived).map((item) => (
          h('option', { value: `item:${item.id}` }, item.name))))));
    select.value = goal.scope === 'all' ? 'all' : `${goal.scope}:${goal.scope_id}`;
    return select;
  }

  // A goal counts finished Pomodoros, or time (shown in hours, stored in minutes).
  function goalEditor(goal) {
    const inTime = goal.measure === 'minutes';
    const target = h('input', inTime
      ? { type: 'number', min: 0.25, max: 24, step: 0.25, value: goal.target / 60, 'aria-label': 'Hours per day' }
      : { type: 'number', min: 1, max: 50, value: goal.target, 'aria-label': 'Pomodoros per day' });
    const measure = h('select', { 'aria-label': 'Measured in' },
      h('option', { value: 'pomodoros' }, 'Pomodoros'),
      h('option', { value: 'minutes' }, 'hours'));
    measure.value = goal.measure;
    const scope = goalScopeSelect(goal);
    const targetValue = () => (inTime ? Math.round(Number(target.value) * 60) : Number(target.value));
    const save = (changes) => mutate(() => api.patch(`/api/goals/${goal.id}`, {
      target: targetValue(),
      measure: goal.measure,
      ...parseGoalScope(scope.value),
      days: goal.days,
      per_week: goal.per_week,
      auto_plan: Boolean(goal.auto_plan),
      ...changes,
    }));
    target.addEventListener('change', () => save());
    scope.addEventListener('change', () => save());
    // Switching measure starts from a sensible amount: 4 Pomodoros, or 1 hour.
    measure.addEventListener('change', () => save({ measure: measure.value, target: measure.value === 'minutes' ? 60 : 4 }));

    const dayChips = WEEKDAYS.map((name, index) => h('button', {
      type: 'button',
      class: 'dow',
      title: name,
      'aria-label': name,
      'aria-pressed': String(Boolean(goal.days & dayBit(index))),
      onclick: () => {
        const days = goal.days ^ dayBit(index);
        if (days) save({ days });
        else showToast('A goal needs at least one day.');
      },
    }, name.slice(0, 2)));

    // On fixed weekdays (the default), or on any N days of the week.
    const schedule = h('select', {
      'aria-label': 'When this goal applies',
      onchange: () => save({ per_week: schedule.value === 'week' ? 3 : null }),
    }, h('option', { value: 'days' }, 'On these days'), h('option', { value: 'week' }, 'Any days:'));
    schedule.value = goal.per_week ? 'week' : 'days';
    const perWeek = h('input', {
      type: 'number', min: 1, max: 7, value: goal.per_week ?? 3, 'aria-label': 'Days a week',
      onchange: () => {
        const value = Number(perWeek.value);
        if (Number.isInteger(value) && value >= 1 && value <= 7) save({ per_week: value });
        else showToast('Days a week must be a whole number from 1 to 7.');
      },
    });
    const when = goal.per_week
      ? h('div', { class: 'dows' }, schedule, perWeek, h('span', null, 'days a week'))
      : h('div', { class: 'dows', role: 'group', 'aria-label': 'Days this goal applies' }, schedule, dayChips);

    // Adding to the planner needs one thing to plan on set days.
    const whyNot = goal.scope === 'all'
      ? 'Not for "Everything": there is no one thing to plan.'
      : goal.per_week ? 'Not for "any days" goals: there is no set day to plan.' : '';
    const autoPlan = h('label', { class: 'goal-auto' },
      h('input', {
        type: 'checkbox',
        checked: Boolean(goal.auto_plan) && !whyNot,
        disabled: Boolean(whyNot),
        onchange: (event) => save({ auto_plan: event.target.checked }),
      }),
      h('span', null, 'Add to the planner on its days'),
      whyNot ? h('small', null, whyNot) : null);

    return h('li', { class: 'goal-editor' },
      h('div', { class: 'goal-main' },
        target,
        measure,
        h('span', null, 'of'),
        scope,
        confirmButton('Delete', () => mutate(() => api.del(`/api/goals/${goal.id}`)))),
      when,
      autoPlan);
  }

  function goalsSection() {
    return h('section', { class: 'card' },
      h('h2', null, 'Daily goals'),
      h('p', { class: 'hint' }, 'Pomodoro goals count finished Pomodoros. Hour goals count all the time you record, '
        + 'with the stopwatch or the Pomodoro timer. Each goal has its own streak, and days you leave unselected are '
        + 'rest days, so they never break it. With "Add to the planner", the goal appears in the plan on its days; '
        + 'delete it from a day you\'d rather not see it, and the goal still counts as usual.'),
      h('ul', { class: 'item-list' }, ctx.goals.map(goalEditor)),
      h('button', {
        type: 'button',
        class: 'btn btn-quiet',
        onclick: () => mutate(() => api.post('/api/goals', { target: 4, scope: 'all', days: 127 })),
      }, 'Add goal'));
  }

  // onEnable can refuse turning it on; onChange runs after the new value is set.
  function toggle(key, label, help, onEnable, onChange) {
    const input = h('input', {
      type: 'checkbox',
      checked: ctx.settings[key],
      onchange: async () => {
        if (input.checked && onEnable && !(await onEnable())) {
          input.checked = false;
          return;
        }
        attempt(() => ctx.saveSetting({ [key]: input.checked }));
        onChange?.();
      },
    });
    return h('label', { class: 'toggle' }, input, h('span', null, h('strong', null, label), h('small', null, help)));
  }

  function numberSetting(key, label, help, min, max) {
    const input = h('input', {
      type: 'number',
      min,
      max,
      value: ctx.settings[key],
      'aria-label': label,
      onchange: () => {
        const value = Number(input.value);
        if (!Number.isInteger(value) || value < min || value > max) {
          showToast(`${label} must be a whole number from ${min} to ${max}`);
          input.value = ctx.settings[key];
          return;
        }
        attempt(() => ctx.saveSetting({ [key]: value }));
      },
    });
    return h('div', { class: 'number-setting' }, h('span', null, h('strong', null, label), h('small', null, help)), input);
  }

  // When a day starts: work before this hour counts for the evening before.
  function dayStartSetting() {
    const select = h('select', {
      'aria-label': 'Day starts at',
      onchange: () => {
        const hour = Number(select.value);
        setDayStartHour(hour);
        attempt(() => ctx.saveSetting({ dayStartHour: hour }));
      },
    });
    // Rebuilt when the time format changes, so the hours read the way you chose.
    select.fillOptions = () => {
      select.replaceChildren(...Array.from({ length: 7 }, (_, hour) => h('option', { value: hour },
        hour ? fmtTimeOfDay(hour) : `${fmtTimeOfDay(0)} (midnight)`)));
      select.value = ctx.settings.dayStartHour;
    };
    select.fillOptions();
    return h('div', { class: 'number-setting' },
      h('span', null, h('strong', null, 'Day starts at'),
        h('small', null, 'Work before this time counts for the day before, so a late evening stays one day.')),
      select);
  }

  // 24-hour (13:30) or 12-hour (1:30 PM) times on the Today panel, the Plan page and Stats.
  function timeFormatSetting(dayStart) {
    const select = h('select', {
      'aria-label': 'Time format',
      onchange: () => {
        setTimeFormat(select.value);
        attempt(() => ctx.saveSetting({ timeFormat: select.value }));
        dayStart.querySelector('select').fillOptions();
      },
    },
    h('option', { value: '24h' }, '24-hour (13:30)'),
    h('option', { value: '12h' }, '12-hour (1:30 PM)'));
    select.value = ctx.settings.timeFormat;
    return h('div', { class: 'number-setting' },
      h('span', null, h('strong', null, 'Time format'),
        h('small', null, 'How times of day are shown on the Today panel, the Plan page and Stats.')),
      select);
  }

  async function askNotifications() {
    if (!('Notification' in window)) {
      showToast('This browser does not support notifications.');
      return false;
    }
    if (await Notification.requestPermission() === 'granted') return true;
    showToast('Notifications are blocked for this site in your browser settings.');
    return false;
  }

  function behaviorSection() {
    const dayStart = dayStartSetting();
    return h('section', { class: 'card' },
      h('h2', null, 'Timer behavior'),
      dayStart,
      timeFormatSetting(dayStart),
      toggle('autoStartBreak', 'Start breaks automatically', 'When off, the timer keeps counting overtime until you start the break.'),
      toggle('autoStartFocus', 'Start the next Pomodoro automatically', 'After a break, begin the next round on its own.'),
      numberSetting('maxAutoRounds', 'Automatic rounds in a row', 'Stops after this many, so it does not run all night.', 1, 20),
      numberSetting('longBreakEvery', 'Pomodoros before a long break', 'Only finished Pomodoros count. Used by presets that have a long break.', 2, 12),
      numberSetting('maxOvertimeMin', 'Overtime limit (minutes)', 'Pauses the timer if overtime reaches this. 0 means no limit.', 0, 480),
      numberSetting('maxStopwatchHours', '"Still there?" check (hours)', 'Pauses the stopwatch after this long. Press Resume to carry on. 0 turns it off.', 0, 24),
      toggle('sound', 'Sound', 'Plays a chime when a Pomodoro or break ends, and when you reach a time goal.'),
      toggle('notifications', 'Desktop notifications', 'Alerts you when this tab is in the background.', askNotifications),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: playChime }, 'Test sound'));
  }

  // Light or dark pages. The timer page keeps its background and dark glass either way.
  function themeSection() {
    const select = h('select', {
      'aria-label': 'Theme',
      onchange: () => {
        ctx.settings.theme = select.value;
        ctx.applyTheme();
        attempt(() => ctx.saveSetting({ theme: select.value }));
      },
    },
    h('option', { value: 'dark' }, 'Dark'),
    h('option', { value: 'light' }, 'Light'),
    h('option', { value: 'auto' }, 'Automatic (like the computer)'));
    select.value = ctx.settings.theme;
    return h('section', { class: 'card' },
      h('h2', null, 'Theme'),
      h('div', { class: 'number-setting' },
        h('span', null, h('strong', null, 'Light or dark'),
          h('small', null, 'For every page except the timer, which uses your background.')),
        select));
  }

  function tabIconSection() {
    return h('section', { class: 'card' },
      h('h2', null, 'Browser tab'),
      toggle('tabTimer', 'Show the timer in the tab', 'The tab title counts down while a Pomodoro, break or stopwatch runs.', null, ctx.applyTabTitle),
      h('div', { class: 'icon-grid' }, TAB_ICONS.map((icon) => h('button', {
        type: 'button',
        class: 'icon-choice',
        'aria-pressed': String(resolveTabIcon(ctx.settings.tabIcon) === icon.id),
        onclick: () => mutate(async () => {
          await ctx.saveSetting({ tabIcon: icon.id });
          ctx.applyTabIcon();
          return true;
        }),
      },
      h('span', { class: 'icon-sizes' },
        h('img', { src: tabIconUrl(icon.id), alt: '', width: 40, height: 40 }),
        h('img', { src: tabIconUrl(icon.id), alt: '', width: 16, height: 16 })),
      icon.label))));
  }

  function chooseBackground(value) {
    mutate(async () => {
      await ctx.saveSetting({ background: value });
      ctx.applyScene();
      return true;
    });
  }

  // A div rather than a <button>, because Firefox won't start a drag from a button.
  function backgroundChoice(value, label) {
    const choose = () => chooseBackground(value);
    return h('div', {
      role: 'button',
      tabIndex: 0,
      class: 'bg-choice',
      style: `background:${sceneStyle(value)}`,
      'aria-label': `Use background: ${label}`,
      'aria-pressed': String(ctx.settings.background === value),
      onclick: choose,
      onkeydown: (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        choose();
      },
    }, value.startsWith('scene:') ? h('span', null, label) : null);
  }

  function moveImage(file, toIndex) {
    const order = ctx.backgrounds.filter((other) => other !== file);
    order.splice(toIndex, 0, file);
    ctx.backgrounds = order;
    render();
    // One at a time, so quick moves can't reach the server out of order.
    orderSaves = orderSaves.then(() => attempt(() => ctx.saveSetting({ backgroundOrder: order })));
  }

  function moveButton(file, index, delta, symbol, label) {
    const target = index + delta;
    return h('button', {
      type: 'button',
      class: 'btn btn-quiet',
      'aria-label': label,
      'data-move': `${delta}:${file}`,
      disabled: target < 0 || target >= ctx.backgrounds.length,
      onclick: () => {
        moveImage(file, target);
        container.querySelector(`[data-move="${delta}:${file}"]`)?.focus();
      },
    }, symbol);
  }

  // "Photo: title, by author. Licence." under the preview, when a built-in photo is chosen.
  function photoCredit() {
    const chosen = ctx.settings.background;
    const credit = chosen.startsWith('image:') ? ctx.backgroundCredits[chosen.slice(6)] : null;
    if (!credit) return null;
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    return h('p', { class: 'bg-credit' }, 'Photo: ', link(credit.source, credit.title), `, by ${credit.author}. `,
      credit.licenseUrl ? link(credit.licenseUrl, credit.license) : credit.license, '.');
  }

  function imageTile(file, index) {
    const selected = ctx.settings.background === `image:${file}`;
    const credit = ctx.backgroundCredits[file];
    const remove = confirmButton('Remove', () => mutate(() => api.del(`/api/backgrounds/${file}`)));
    remove.disabled = selected;
    if (selected) remove.title = 'Choose another background first';

    const tile = h('div', {
      class: 'bg-tile',
      title: credit ? `${credit.title}, by ${credit.author}` : null,
      draggable: true,
      ondragstart: (event) => {
        draggedFile = file;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', file);
        tile.classList.add('dragging');
      },
      ondragend: () => {
        draggedFile = null;
        tile.classList.remove('dragging');
      },
      ondragover: (event) => {
        if (!draggedFile || draggedFile === file) return;
        event.preventDefault();
        tile.classList.add('drop-target');
      },
      ondragleave: () => tile.classList.remove('drop-target'),
      ondrop: (event) => {
        if (!draggedFile || draggedFile === file) return;
        event.preventDefault();
        const moved = draggedFile;
        draggedFile = null;
        moveImage(moved, index);
      },
    },
    backgroundChoice(`image:${file}`, credit ? credit.title : 'your image'),
    h('div', { class: 'bg-tile-actions' },
      moveButton(file, index, -1, '←', 'Move earlier'),
      remove,
      moveButton(file, index, 1, '→', 'Move later')));
    return tile;
  }

  function uploadImages(files) {
    mutate(async () => {
      // One bad file shouldn't stop the rest of the batch.
      for (const file of files) await attempt(() => api.post('/api/backgrounds', file));
      return true;
    });
  }

  function backgroundSection() {
    const upload = h('input', {
      type: 'file',
      accept: 'image/jpeg,image/png,image/webp,image/gif',
      multiple: true,
      class: 'sr-only',
      'aria-label': 'Upload background images',
      onchange: () => uploadImages([...upload.files]),
    });
    const gallery = h('div', { class: 'bg-gallery' },
      h('h3', null, 'Gradients'),
      h('div', { class: 'bg-grid' }, Object.entries(SCENES).map(([id, scene]) => h('div', { class: 'bg-tile' },
        backgroundChoice(`scene:${id}`, scene.label)))),
      h('h3', null, 'Images'),
      h('p', { class: 'hint' }, 'Drag an image to move it, or use the arrows. New uploads appear first. Removing one of your uploads deletes it; removing a built-in photo hides it.'),
      h('div', { class: 'bg-grid' },
        // In the demo the tile stays, so visitors see the feature exists, but it only
        // explains. The server refuses uploads in the demo anyway.
        ctx.demo
          ? h('button', {
            type: 'button',
            class: 'bg-upload',
            onclick: () => showToast('Uploading your own images is turned off in the demo.'),
          }, 'Upload images')
          : h('label', { class: 'bg-upload' }, upload, 'Upload images'),
        ctx.backgrounds.map(imageTile)));
    return h('section', { class: 'card' },
      h('h2', null, 'Background'),
      h('div', { class: 'bg-preview', 'aria-hidden': 'true' },
        h('div', { class: 'bg-preview-scene' }),
        h('div', { class: 'bg-preview-panel' }, h('div', { class: 'bg-preview-ring' }, '25:00'))),
      photoCredit(),
      h('div', { class: 'bg-sliders' },
        sceneSlider('dim', 'Darken background', 90),
        sceneSlider('panelDark', 'Timer and controls darkness', 95)),
      gallery);
  }

  function sceneSlider(key, label, max) {
    const input = h('input', {
      type: 'range',
      min: 0,
      max,
      value: ctx.settings[key],
      'aria-label': label,
      oninput: () => {
        ctx.settings[key] = Number(input.value);
        ctx.applyScene();
      },
      onchange: () => attempt(() => ctx.saveSetting({ [key]: Number(input.value) })),
    });
    return h('label', { class: 'slider' }, h('span', null, label), input);
  }

  function render() {
    container.replaceChildren(
      h('h1', null, 'Settings'),
      groupsSection(),
      presetsSection(),
      goalsSection(),
      behaviorSection(),
      themeSection(),
      tabIconSection(),
      backgroundSection(),
      defaultsSection(),
    );
  }

  render();
}
