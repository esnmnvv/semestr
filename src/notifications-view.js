import { escape, icon } from './views.js';
import { colorMark, dateText, pagination, plural } from './planner-views.js';

export const NOTIFICATION_TYPES = {
  due_soon: { label: 'До сдачи не больше суток', glyph: 'clock-3' },
  overdue: { label: 'Срок прошёл', glyph: 'triangle-alert' },
};

export const unreadBadge = (count) =>
  `${count > 99 ? '99+' : count}<span class="visually-hidden"> непрочитанных</span>`;

// ФР 08 — раздел «Уведомления»: непрочитанные отмечены точкой, их число показано вверху.
export function notificationsView(data) {
  const items = data.notifications
    .map((item) => {
      const type = NOTIFICATION_TYPES[item.type];
      return `<li><a class="notification-item ${item.is_read ? '' : 'is-unread'}" href="#/notifications/tasks/${item.task_id}" data-notification="${item.id}" data-task="${item.task_id}">
        <span class="notification-icon notification-${item.type}">${icon(type.glyph)}</span>
        <div class="notification-main"><strong>${type.label}</strong><span class="notification-task">${escape(item.title)}</span><span class="schedule-subject">${colorMark(item.subject_color)} ${escape(item.subject_name)}</span></div>
        <div class="notification-due"><span>Срок сдачи</span><time datetime="${escape(item.due_at)}">${dateText(item.due_at, item.timezone, { month: 'short' })}, ${escape(item.due_time)}</time></div>
        ${item.is_read ? '<span class="notification-read">Прочитано</span>' : '<span class="unread-dot" title="Не прочитано"><span class="visually-hidden">Не прочитано</span></span>'}
      </a></li>`;
    })
    .join('');
  return `<div class="page-heading planner-heading"><div><h1>Уведомления</h1><p>Напоминания за сутки до срока и сообщения о просрочке.</p></div><span class="small-pill neutral" id="unread-summary">${icon('bell')} Непрочитанных: ${data.unread}</span></div>
    ${
      data.total
        ? `<div class="collection-meta"><span>${plural(data.total, ['уведомление', 'уведомления', 'уведомлений'])}</span><span>Сначала непрочитанные</span></div><ul class="notification-list">${items}</ul>${pagination(data.total, data.page, data.page_size, 'Страницы уведомлений')}`
        : `<div class="planner-empty"><span class="empty-symbol">${icon('bell')}</span><h2>Уведомлений пока нет</h2><p>Напоминание появится за сутки до срока сдачи,<br>а сообщение о просрочке — когда срок пройдёт.</p><a class="btn btn-outline" href="#/tasks">К заданиям</a></div>`
    }
    <div class="collection-footnote">${icon('info')} Нажми на уведомление, чтобы открыть задание. Готовые задания уведомлений не получают.</div>`;
}
