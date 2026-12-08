import { escape, icon, timezoneLabel } from './views.js';
import { SUBJECT_COLORS, TASK_STATUSES, TASK_PRIORITIES } from './validation.js';

export const colorMark = (color, className = 'color-dot') =>
  `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="6" fill="${/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#4263EB'}"/></svg>`;
export const plural = (number, forms = ['задание', 'задания', 'заданий']) => {
  const value = Math.abs(number) % 100;
  return `${number} ${forms[value > 10 && value < 20 ? 2 : value % 10 === 1 ? 0 : value % 10 >= 2 && value % 10 <= 4 ? 1 : 2]}`;
};
export const dateText = (date, timezone, options = {}) =>
  new Intl.DateTimeFormat('ru', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: timezone,
    ...options,
  }).format(new Date(date));
const fieldError = (name) =>
  `<span id="${name}-error" class="field-error" aria-live="polite"></span>`;
const input = (name, label, value, extra = '') =>
  `<div class="field"><label for="${name}">${label}</label><input class="form-control" id="${name}" name="${name}" value="${escape(value)}" aria-describedby="${name}-error" ${extra}>${fieldError(name)}</div>`;
const alertBox = '<div class="form-alert" role="alert" hidden></div>';
const saveFooter = (label) =>
  `<div class="dialog-footer"><button type="button" class="btn btn-text" data-planner-action="close-dialog">Отменить</button><button type="submit" class="btn btn-primary">${label}</button></div>`;
export const loadingView = () =>
  `<div class="planner-loading" role="status">Загружаем твой план…</div>`;
export const errorView = (message) =>
  `<div class="planner-empty"><span class="empty-symbol">${icon('cloud-off')}</span><h1>Не удалось загрузить данные</h1><p>${escape(message)}</p><button class="btn btn-primary" data-planner-action="retry">Попробовать ещё раз</button></div>`;

export function pagination(total, page, size, label) {
  const lastPage = Math.ceil(total / size);
  if (lastPage <= 1) return '';
  return `<nav class="planner-pagination" aria-label="${label}"><button class="btn btn-outline" data-planner-action="previous-page" ${page <= 1 ? 'disabled' : ''}>${icon('chevron-left')} Назад</button><span>${page} из ${lastPage}</span><button class="btn btn-outline" data-planner-action="next-page" ${page >= lastPage ? 'disabled' : ''}>Далее ${icon('chevron-right')}</button></nav>`;
}

export function subjectsView(subjects) {
  return `<div class="page-heading planner-heading"><div><h1>Мои предметы</h1><p>Всё, что изучаешь в этом семестре.</p></div><button class="btn btn-primary" data-planner-action="new-subject">${icon('plus')} Добавить предмет</button></div>
    ${
      subjects.length
        ? `<div class="collection-meta"><span>${plural(subjects.length, ['предмет', 'предмета', 'предметов'])}</span><span>Твой учебный набор</span></div><div class="subject-grid">${subjects
            .map(
              (subject) => `<article class="subject-card">
      <div class="subject-card-top"><span class="subject-book">${colorMark(subject.color, 'subject-color-block')}${icon('book-open')}</span><div class="card-actions"><button class="icon-button" data-planner-action="edit-subject" data-id="${subject.id}" aria-label="Изменить предмет ${escape(subject.name)}">${icon('pencil')}</button><button class="icon-button" data-planner-action="delete-subject" data-id="${subject.id}" aria-label="Удалить предмет ${escape(subject.name)}">${icon('trash-2')}</button></div></div>
      <h2>${escape(subject.name)}</h2><p class="subject-teacher">${icon('user-round')}<span>${escape(subject.teacher)}</span></p><div class="subject-card-footer"><span>${plural(subject.task_count)}</span><button type="button" data-planner-action="new-task" data-subject="${subject.id}" class="subject-task-button" aria-label="Добавить задание по предмету ${escape(subject.name)}">${icon('plus')} Задание</button></div></article>`,
            )
            .join('')}</div>`
        : `<div class="planner-empty"><span class="empty-symbol">${icon('library-big')}</span><h2>Сначала — твои предметы</h2><p>Добавь название и преподавателя.<br>Потом к предмету можно будет прикреплять задания.</p><button class="btn btn-primary" data-planner-action="new-subject">${icon('plus')} Добавить первый предмет</button></div>`
    }
    <div class="collection-footnote">${icon('info')} Цвет помогает узнавать предметы в списке заданий.</div>`;
}

const options = (items, selected) =>
  items
    .map(
      (item) =>
        `<option value="${item.value}" ${item.value === selected ? 'selected' : ''}>${escape(item.label)}</option>`,
    )
    .join('');
