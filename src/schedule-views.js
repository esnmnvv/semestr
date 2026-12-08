import { escape, icon, timezoneLabel } from './views.js';
import { colorMark, dateText, pagination, plural } from './planner-views.js';
import { TASK_PRIORITIES, TASK_STATUSES } from './validation.js';

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const isoDate = (date) => date.toISOString().slice(0, 10);
const civilDate = (date) => new Date(date + 'T00:00:00Z');
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const dayLabel = (day) => dateText(civilDate(day), 'UTC', { weekday: 'long', year: undefined });
export const subjectAction =
  '<button class="btn btn-outline" data-planner-action="new-subject">Добавить предмет</button>';
export const newTaskButton = (subjectCount) =>
  subjectCount
    ? `<button class="btn btn-primary" data-planner-action="new-task">${icon('plus')} Добавить задание</button>`
    : `<button class="btn btn-primary" data-planner-action="new-subject">${icon('plus')} Добавить предмет</button>`;

export function emptySchedule(message, action) {
  return `<div class="schedule-empty"><p>${message}</p>${action}</div>`;
}

export function scheduleTasks(tasks, { inCalendar = false } = {}) {
  return `<ul class="schedule-tasks">${tasks
    .map((task) => {
      const status = TASK_STATUSES.find(({ value }) => value === task.status);
      const priority = TASK_PRIORITIES.find(({ value }) => value === task.priority);
      const day = inCalendar
        ? ''
        : `<span>${dateText(task.due_at, task.timezone, { day: '2-digit', month: '2-digit' })}</span>`;
      return `<li><a class="schedule-task" href="#/${inCalendar ? 'calendar/' : ''}tasks/${task.id}">
      <div class="schedule-task-main"><strong>${escape(task.title)}</strong><span class="schedule-subject">${colorMark(task.subject_color)} ${escape(task.subject_name)}</span>
      ${inCalendar ? `<span class="schedule-task-tags"><span class="status-${status.value}">${status.label}</span><span class="priority-${priority.value}">${priority.label} приоритет</span></span>` : ''}
      </div><div class="schedule-task-due"><time datetime="${escape(task.due_at)}">${day}${escape(task.due_time)}</time>
      ${inCalendar && task.is_overdue ? '<strong class="overdue-label">Просрочено</strong>' : ''}
      </div>${icon('chevron-right')}
    </a></li>`;
    })
    .join('')}</ul>`;
}

export function moveMonth(month, step) {
  const date = civilDate(month + '-01');
  date.setUTCMonth(date.getUTCMonth() + step);
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return month;
  return isoDate(date).slice(0, 7);
}

function calendarGrid(data) {
  const first = civilDate(data.month + '-01');
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const offset = (first.getUTCDay() + 6) % 7;
  const summaries = new Map(data.days.map((item) => [item.date, item]));
  const cells = Array.from({ length: offset + last.getUTCDate() }, (_, index) => {
    if (index < offset) return '<div class="calendar-blank" aria-hidden="true"></div>';
    const day = index - offset + 1;
    const date = `${data.month}-${String(day).padStart(2, '0')}`;
    const summary = summaries.get(date);
    const count = summary?.total ?? 0;
    const selected = date === data.day;
    const current = date === data.today;
    return `<div class="calendar-cell ${selected ? 'calendar-cell-selected' : ''}">
      <button class="calendar-day" type="button" data-planner-action="calendar-day" data-date="${date}"
        aria-pressed="${selected}" ${current ? 'aria-current="date"' : ''} aria-label="${dayLabel(date)}, ${plural(count)}">
        <span class="calendar-day-number">${day}</span>${count ? `<span class="calendar-count" aria-hidden="true">${count}</span>` : ''}
      </button>
      ${
        count
          ? `<div class="calendar-previews">${summary.previews
              .map(
                ({ id, title }) =>
                  `<a href="#/calendar/tasks/${id}" title="${escape(title)}">${escape(title)}</a>`,
              )
              .join('')}
        ${count > summary.previews.length ? `<button type="button" data-planner-action="calendar-day" data-date="${date}" aria-label="Все задания на ${dayLabel(date)}">Ещё ${count - summary.previews.length}</button>` : ''}
      </div>`
          : ''
      }
    </div>`;
  });
  const blanks = (7 - (cells.length % 7)) % 7;
  return `<div class="calendar-grid">${weekdays.map((day) => `<span class="calendar-weekday">${day}</span>`).join('')}${cells.join('')}${'<div class="calendar-blank" aria-hidden="true"></div>'.repeat(blanks)}</div>`;
}

export function calendarView(data, subjectCount) {
  const month = dateText(civilDate(data.month + '-01'), 'UTC', { day: undefined });
  return `<div class="page-heading schedule-heading planner-heading"><div><h1>Календарь</h1><p>${escape(timezoneLabel(data.timezone))}</p></div></div>
  <section class="schedule-panel calendar-panel" aria-labelledby="calendar-month">
    <div class="calendar-toolbar">
      <h2 id="calendar-month" tabindex="-1">${capitalize(month)}</h2>
      <div class="calendar-controls">
        <button type="button" class="btn btn-outline calendar-arrow" data-planner-action="calendar-prev" aria-label="Предыдущий месяц" ${data.month === '0001-01' ? 'disabled' : ''}>${icon('chevron-left')}</button>
        <button type="button" class="btn btn-outline" data-planner-action="calendar-today">Сегодня</button>
        <button type="button" class="btn btn-outline calendar-arrow" data-planner-action="calendar-next" aria-label="Следующий месяц" ${data.month === '9999-12' ? 'disabled' : ''}>${icon('chevron-right')}</button>
      </div>
    </div>
    ${calendarGrid(data)}
  </section>
  <section class="schedule-panel calendar-agenda" aria-labelledby="calendar-day-title">
    <header class="schedule-panel-heading"><h2 id="calendar-day-title" tabindex="-1">${capitalize(dayLabel(data.day))}</h2>
      <span>${plural(data.total)}</span>
    </header>
    ${
      data.tasks.length
        ? scheduleTasks(data.tasks, { inCalendar: true })
        : emptySchedule(
            'На этот день заданий нет.',
            subjectCount ? newTaskButton(subjectCount) : subjectAction,
          )
    }
    ${pagination(data.total, data.page, data.page_size, 'Страницы заданий дня')}
  </section>`;
}
