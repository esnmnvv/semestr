import 'bootstrap/dist/css/bootstrap.min.css';
import '@fontsource/golos-text/cyrillic-400.css';
import '@fontsource/golos-text/cyrillic-500.css';
import '@fontsource/golos-text/cyrillic-600.css';
import '@fontsource/golos-text/latin-400.css';
import '@fontsource/golos-text/latin-500.css';
import '@fontsource/golos-text/latin-600.css';
import './style.css';
import './planner.css';
import './schedule.css';
import './notifications.css';
import { createPlanner } from './planner.js';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Info,
  LibraryBig,
  NotebookPen,
  TriangleAlert,
  CloudOff,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowDownWideNarrow,
  createIcons,
  CalendarDays,
  MoreHorizontal,
  BookOpen,
  Check,
  Sparkle,
  CircleCheck,
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRoundPlus,
  Hand,
  LayoutDashboard,
  UserRound,
  ListChecks,
  Bell,
  Sprout,
  LogOut,
  Circle,
  Mail,
  Globe2,
  Clock3,
  MapPin,
  ShieldCheck,
} from 'lucide';
import { request } from './api.js';
import { setFormErrors, showToast } from './feedback.js';
import { profileView } from './profile-view.js';
import { registerText } from './register-view.js';
import { unreadBadge } from './notifications-view.js';
import { createReminders } from './reminders.js';
import { validateAuth, validateProfile } from './validation.js';
import { authView, icon, timezoneLabel, shell } from './views.js';

const icons = {
  Plus,
  Pencil,
  Trash2,
  X,
  Info,
  LibraryBig,
  NotebookPen,
  TriangleAlert,
  CloudOff,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowDownWideNarrow,
  CalendarDays,
  MoreHorizontal,
  BookOpen,
  Check,
  Sparkle,
  CircleCheck,
  ArrowRight,
  ArrowUpRight,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRoundPlus,
  Hand,
  LayoutDashboard,
  UserRound,
  ListChecks,
  Bell,
  Sprout,
  LogOut,
  Circle,
  Mail,
  Globe2,
  Clock3,
  MapPin,
  ShieldCheck,
};
const root = document.querySelector('#app');
let user = null;
let route = '';
let clock;
let busy = false;
let unread = 0;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('semester-auth') : null;
const drawIcons = () =>
  createIcons({ icons, attrs: { 'stroke-width': 1.7, 'aria-hidden': 'true' } });
const formData = (form) => Object.fromEntries(new FormData(form));
const dirty = () => {
  const form = document.querySelector('#profile-form');
  return (
    planner.isDirty() ||
    !!(
      form &&
      user &&
      (form.elements.name.value.trim() !== user.name ||
        form.elements.timezone.value !== user.timezone)
    )
  );
};
function setUnread(count) {
  unread = count;
  document.querySelectorAll('[data-unread-count]').forEach((badge) => {
    badge.innerHTML = unreadBadge(count);
    badge.hidden = !count;
  });
  const summary = document.querySelector('#unread-summary');
  if (summary) summary.lastChild.textContent = ` Непрочитанных: ${count}`;
}
const reminders = createReminders({ onUnread: setUnread, onExpired: () => refreshSession() });
function setBusy(form, value) {
  busy = value;
  form.setAttribute('aria-busy', String(value));
  const submit = form.querySelector('[type=submit]');
  submit.disabled = value;
  if (value) {
    submit.dataset.content = submit.innerHTML;
    submit.textContent = 'Сохраняем…';
  } else if (submit.dataset.content) {
    submit.innerHTML = submit.dataset.content;
    drawIcons();
  }
}
function updateClock() {
  const output = document.querySelector('#local-clock');
  if (!output) return;
  const timezone = document.querySelector('#timezone').value;
  output.textContent = new Intl.DateTimeFormat('ru', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
  document.querySelector('#local-date').textContent = new Intl.DateTimeFormat('ru', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  document.querySelector('#clock-timezone').textContent = timezoneLabel(timezone);
}
function updateDirtyState() {
  const form = document.querySelector('#profile-form');
  if (!form) return;
  const changed = dirty();
  form.querySelector('[type=submit]').disabled = busy || !changed;
  form.querySelector('[data-action=reset-profile]').disabled = busy || !changed;
  document.querySelector('#save-hint').textContent = changed
    ? 'Есть несохранённые изменения'
    : 'Все изменения сохранены';
  updateClock();
}
function render() {
  clearInterval(clock);
  planner.leave();
  root.innerHTML = user
    ? route === 'profile'
      ? profileView(user)
      : shell(user, route.split('/')[0], '<div id="planner-content"></div>')
    : authView(route === 'register' ? 'register' : 'login');
  document.title = `${user ? (route.startsWith('calendar') ? 'Календарь' : route.startsWith('notifications') ? 'Уведомления' : route.startsWith('tasks') ? 'Мои задания' : route === 'subjects' ? 'Мои предметы' : route === 'profile' ? 'Мой профиль' : 'Обзор') : route === 'register' ? 'Регистрация' : 'Вход'} — Семестр`;
  drawIcons();
  setUnread(unread);
  if (user && planner.isRoute(route)) planner.load(route);
  if (route === 'profile' && user) {
    updateClock();
    clock = setInterval(updateClock, 10000);
  }
}
function navigate() {
  const requested = location.hash.replace('#/', '') || (user ? 'home' : 'login');
  route = user
    ? requested === 'profile' || planner.isRoute(requested)
      ? requested
      : 'home'
    : requested === 'register'
      ? 'register'
      : 'login';
  if (location.hash !== `#/${route}`) history.replaceState(null, '', `#/${route}`);
  render();
  window.scrollTo(0, 0);
}
function go(page) {
  history.pushState(null, '', `#/${page}`);
  navigate();
}

const planner = createPlanner({
  root,
  getUser: () => user,
  drawIcons,
  showToast,
  go,
  onUnread: setUnread,
  checkReminders: () => reminders.check(),
  expireSession: () => {
    reminders.stop();
    user = null;
    busy = false;
    go('login');
    setFormErrors(document.querySelector('form'), {}, 'Сессия завершена. Войдите ещё раз.');
  },
});

root.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  const form = event.target;
  if (!['auth-form', 'profile-form'].includes(form.id)) return;
  const values = formData(form);
  const auth = form.id === 'auth-form';
  const errors = auth ? validateAuth(values, form.dataset.mode) : validateProfile(values);
  setFormErrors(form, errors);
  if (Object.keys(errors).length) return;
  setBusy(form, true);
  try {
    const data = await request(auth ? `/auth/${form.dataset.mode}` : '/profile', {
      method: auth ? 'POST' : 'PATCH',
      body: values,
    });
    user = data.user;
    busy = false;
    if (auth) {
      planner.reset();
      reminders.start();
      channel?.postMessage('signed-in');
      go('home');
      showToast(form.dataset.mode === 'register' ? registerText.success : 'С возвращением!');
    } else {
      render();
      showToast('Изменения профиля сохранены.');
    }
  } catch (error) {
    if (!auth && error.status === 401) {
      user = null;
      busy = false;
      go('login');
      setFormErrors(
        document.querySelector('form'),
        {},
        'Сессия завершена. Войдите в аккаунт ещё раз.',
      );
      return;
    }
    setFormErrors(form, error.errors, error.message);
    setBusy(form, false);
    if (!auth) updateDirtyState();
  }
});

