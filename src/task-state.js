import { escape } from './views.js';
import { TASK_PRIORITIES, TASK_STATUSES } from './validation.js';
import { dateText } from './planner-views.js';
import { options } from './task-filters.js';

// ФР 04 — статусы и приоритеты. Цвет задаётся классами status-* и priority-*,
// а значение всегда остаётся текстом, поэтому понятно и без цвета.
export function taskStateControls(task) {
  return `<div class="task-state-controls">
    <select class="state-select status-${task.status}" aria-label="Статус задания ${escape(task.title)}" data-task-state="status" data-id="${task.id}">${options(TASK_STATUSES, task.status)}</select>
    <select class="state-select priority-${task.priority}" aria-label="Приоритет задания ${escape(task.title)}" data-task-state="priority" data-id="${task.id}">${options(TASK_PRIORITIES, task.priority)}</select>
  </div>`;
}

// Просрочено: срок прошёл, а статус не «Готово». Отдельного статуса нет.
export const overdueLabel = (task) =>
  task.is_overdue ? '<strong class="overdue-label">Просрочено</strong>' : '';

export function taskStateNotes(task) {
  const overdue = task.is_overdue
    ? '<p class="detail-overdue overdue-label">Срок прошёл — задание ещё не завершено</p>'
    : '';
  const completed = task.completed_at
    ? `<p class="completed-note">Завершено ${dateText(task.completed_at, task.timezone, { hour: '2-digit', minute: '2-digit' })}</p>`
    : '';
  return overdue + completed;
}

export const stateSavedMessage = (field) =>
  field === 'status' ? 'Статус сохранён.' : 'Приоритет сохранён.';
