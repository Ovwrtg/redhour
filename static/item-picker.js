// "What does this count under?": choosing the item that a task's Pomodoros and
// stopwatch runs belong to, with a way to create a new item on the spot.
//
// Recorded work always belongs to an item (that's what stats and goals add up), so
// a to-do needs one only when you actually do timed work on it. See DESIGN.md.

import { api, h, showToast } from './common.js';

const NEW = 'new';

// A picker of items by group, plus "New item…", which opens a name field and a group
// choice. Call choose() when submitting: it creates the new item if needed and
// returns the chosen item's id, or null if something is missing.
export function itemChooser(ctx, selectedId = null) {
  const select = h('select', { 'aria-label': 'Item', required: true },
    h('option', { value: '', disabled: true }, 'Choose an item…'),
    ctx.groups.filter((group) => !group.archived).map((group) => {
      const items = ctx.items.filter((item) => item.group_id === group.id && !item.archived);
      return items.length ? h('optgroup', { label: group.name }, items.map((item) => h('option', { value: item.id }, item.name))) : null;
    }),
    h('option', { value: NEW }, 'New item…'));
  select.value = selectedId ? String(selectedId) : '';

  const name = h('input', { type: 'text', maxLength: 80, placeholder: 'Name, e.g. Admin & paperwork', 'aria-label': 'New item name' });
  const group = h('select', { 'aria-label': 'Group for the new item' },
    ctx.groups.filter((g) => !g.archived).map((g) => h('option', { value: g.id }, g.name)));
  const fresh = h('div', { class: 'item-new', hidden: true }, name, h('span', null, 'in'), group);
  select.addEventListener('change', () => {
    fresh.hidden = select.value !== NEW;
    name.required = select.value === NEW;
    if (select.value === NEW) name.focus();
  });

  async function choose() {
    if (select.value !== NEW) return select.value ? Number(select.value) : null;
    if (!name.value.trim()) {
      name.reportValidity();
      return null;
    }
    try {
      const { id } = await api.post('/api/items', { name: name.value.trim(), group_id: Number(group.value) });
      await ctx.refresh();
      return id;
    } catch (error) {
      showToast(error.message);
      return null;
    }
  }

  return { node: h('div', { class: 'item-chooser' }, select, fresh), select, choose };
}

// Asks once which item a task counts under, saves the answer on the task, and
// returns the item id (or null if cancelled).
export function askTaskItem(ctx, task) {
  return new Promise((resolve) => {
    const chooser = itemChooser(ctx);
    const dialog = h('dialog', { class: 'plan-dialog' });
    let answer = null;
    const form = h('form', {
      onsubmit: async (event) => {
        event.preventDefault();
        const itemId = await chooser.choose();
        if (!itemId) return;
        try {
          await api.patch(`/api/tasks/${task.id}`, { item_id: itemId });
        } catch (error) {
          showToast(error.message);
          return;
        }
        task.item_id = itemId;
        answer = itemId;
        dialog.close();
      },
    },
    h('h2', null, 'What does this count under?'),
    h('p', { class: 'dialog-text' },
      `Pomodoros and stopwatch runs on “${task.title}” will count under this item. You only choose once.`),
    chooser.node,
    h('div', { class: 'plan-dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => dialog.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Continue')));
    dialog.append(form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    document.body.append(dialog);
    dialog.showModal();
    chooser.select.focus();
  });
}
