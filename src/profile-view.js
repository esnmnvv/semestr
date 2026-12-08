import { errorSlot, escape, field, icon, initials, shell, timezoneLabel } from './views.js';

export function profileView(user) {
  const common = [
    'Asia/Bishkek',
    'Asia/Almaty',
    'Asia/Tashkent',
    'Europe/Moscow',
    'Europe/Kaliningrad',
    'Asia/Yekaterinburg',
    'Asia/Novosibirsk',
    'Asia/Vladivostok',
    'Europe/Berlin',
    'Europe/London',
    'America/New_York',
    'UTC',
  ];
  const timezones = [...new Set([...common, user.timezone, ...Intl.supportedValuesOf('timeZone')])];
  const joined = new Intl.DateTimeFormat('ru', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: user.timezone,
  }).format(new Date(user.created_at));
  return shell(
    user,
    'profile',
    `<div class="page-heading"><div><h1>Мой профиль</h1><p>Немного о тебе. Чтобы Семестр работал в твоём ритме.</p></div></div><div class="profile-columns"><section class="profile-panel"><div class="profile-identity"><span class="avatar avatar-large">${escape(initials(user.name))}</span><div><h2 data-user-name>${escape(user.name)}</h2><p>${escape(user.email)}</p></div><span class="account-label">Личный аккаунт</span></div><form id="profile-form" novalidate><div class="section-intro"><h2>Личные данные</h2><p>Так ты будешь отображаться в планировщике.</p></div><div class="form-alert" role="alert" hidden></div>${field('name', 'Имя', 'text', 'Как тебя зовут', `value="${escape(user.name)}" autocomplete="given-name" maxlength="100" required`)}<div class="field"><label for="profile-email">Электронная почта</label><div class="input-wrap">${icon('mail', 'input-prefix')}<input class="form-control with-prefix" id="profile-email" type="email" value="${escape(user.email)}" readonly aria-describedby="email-note">${icon('lock-keyhole', 'input-suffix')}</div><span class="field-help" id="email-note">Почта используется для входа в аккаунт.</span></div><div class="section-intro timezone-intro"><h2>Время и планирование</h2><p>Ориентируемся на твой часовой пояс.</p></div><div class="field"><label for="timezone">Часовой пояс</label><div class="input-wrap">${icon('globe-2', 'input-prefix')}<select class="form-select with-prefix" id="timezone" name="timezone" aria-describedby="timezone-error timezone-note">${timezones.map((zone) => `<option value="${escape(zone)}" ${zone === user.timezone ? 'selected' : ''}>${escape(timezoneLabel(zone))}</option>`).join('')}</select></div>${errorSlot('timezone')}<span class="field-help" id="timezone-note">Даты и время будут отображаться в выбранном часовом поясе.</span></div><div class="profile-form-footer"><span id="save-hint">Все изменения сохранены</span><div><button class="btn btn-text" type="button" data-action="reset-profile" disabled>Отменить</button><button class="btn btn-primary" type="submit" disabled>${icon('check')} Сохранить изменения</button></div></div></form></section><aside class="profile-aside"><section class="timezone-card"><span class="icon-tile">${icon('clock-3')}</span><h2>Твоё местное время</h2><div class="local-clock" id="local-clock"></div><p id="local-date"></p><div class="timezone-card-bottom">${icon('map-pin')}<span id="clock-timezone">${escape(timezoneLabel(user.timezone))}</span></div></section><section class="profile-tip">${icon('shield-check')}<h2>Только твоё</h2><p>Твой профиль видишь только ты. Пароль хранится в защищённом виде, а выход завершает текущую сессию.</p></section><div class="joined-note">В Семестре с ${joined}</div></aside></div>`,
  );
}
