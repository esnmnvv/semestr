import { escape, icon } from './views.js';
import { pagination } from './planner-views.js';
import { emptySchedule, newTaskButton, scheduleTasks, subjectAction } from './schedule-views.js';

// ФР 06 — главная страница: процент выполнения, ближайшие пять заданий,
// отдельный список просроченных и подсказки в пустых разделах.
export function dashboardView(user, data, subjectCount) {
  const first = escape(user.name.trim().split(/\s+/)[0]);
  const emptyAction = subjectCount ? newTaskButton(subjectCount) : subjectAction;
  return `<div class="page-heading schedule-heading planner-heading">
    <h1>Привет, ${first}!</h1>${newTaskButton(subjectCount)}
  </div>
  <section class="dashboard-progress" aria-labelledby="progress-title">
    <div class="dashboard-progress-summary"><h2 id="progress-title">Выполнение заданий</h2><strong class="dashboard-percent">${data.percent}%</strong><progress value="${data.percent}" max="100" aria-labelledby="progress-title"></progress></div>
    <dl class="dashboard-totals"><div><dt>Всего заданий</dt><dd>${data.total}</dd></div><div><dt>Выполнено</dt><dd>${data.completed}</dd></div></dl>
  </section>
  <div class="dashboard-lists">
    <section class="schedule-panel" aria-labelledby="upcoming-title">
      <header class="schedule-panel-heading"><h2 id="upcoming-title">Ближайшие задания</h2><a href="#/calendar">Открыть календарь ${icon('chevron-right')}</a></header>
      ${
        data.upcoming.length
          ? scheduleTasks(data.upcoming)
          : emptySchedule(
              subjectCount
                ? 'Предстоящих дедлайнов нет.'
                : 'Добавь предмет, чтобы запланировать первое задание.',
              emptyAction,
            )
      }
    </section>
    <section class="schedule-panel" aria-labelledby="overdue-title">
      <header class="schedule-panel-heading"><h2 id="overdue-title" tabindex="-1">Просроченные</h2><span>${data.overdue_total}</span></header>
      ${
        data.overdue.length
          ? scheduleTasks(data.overdue) +
            pagination(
              data.overdue_total,
              data.page,
              data.page_size,
              'Страницы просроченных заданий',
            )
          : emptySchedule(
              'Просроченных заданий нет.',
              data.total
                ? '<a class="btn btn-outline" href="#/tasks">Все задания</a>'
                : emptyAction,
            )
      }
    </section>
  </div>`;
}
