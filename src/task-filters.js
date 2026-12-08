import { escape } from './views.js';
import { TASK_PRIORITIES, TASK_STATUSES } from './validation.js';

export const options = (items, selected) =>
  items
    .map(
      (item) =>
        `<option value="${item.value}" ${item.value === selected ? 'selected' : ''}>${escape(item.label)}</option>`,
    )
    .join('');
export function taskFilters(subjects, filters) {
  const select = (name, label, items) =>
    `<div class="filter-field"><label for="filter-${name}">${label}</label><select class="form-select" id="filter-${name}" name="${name}">${options(items, filters[name] || '')}</select></div>`;
  return `<form id="task-filters" class="task-filters" role="search" aria-label="Поиск и фильтры заданий">
    <div class="filter-field filter-search"><label for="filter-q">Поиск по названию</label><input type="search" class="form-control" id="filter-q" name="q" maxlength="150" value="${escape(filters.q || '')}" placeholder="Найти задание…"></div>
    ${select('subject', 'По предмету', [{ value: '', label: 'Все предметы' }, ...subjects.map((s) => ({ value: s.id, label: s.name }))])}
    ${select('status', 'По статусу', [{ value: '', label: 'Все статусы' }, ...TASK_STATUSES])}
    ${select('priority', 'По приоритету', [{ value: '', label: 'Все приоритеты' }, ...TASK_PRIORITIES])}
    ${select('deadline', 'По сроку', [
      { value: '', label: 'Все сроки' },
      { value: 'today', label: 'Сегодня' },
      { value: 'week', label: 'Ближайшие 7 дней' },
      { value: 'overdue', label: 'Просроченные' },
    ])}
    ${select('sort', 'Сортировка', [
      { value: 'due', label: 'По сроку сдачи' },
      { value: 'priority', label: 'По приоритету' },
      { value: 'created', label: 'Сначала новые' },
    ])}
    <div class="filter-actions"><button class="btn btn-primary" type="submit">Найти</button><button class="btn btn-text" type="button" data-planner-action="reset-filters">Сбросить фильтры</button></div>
  </form>`;
}