root.addEventListener('input', (event) => {
  const field = event.target;
  if (field.name && field.form) {
    field.removeAttribute('aria-invalid');
    const message = field.form.querySelector(`#${field.name}-error`);
    if (message) message.textContent = '';
  }
  updateDirtyState();
});
root.addEventListener('change', updateDirtyState);
root.addEventListener('click', async (event) => {
  const toggle = event.target.closest('[data-toggle-password]');
  if (toggle) {
    const field = document.getElementById(toggle.dataset.togglePassword);
    const visible = field.type === 'password';
    field.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.setAttribute(
      'aria-label',
      `${visible ? 'Скрыть' : 'Показать'} ${field.name === 'confirmPassword' ? 'повтор пароля' : 'пароль'}`,
    );
    toggle.innerHTML = icon(visible ? 'eye-off' : 'eye');
    drawIcons();
  }
  const reset = event.target.closest('[data-action=reset-profile]');
  if (reset && !busy) {
    render();
    document.querySelector('#name').focus();
  }
  const logout = event.target.closest('[data-action=logout]');
  if (logout && !busy && !planner.isBusy()) {
    if (dirty() && !window.confirm('Изменения не сохранены. Выйти без сохранения?')) return;
    busy = true;
    logout.disabled = true;
    try {
      await request('/auth/logout', { method: 'POST', body: {} });
      reminders.stop();
      unread = 0;
      user = null;
      channel?.postMessage('signed-out');
      go('login');
    } catch (error) {
      showToast(error.message);
      logout.disabled = false;
    } finally {
      busy = false;
    }
  }
  const link = event.target.closest('a[href^="#/"]');
  if (link) {
    event.preventDefault();
    if (busy || planner.isBusy()) return;
    if (dirty() && !window.confirm('Изменения не сохранены. Перейти без сохранения?')) return;
    go(link.getAttribute('href').slice(2));
  }
});
window.addEventListener('hashchange', () => {
  if (planner.isBusy()) {
    history.replaceState(null, '', `#/${route}`);
    return;
  }
  if (dirty() && !window.confirm('Перейти без сохранения изменений?')) {
    history.replaceState(null, '', `#/${route}`);
    return;
  }
  navigate();
});
window.addEventListener('beforeunload', (event) => {
  if (dirty()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
async function refreshSession() {
  if (busy) return;
  try {
    const data = await request('/auth/session');
    if (user && (!data.user || user.id !== data.user.id)) {
      reminders.stop();
      unread = 0;
      user = null;
      go('login');
    }
  } catch {
    /* Keep the current form intact during a temporary network failure. */
  }
}
channel?.addEventListener('message', refreshSession);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  refreshSession();
  if (user) reminders.check();
});
window.addEventListener('online', () => {
  if (user) reminders.check();
});
try {
  user = (await request('/auth/session')).user;
  if (user) reminders.start();
  navigate();
} catch (error) {
  navigate();
  setFormErrors(document.querySelector('form'), {}, error.message);
}
