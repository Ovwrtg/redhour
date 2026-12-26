// Changing the item or note of a Pomodoro or stopwatch run from the Today panel.
// Its length is corrected in Stats' history, where there's room to see the details.

import { h, showToast } from './common.js';
import { itemChooser } from './item-picker.js';

// Opens the window. save({ item_id, note }) does the saving; if it fails, the window
// stays open so nothing typed is lost. Resolves to the saved changes, or null if cancelled.
export function editRecorded(ctx, { heading, when, itemId, note, save }) {
  return new Promise((resolve) => {
    const chooser = itemChooser(ctx, itemId);
    const current = ctx.items.find((item) => item.id === itemId);
    if (current?.archived) {
      // Not offered for new work, but it can stay on what was already recorded.
      chooser.select.prepend(h('option', { value: itemId }, current.name));
      chooser.select.value = String(itemId);
    }
    const noteInput = h('input', { type: 'text', maxLength: 500, value: note, placeholder: 'Optional', 'aria-label': 'Note' });
    const saveButton = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Save');
    const dialog = h('dialog', { class: 'plan-dialog', 'aria-label': heading });
    let answer = null;
    const form = h('form', {
      onsubmit: async (event) => {
        event.preventDefault();
        if (saveButton.disabled) return;
        saveButton.disabled = true;
        try {
          const chosen = await chooser.choose();
          if (!chosen) return;
          const changes = { item_id: chosen, note: noteInput.value.trim() };
          await save(changes);
          answer = changes;
          dialog.close();
        } catch (error) {
          showToast(error.message);
        } finally {
          saveButton.disabled = false;
        }
      },
    },
    h('h2', null, heading),
    h('p', { class: 'dialog-text' }, when),
    h('div', { class: 'plan-field' }, h('span', null, 'Item'), chooser.node),
    h('div', { class: 'plan-field' }, h('span', null, 'Note'), noteInput),
    h('div', { class: 'plan-dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => dialog.close() }, 'Cancel'),
      saveButton));
    dialog.append(form);
    // Clicking outside the window cancels, like Escape. The press has to start outside too,
    // so selecting text in the note and letting go past the edge doesn't close it.
    const isOutside = (event) => {
      const box = dialog.getBoundingClientRect();
      return event.target === dialog && (event.clientX < box.left || event.clientX > box.right
        || event.clientY < box.top || event.clientY > box.bottom);
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (event) => { pressedOutside = isOutside(event); });
    dialog.addEventListener('click', (event) => { if (pressedOutside && isOutside(event)) dialog.close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    document.body.append(dialog);
    dialog.showModal();
    chooser.select.focus();
  });
}