function taskStateControls(task) {
  return `<div class="task-state-controls">
    <select class="state-select status-${task.status}" aria-label="Статус задания ${escape(task.title)}" data-task-state="status" data-id="${task.id}">${options(TASK_STATUSES, task.status)}</select>
    <select class="state-select priority-${task.priority}" aria-label="Приоритет задания ${escape(task.title)}" data-task-state="priority" data-id="${task.id}">${options(TASK_PRIORITIES, task.priority)}</select>
  </div>`;
}
function taskFilters(subjects, filters) {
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
export function tasksView(data, subjects, timezone, filters = {}) {
  const filtered = ['q', 'subject', 'status', 'priority', 'deadline'].some((key) => filters[key]);
  const orderLabel = { due: 'По сроку сдачи', priority: 'По приоритету', created: 'Сначала новые' }[
    filters.sort || 'due'
  ];
  return `<div class="page-heading planner-heading"><div><h1>Мои задания</h1><p>Учебные дела и сроки — на своих местах.</p></div><button class="btn btn-primary" data-planner-action="new-task">${icon('plus')} Добавить задание</button></div>
    ${taskFilters(subjects, filters)}
    ${
      data.total
        ? `<div class="collection-meta" aria-live="polite"><span>${filtered ? 'Найдено: ' : ''}${plural(data.total)}</span><span>${icon('arrow-down-wide-narrow')} ${orderLabel}</span></div><div class="task-list"><div class="task-list-labels"><span>Задание, статус и приоритет</span><span>Сдать до</span><span></span></div>${data.tasks.map((task) => `<article class="task-row ${task.is_overdue ? 'task-overdue' : ''}"><span class="task-color">${colorMark(task.subject_color)}</span><div class="task-row-main"><a href="#/tasks/${task.id}" class="task-title">${escape(task.title)}</a><p>${escape(task.subject_name)}</p>${taskStateControls(task)}</div><div class="task-due"><span>${dateText(task.due_at, timezone, { month: 'short' })}</span><small>${escape(task.due_time)}</small>${task.is_overdue ? '<strong class="overdue-label">Просрочено</strong>' : ''}</div><div class="card-actions"><button class="icon-button" data-planner-action="edit-task" data-id="${task.id}" aria-label="Изменить задание ${escape(task.title)}">${icon('pencil')}</button><button class="icon-button" data-planner-action="delete-task" data-id="${task.id}" aria-label="Удалить задание ${escape(task.title)}">${icon('trash-2')}</button></div></article>`).join('')}</div>
      ${pagination(data.total, data.page, data.page_size, 'Страницы заданий')}`
        : filtered
          ? `<div class="planner-empty"><span class="empty-symbol">${icon('notebook-pen')}</span><h2>Ничего не нашлось</h2><p>Попробуй другое название или убери часть фильтров.</p><button type="button" class="btn btn-primary" data-planner-action="reset-filters">Сбросить фильтры</button></div>`
          : `<div class="planner-empty"><span class="empty-symbol">${icon('notebook-pen')}</span><h2>${subjects.length ? 'Дадим планам конкретный срок' : 'Для заданий нужен предмет'}</h2><p>${subjects.length ? 'Лабораторная, домашняя работа или проект.<br>Добавь первое задание, чтобы не держать его в голове.' : 'Сначала добавь учебную дисциплину.<br>Так у каждого задания будет своё место.'}</p>${subjects.length ? `<button class="btn btn-primary" data-planner-action="new-task">${icon('plus')} Добавить первое задание</button>` : `<a class="btn btn-primary" href="#/subjects">${icon('book-open')} Перейти к предметам</a>`}</div>`
    }
    <div class="collection-footnote">${icon('globe-2')} Сроки и фильтры учитывают твой часовой пояс: ${escape(timezoneLabel(timezone))}.</div>`;
}

export function taskDetailView(task, fromCalendar) {
  return `<a class="back-link" href="#/${fromCalendar ? 'calendar' : 'tasks'}">${icon('arrow-left')} ${fromCalendar ? 'К календарю' : 'Все задания'}</a><div class="page-heading planner-heading task-detail-heading"><div><span class="subject-inline">${colorMark(task.subject_color)} ${escape(task.subject_name)}</span><h1>${escape(task.title)}</h1></div><div class="detail-actions"><button class="btn btn-outline" data-planner-action="edit-task" data-id="${task.id}">${icon('pencil')} Изменить</button><button class="icon-button danger-icon" data-planner-action="delete-task" data-id="${task.id}" aria-label="Удалить задание">${icon('trash-2')}</button></div></div>
    ${taskStateControls(task)}${task.is_overdue ? '<p class="detail-overdue overdue-label">Срок прошёл — задание ещё не завершено</p>' : ''}${task.completed_at ? `<p class="completed-note">Завершено ${dateText(task.completed_at, task.timezone, { hour: '2-digit', minute: '2-digit' })}</p>` : ''}
    <div class="task-detail-grid"><section class="description-panel"><h2>Что нужно сделать</h2>${task.description ? `<p class="task-description">${escape(task.description)}</p>` : `<div class="description-empty"><p>Описание пока не добавлено.</p><button class="btn btn-text" data-planner-action="edit-task" data-id="${task.id}">Добавить детали</button></div>`}</section><aside class="task-facts"><div class="deadline-block"><span>${icon('calendar-days')} Срок сдачи</span><strong>${dateText(task.due_at, task.timezone)}</strong><div>${escape(task.due_time)} <span>${escape(timezoneLabel(task.timezone))}</span></div></div><dl><dt>Предмет</dt><dd>${escape(task.subject_name)}</dd><dt>Преподаватель</dt><dd>${escape(task.teacher)}</dd><dt>Добавлено</dt><dd>${dateText(task.created_at, task.timezone)}</dd></dl></aside></div>`;
}

export function subjectForm(subject) {
  const colors = [...SUBJECT_COLORS];
  const color = subject?.color || colors[0].value;
  if (!colors.some((c) => c.value.toLowerCase() === color.toLowerCase()))
    colors.push({ value: color, label: 'Текущий цвет' });
  return `<form id="subject-form" novalidate>${alertBox}${input('name', 'Название предмета', subject?.name || '', 'placeholder="Например, Базы данных" required')}${input('teacher', 'Преподаватель', subject?.teacher || '', 'placeholder="Имя и фамилия преподавателя" required')}<fieldset class="color-field"><legend>Цвет предмета</legend><div class="color-choices">${colors.map((c) => `<label class="color-choice"><input type="radio" name="color" value="${c.value}" ${c.value.toLowerCase() === color.toLowerCase() ? 'checked' : ''}><span>${colorMark(c.value)}</span><span class="visually-hidden">${c.label}</span></label>`).join('')}</div>${fieldError('color')}<p class="field-help">Один цвет для предмета и всех его заданий.</p></fieldset>${saveFooter(subject ? 'Сохранить изменения' : 'Добавить предмет')}</form>`;
}
export function taskForm(task, subjects, timezone, { selectedSubject, dueDate } = {}) {
  return `<form id="task-form" novalidate>${alertBox}${input('title', 'Название задания', task?.title || '', 'placeholder="Например, Лабораторная № 2" required')}
    <div class="field"><label for="subject_id">Предмет</label><select class="form-select" id="subject_id" name="subject_id" required aria-describedby="subject_id-error"><option value="">Выбери предмет</option>${subjects.map((s) => `<option value="${s.id}" ${s.id === (task?.subject_id || selectedSubject || (subjects.length === 1 ? subjects[0].id : '')) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select>${fieldError('subject_id')}</div>
    <div class="task-option-fields"><div class="field"><label for="status">Статус</label><select class="form-select" name="status" id="status" aria-describedby="status-error">${options(TASK_STATUSES, task?.status || 'todo')}</select>${fieldError('status')}</div><div class="field"><label for="priority">Приоритет</label><select class="form-select" name="priority" id="priority" aria-describedby="priority-error">${options(TASK_PRIORITIES, task?.priority || 'normal')}</select>${fieldError('priority')}</div></div>
    <div class="deadline-fields">${input('due_date', 'Дата сдачи', task?.due_date || dueDate || '', 'type="date" min="0001-01-01" max="9999-12-31" required')}${input('due_time', 'Время', task?.due_time || '', 'type="time"')}</div>
    <p class="deadline-help">Без времени — 23:59. ${escape(timezoneLabel(timezone))}.</p><div id="deadline-warning" class="deadline-warning" role="status" hidden>${icon('triangle-alert')}<p>Этот срок уже прошёл. Можно изменить дату или сохранить задание с этим сроком.</p></div>
    <div class="field description-field"><label for="description">Описание <span>необязательно</span></label><textarea class="form-control" name="description" id="description" rows="4" placeholder="Условия работы, что подготовить, на что обратить внимание…" aria-describedby="description-error description-counter">${escape(task?.description || '')}</textarea>${fieldError('description')}<span id="description-counter" class="field-help description-counter">${[...(task?.description || '')].length} / 3000</span></div>
    <input type="hidden" name="timezone" value="${escape(timezone)}">${saveFooter(task ? 'Сохранить изменения' : 'Добавить задание')}</form>`;
}
export function deleteForm(kind, record) {
  const blocked = kind === 'subject' && record.task_count > 0;
  return `<form id="delete-form">${alertBox}<div class="delete-symbol">${icon(blocked ? 'lock-keyhole' : 'trash-2')}</div><p class="delete-description">${blocked ? `У предмета «${escape(record.name)}» есть ${plural(record.task_count)}. Сначала перенеси задания в другой свой предмет или удали их.` : `Удалить ${kind === 'task' ? 'задание' : 'предмет'} «${escape(record.title || record.name)}»? Восстановить его не получится.`}</p><div class="dialog-footer"><button type="button" class="btn btn-outline" data-planner-action="close-dialog">${blocked ? 'Понятно' : 'Отменить'}</button>${blocked ? '<a class="btn btn-primary" href="#/tasks">К заданиям</a>' : '<button type="submit" class="btn btn-danger">Удалить</button>'}</div></form>`;
}
