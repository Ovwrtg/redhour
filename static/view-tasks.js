// The Eisenhower matrix: four boxes that sort tasks by urgency and importance.

import {
  addDays, api, attempt, confirmButton, dayKey, fmtDuration, h, itemOptions, plural, showToast, startOfToday,
} from './common.js';
import * as engine from './engine.js';
import { askTaskItem } from './item-picker.js';

const QUADRANTS = [
  { id: 1, title: 'Urgent and important', sub: 'Do first' },
  { id: 2, title: 'Important, not urgent', sub: 'Schedule' },
  { id: 3, title: 'Urgent, not important', sub: 'Fit in' },
  { id: 4, title: 'Neither urgent nor important', sub: 'Maybe later' },
];
// Tasks land here unless you choose a box, so writing one down doesn't
// mean deciding where it goes at the same moment.
const INBOX = { id: 0, title: 'Inbox', sub: 'Not sorted yet. Move each task into one of the boxes below.' };
const BOXES = [INBOX, ...QUADRANTS];
// What Focus can start on a task. The task remembers which one you used last.
const FOCUS = {
  pomodoro: { label: '▶ Pomodoro', page: '#/' },
  stopwatch: { label: '⏱ Stopwatch', page: '#/stopwatch' },
};

export async function mount(root, ctx) {
  const container = h('div', { class: 'page' });
  root.append(container);

  let openTaskId = null;
  let draggedTaskId = null;
  let completedOpen = false;
  // The task whose Focus menu (the small arrow) is open.
  let menuTaskId = null;

  async function reload() {
    ctx.tasks = await api.get('/api/tasks');
  }

  async function mutate(action, afterRender) {
    if (await attempt(action) === undefined) return;
    await attempt(reload);
    render();
    afterRender?.();
  }

  const patchTask = (task, changes) => mutate(() => api.patch(`/api/tasks/${task.id}`, changes));

  function moveTask(taskId, quadrant, beforeId) {
    mutate(() => api.patch(`/api/tasks/${taskId}`, { quadrant, before_id: beforeId }));
  }

  // Opens the timer for a task. A task needs an item before its time can be recorded,
  // so the first time, it asks what the task counts under.
  async function focusOn(task, mode) {
    if (engine.snapshot().phase !== 'idle') {
      showToast('Finish or stop what the timer is running first.');
      return;
    }
    const itemId = task.item_id ?? await askTaskItem(ctx, task);
    if (!itemId) return;
    if (task.focus_mode !== mode) await attempt(() => api.patch(`/api/tasks/${task.id}`, { focus_mode: mode }));
    ctx.pendingTask = { ...task, item_id: itemId, focus_mode: mode };
    location.hash = FOCUS[mode].page;
  }

  // A split button: the main part repeats what you did last time on this task,
  // and the arrow offers the other one.
  function focusButton(task) {
    const mode = task.focus_mode === 'stopwatch' ? 'stopwatch' : 'pomodoro';
    const other = mode === 'pomodoro' ? 'stopwatch' : 'pomodoro';
    const open = menuTaskId === task.id;
    return h('div', { class: 'split' },
      h('button', {
        type: 'button',
        class: 'btn btn-quiet split-main',
        'aria-label': `${mode === 'pomodoro' ? 'Start a Pomodoro' : 'Start the stopwatch'} on ${task.title}`,
        onclick: () => focusOn(task, mode),
      }, FOCUS[mode].label),
      h('button', {
        type: 'button',
        class: 'btn btn-quiet split-more',
        'aria-label': `Other ways to focus on ${task.title}`,
        'aria-haspopup': 'menu',
        'aria-expanded': String(open),
        onclick: () => {
          menuTaskId = open ? null : task.id;
          render();
          if (!open) container.querySelector('.split-menu button')?.focus();
        },
      }, '▾'),
      open ? h('div', { class: 'split-menu', role: 'menu' },
        h('button', {
          type: 'button',
          role: 'menuitem',
          onclick: () => {
            menuTaskId = null;
            render();
            focusOn(task, other);
          },
        }, FOCUS[other].label)) : null);
  }

  // "Due today", "Overdue · Mon 23 Nov" or "Due Fri 27 Nov", for a task with a due date.
  function dueLabel(task) {
    if (!task.due_day || task.done) return null;
    const today = dayKey(startOfToday());
    const [year, month, day] = task.due_day.split('-').map(Number);
    const date = new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    if (task.due_day < today) return h('span', { class: 'task-due task-overdue' }, `Overdue · ${date}`);
    if (task.due_day === today) return h('span', { class: 'task-due task-due-today' }, 'Due today');
    if (task.due_day === dayKey(addDays(startOfToday(), 1))) return h('span', { class: 'task-due' }, 'Due tomorrow');
    return h('span', { class: 'task-due' }, `Due ${date}`);
  }

  function taskMeta(task) {
    const item = ctx.items.find((candidate) => candidate.id === task.item_id);
    const group = ctx.groups.find((candidate) => candidate.id === item?.group_id);
    // With an estimate, Pomodoros read as "2 of 3 pomodoros".
    let work = null;
    if (task.estimate) work = `${task.pomodoros} of ${plural(task.estimate, 'pomodoro')}`;
    else if (task.pomodoros) work = plural(task.pomodoros, 'pomodoro');
    const time = task.focus_seconds ? fmtDuration(task.focus_seconds) : null;
    const due = dueLabel(task);
    if (!item && !work && !time && !due) return null;
    return h('div', { class: 'task-meta' },
      due,
      item ? h('span', { class: 'item-cell' },
        h('span', { class: 'legend-swatch', style: `background:var(--series-${group?.color ?? 1})` }),
        h('span', null, item.name)) : null,
      work || time ? h('span', null, [work, time].filter(Boolean).join(' · ')) : null);
  }

  function taskEditor(task) {
    const title = h('input', {
      type: 'text',
      maxLength: 200,
      value: task.title,
      'aria-label': 'Task name',
      onchange: () => patchTask(task, { title: title.value }),
    });
    const item = h('select', {
      'aria-label': 'Linked item',
      onchange: () => patchTask(task, { item_id: item.value ? Number(item.value) : null }),
    }, h('option', { value: '' }, 'No item'), itemOptions(ctx, task.item_id));
    item.value = task.item_id ?? '';
    const quadrant = h('select', {
      'aria-label': 'Box',
      onchange: () => moveTask(task.id, Number(quadrant.value), null),
    }, BOXES.map((box) => h('option', { value: box.id }, box.title)));
    quadrant.value = task.quadrant;
    // Both optional: leave them empty and the task works as before.
    const due = h('input', {
      type: 'date',
      value: task.due_day ?? '',
      'aria-label': 'Due date (optional)',
      onchange: () => patchTask(task, { due_day: due.value || null }),
    });
    const estimate = h('input', {
      type: 'number',
      min: 1,
      max: 100,
      value: task.estimate ?? '',
      placeholder: 'No estimate',
      'aria-label': 'Estimate in Pomodoros (optional)',
      onchange: () => {
        const value = Number(estimate.value);
        if (estimate.value && (!Number.isInteger(value) || value < 1 || value > 100)) {
          showToast('The estimate must be a whole number of Pomodoros from 1 to 100.');
          estimate.value = task.estimate ?? '';
          return;
        }
        patchTask(task, { estimate: estimate.value ? value : null });
      },
    });

    return h('div', { class: 'task-editor' },
      title, item, quadrant,
      h('div', { class: 'task-extras' },
        h('label', null, h('span', null, 'Due'), due),
        h('label', null, h('span', null, 'Estimate'), estimate, h('span', { class: 'muted' }, 'Pomodoros'))),
      h('div', { class: 'task-editor-actions' },
        confirmButton('Delete', () => mutate(() => api.del(`/api/tasks/${task.id}`))),
        h('button', {
          type: 'button',
          class: 'btn btn-quiet',
          onclick: () => { openTaskId = null; render(); },
        }, 'Close')));
  }

  function clearDropMarks() {
    container.querySelectorAll('.drop-before, .drop-into').forEach((node) => {
      node.classList.remove('drop-before', 'drop-into');
    });
  }

  // Dragging doesn't work on touch screens, so inbox tasks also get a menu.
  function sortMenu(task) {
    const menu = h('select', {
      class: 'sort-menu',
      'aria-label': `Move ${task.title} to a box`,
      onchange: () => moveTask(task.id, Number(menu.value), null),
    }, h('option', { value: '', disabled: true, selected: true }, 'Move to…'),
    QUADRANTS.map((box) => h('option', { value: box.id }, box.sub)));
    return menu;
  }

  function taskCard(task) {
    const editing = openTaskId === task.id;
    const card = h('li', {
      class: 'task',
      draggable: !editing,
      ondragstart: (event) => {
        draggedTaskId = task.id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', String(task.id));
        card.classList.add('dragging');
      },
      ondragend: () => {
        draggedTaskId = null;
        card.classList.remove('dragging');
        clearDropMarks();
      },
      ondragover: (event) => {
        if (!draggedTaskId || draggedTaskId === task.id) return;
        event.preventDefault();
        event.stopPropagation();
        clearDropMarks();
        card.classList.add('drop-before');
      },
      ondrop: (event) => {
        if (!draggedTaskId || draggedTaskId === task.id) return;
        event.preventDefault();
        event.stopPropagation();
        moveTask(draggedTaskId, task.quadrant, task.id);
        draggedTaskId = null;
      },
    },
    h('div', { class: 'task-row' },
      h('input', {
        type: 'checkbox',
        'aria-label': `Mark done: ${task.title}`,
        onchange: () => patchTask(task, { done: true }),
      }),
      h('div', { class: 'task-body' }, h('div', { class: 'task-title' }, task.title), taskMeta(task)),
      h('div', { class: 'task-actions' },
        task.quadrant === INBOX.id ? sortMenu(task) : null,
        focusButton(task),
        h('button', {
          type: 'button',
          class: 'btn btn-quiet',
          'aria-expanded': String(editing),
          'aria-label': `Edit ${task.title}`,
          onclick: () => { openTaskId = editing ? null : task.id; render(); },
        }, 'Edit'))),
    editing ? taskEditor(task) : null);
    return card;
  }

  function quadrantBox(box) {
    const tasks = ctx.tasks.filter((task) => task.quadrant === box.id && !task.done);
    const isInbox = box === INBOX;
    const input = h('input', {
      type: 'text',
      maxLength: 200,
      required: true,
      placeholder: 'Add a task',
      'aria-label': isInbox ? 'Add a task to the inbox' : `Add a task to ${box.title}`,
      'data-add': box.id,
    });
    const section = h('section', {
      class: isInbox ? 'card matrix-box matrix-inbox' : 'card matrix-box',
      style: `--q:var(--q${box.id})`,
      ondragover: (event) => {
        if (!draggedTaskId) return;
        event.preventDefault();
        clearDropMarks();
        section.classList.add('drop-into');
      },
      ondrop: (event) => {
        if (!draggedTaskId) return;
        event.preventDefault();
        moveTask(draggedTaskId, box.id, null);
        draggedTaskId = null;
      },
    },
    h('h2', null, box.title, isInbox && tasks.length ? h('span', { class: 'inbox-count' }, tasks.length) : null),
    h('p', { class: 'matrix-sub' }, isInbox && !tasks.length ? 'Empty. New tasks wait here until you sort them.' : box.sub),
    isInbox && !tasks.length ? null : h('ul', { class: 'matrix-list' }, tasks.map(taskCard)),
    h('form', {
      class: 'add-row',
      onsubmit: (event) => {
        event.preventDefault();
        mutate(
          () => api.post('/api/tasks', { title: input.value, quadrant: box.id }),
          () => container.querySelector(`[data-add="${box.id}"]`)?.focus(),
        );
      },
    }, input, h('button', { type: 'submit', class: 'btn btn-quiet' }, 'Add')));
    return section;
  }

  function completedSection() {
    const done = ctx.tasks.filter((task) => task.done).sort((a, b) => (b.done_at ?? 0) - (a.done_at ?? 0));
    if (!done.length) return null;
    const details = h('details', { class: 'card', open: completedOpen, ontoggle: () => { completedOpen = details.open; } },
      h('summary', null, `Completed (${done.length})`),
      h('ul', { class: 'matrix-list completed-list' }, done.map((task) => h('li', { class: 'task', style: `--q:var(--q${task.quadrant})` },
        h('div', { class: 'task-row' },
          h('input', {
            type: 'checkbox',
            checked: true,
            'aria-label': `Mark not done: ${task.title}`,
            onchange: () => patchTask(task, { done: false }),
          }),
          h('div', { class: 'task-body' }, h('div', { class: 'task-title' }, task.title), taskMeta(task)),
          h('div', { class: 'task-actions' },
            confirmButton('Delete', () => mutate(() => api.del(`/api/tasks/${task.id}`)))))))));
    return details;
  }

  function render() {
    container.replaceChildren(
      h('h1', null, 'Tasks'),
      quadrantBox(INBOX),
      h('div', { class: 'matrix' }, QUADRANTS.map(quadrantBox)),
      completedSection() ?? '',
    );
  }

  // A click anywhere else closes an open Focus menu, as does Escape.
  const closeMenu = (event) => {
    if (menuTaskId == null) return;
    if (event.type === 'keydown' ? event.key !== 'Escape' : event.target.closest('.split')) return;
    menuTaskId = null;
    render();
  };
  document.addEventListener('click', closeMenu);
  document.addEventListener('keydown', closeMenu);

  await reload();
  render();
  return () => {
    document.removeEventListener('click', closeMenu);
    document.removeEventListener('keydown', closeMenu);
  };
}
