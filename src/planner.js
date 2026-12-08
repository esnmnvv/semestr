import { request } from './api.js';
import { setFormErrors } from './feedback.js';
import { validateSubject, validateTask, validateDeadline } from './validation.js';
import { icon, escape } from './views.js';
import {
  tasksView,
  taskDetailView,
  taskForm,
  deleteForm,
  loadingView,
  errorView,
} from './planner-views.js';
import { calendarView, moveMonth } from './schedule-views.js';
import { dashboardView } from './dashboard-view.js';
import { subjectForm, subjectsView } from './subject-views.js';
import { stateSavedMessage } from './task-state.js';
import { notificationsView } from './notifications-view.js';

export function createPlanner({
  root,
  getUser,
  drawIcons,
  showToast,
  go,
  expireSession,
  onUnread = () => {},
  checkReminders = async () => {},
}) {
  let activeRoute = '',
    version = 0,
    warningVersion = 0,
    page = 1;
  let dashboardPage = 1;
  let notificationsPage = 1;
  let calendarQuery = { page: 1 };
  let calendarData;
  const defaultFilters = () => ({
    q: '',
    subject: '',
    status: '',
    priority: '',
    deadline: '',
    sort: 'due',
  });
  let filters = defaultFilters();
  const listQuery = () => new URLSearchParams({ ...filters, page: String(page) });
  let subjects = [],
    tasks = [],
    detail = null,
    dialog = null,
    record = null,
    kind = '',
    initial = '',
    lastFocus;
  let busy = false,
    warningTimer,
    warnedValue = '';
  const values = (form) => Object.fromEntries(new FormData(form));
  const taskRoute = /^(?:(calendar|notifications)\/)?tasks\/([0-9a-f-]+)$/i;
  const taskOrigin = (route) => taskRoute.exec(route)?.[1] || 'tasks';
  const isRoute = (value) =>
    ['home', 'calendar', 'subjects', 'tasks', 'notifications'].includes(value) ||
    taskRoute.test(value);
  const isDirty = () =>
    !!(
      dialog?.open &&
      ['subject-form', 'task-form'].includes(dialog.querySelector('form')?.id) &&
      JSON.stringify(values(dialog.querySelector('form'))) !== initial
    );
  function close(force = false) {
    if (
      !force &&
      (busy || (isDirty() && !window.confirm('Изменения не сохранены. Закрыть форму?')))
    )
      return false;
    clearTimeout(warningTimer);
    warningVersion++;
    dialog?.close();
    dialog?.remove();
    dialog = null;
    lastFocus?.isConnected && lastFocus.focus();
    return true;
  }
  function leave() {
    version++;
    activeRoute = '';
    close(true);
  }
  function setBusy(form, value) {
    busy = value;
    form.setAttribute('aria-busy', String(value));
    form
      .querySelectorAll('button,input,select,textarea')
      .forEach((node) => (node.disabled = value));
    dialog.querySelector('.dialog-close').disabled = value;
  }
  function open(title, markup, type, item) {
    close(true);
    lastFocus = document.activeElement;
    kind = type;
    record = item;
    warnedValue = '';
    dialog = document.createElement('dialog');
    dialog.className = 'planner-dialog';
    dialog.setAttribute('aria-labelledby', 'dialog-title');
    dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2><button type="button" class="icon-button dialog-close" data-planner-action="close-dialog" aria-label="Закрыть окно">${icon('x')}</button></div>${markup}`;
    root.append(dialog);
    initial = JSON.stringify(values(dialog.querySelector('form')));
    drawIcons();
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close();
    });
    dialog.showModal();
    dialog.querySelector('input:not([type=hidden]),select')?.focus();
    if (type === 'task' && item) updateWarning(dialog.querySelector('form')).catch(() => {});
  }
  async function updateWarning(form) {
    if (!form.isConnected) return;
    const body = values(form),
      stamp = ++warningVersion;
    if (Object.keys(validateDeadline(body)).length) {
      form.querySelector('#deadline-warning').hidden = true;
      warnedValue = '';
      return;
    }
    const result = await request('/tasks/check-deadline', { method: 'POST', body });
    if (!form.isConnected || stamp !== warningVersion) return;
    form.querySelector('#deadline-warning').hidden = !result.is_past;
    warnedValue = result.is_past ? `${body.due_date} ${body.due_time}` : '';
    return result;
  }
  async function load(route = activeRoute, focusSelector) {
    activeRoute = route;
    const current = ++version;
    const output = root.querySelector('#planner-content');
    if (!output) return;
    output.innerHTML = loadingView();
    try {
      const taskId = taskRoute.exec(route)?.[2];
      let path;
      if (route === 'home') path = `/dashboard?page=${dashboardPage}`;
      if (route === 'calendar') path = `/calendar?${new URLSearchParams(calendarQuery)}`;
      if (route === 'tasks') path = `/tasks?${listQuery()}`;
      if (route === 'notifications') {
        await checkReminders();
        path = `/notifications?page=${notificationsPage}`;
      }
      if (taskId) path = `/tasks/${taskId}`;
      const [subjectData, data] = await Promise.all([
        request('/subjects'),
        path ? request(path) : null,
      ]);
      if (current !== version || !output.isConnected) return;
      const newSubjects = subjectData.subjects;
      let markup;
      if (route === 'subjects') markup = subjectsView(newSubjects);
      else if (route === 'home') {
        dashboardPage = data.page;
        markup = dashboardView(getUser(), data, newSubjects.length);
      } else if (route === 'calendar') {
        calendarData = data;
        calendarQuery.page = data.page;
        markup = calendarView(data, newSubjects.length);
      } else if (route === 'notifications') {
        notificationsPage = data.page;
        onUnread(data.unread);
        markup = notificationsView(data);
      } else if (route === 'tasks') {
        let taskData = data;
        if (!taskData.tasks.length && page > 1) {
          page = Math.max(1, Math.ceil(data.total / 20));
          taskData = await request(`/tasks?${listQuery()}`);
        }
        if (current !== version) return;
        tasks = taskData.tasks;
        markup = tasksView(taskData, newSubjects, taskData.timezone || getUser().timezone, filters);
      } else {
        detail = data.task;
        markup = taskDetailView(detail, taskOrigin(route));
      }
      if (current !== version || !output.isConnected) return;
      subjects = newSubjects;
      output.innerHTML = markup;
      drawIcons();
      if (focusSelector) output.querySelector(focusSelector)?.focus();
    } catch (error) {
      if (current !== version || !output.isConnected) return;
      if (error.status === 401) {
        close(true);
        expireSession();
        return;
      }
      output.innerHTML = errorView(error.message);
      drawIcons();
    }
  }
  // Нажатие на уведомление отмечает его прочитанным и открывает карточку задания.
  root.addEventListener('click', async (event) => {
    const link = event.target.closest('[data-notification]');
    if (!link) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy) return;
    busy = true;
    try {
      const result = await request(`/notifications/${link.dataset.notification}/read`, {
        method: 'PATCH',
        body: {},
      });
      onUnread(result.unread);
    } catch (error) {
      if (error.status === 401) {
        busy = false;
        expireSession();
        return;
      }
    } finally {
      busy = false;
    }
    go(`notifications/tasks/${link.dataset.task}`);
  });
  root.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-planner-action]');
    if (!button) return;
    event.preventDefault();
    if (busy) return;
    const action = button.dataset.plannerAction,
      id = button.dataset.id;
    if (action === 'close-dialog') return close();
    if (action === 'retry') return load();
    if (action === 'reset-filters') {
      filters = defaultFilters();
      page = 1;
      return load();
    }
    if (action === 'next-page' || action === 'previous-page') {
      const step = action === 'next-page' ? 1 : -1;
      if (activeRoute === 'home') dashboardPage += step;
      else if (activeRoute === 'notifications') notificationsPage += step;
      else if (activeRoute === 'calendar')
        calendarQuery = {
          month: calendarData.month,
          day: calendarData.day,
          page: calendarData.page + step,
        };
      else page += step;
      const focus = { home: '#overdue-title', calendar: '#calendar-day-title' }[activeRoute];
      return load(activeRoute, focus);
    }
    if (action === 'calendar-day') {
      calendarQuery = { month: calendarData.month, day: button.dataset.date, page: 1 };
      return load('calendar', '#calendar-day-title');
    }
    if (action === 'calendar-prev' || action === 'calendar-next') {
      calendarQuery = {
        month: moveMonth(calendarData.month, action === 'calendar-prev' ? -1 : 1),
        page: 1,
      };
      return load('calendar', '#calendar-month');
    }
    if (action === 'calendar-today') {
      calendarQuery = { page: 1 };
      return load('calendar', '[aria-current="date"]');
    }
    const subject = subjects.find((item) => item.id === id);
    try {
      if (action === 'new-subject') open('Новый предмет', subjectForm(), 'subject', null);
      if (action === 'edit-subject' && subject)
        open('Изменить предмет', subjectForm(subject), 'subject', subject);
      if (action === 'delete-subject' && subject)
        open(
          subject.task_count ? 'У предмета есть задания' : 'Удалить предмет?',
          deleteForm('subject', subject),
          'delete-subject',
          subject,
        );
      if (action === 'new-task') {
        if (!subjects.length) {
          go('subjects');
          showToast('Сначала добавь предмет для нового задания.');
          return;
        }
        button.disabled = true;
        const current = version;
        const dueDate = activeRoute === 'calendar' ? calendarData.day : undefined;
        const { user: currentUser } = await request('/profile');
        if (current !== version) return;
        open(
          'Новое задание',
          taskForm(null, subjects, currentUser.timezone, {
            selectedSubject: button.dataset.subject,
            dueDate,
          }),
          'task',
          null,
        );
      }
      if (action === 'edit-task' || action === 'delete-task') {
        button.disabled = true;
        const current = version;
        const task = (await request(`/tasks/${id}`)).task;
        if (current !== version) return;
        if (action === 'edit-task')
          open('Изменить задание', taskForm(task, subjects, task.timezone), 'task', task);
        else open('Удалить задание?', deleteForm('task', task), 'delete-task', task);
      }
    } catch (error) {
      if (error.status === 401) expireSession();
      else showToast(error.message);
    } finally {
      button.disabled = false;
    }
  });
  root.addEventListener('change', async (event) => {
    const control = event.target.closest('[data-task-state]');
    if (!control || busy) return;
    const field = control.dataset.taskState;
    const item = activeRoute === 'tasks' ? tasks.find((t) => t.id === control.dataset.id) : detail;
    if (!item) return;
    const value = control.value;
    busy = true;
    const controls = [...root.querySelectorAll('[data-task-state]')];
    controls.forEach((node) => (node.disabled = true));
    try {
      await request(`/tasks/${item.id}/state`, { method: 'PATCH', body: { [field]: value } });
      busy = false;
      await load();
      showToast(stateSavedMessage(field));
    } catch (error) {
      control.value = item[field];
      if (error.status === 401) expireSession();
      else showToast(error.message);
    } finally {
      busy = false;
      controls.forEach((node) => (node.disabled = false));
    }
  });
  root.addEventListener('input', (event) => {
    const form = event.target.form;
    if (!form || !['subject-form', 'task-form'].includes(form.id)) return;
    if (event.target.name === 'description')
      form.querySelector('#description-counter').textContent =
        `${[...event.target.value].length} / 3000`;
    if (['due_date', 'due_time'].includes(event.target.name)) {
      clearTimeout(warningTimer);
      warningVersion++;
      warningTimer = setTimeout(
        () =>
          updateWarning(form).catch((error) => {
            if (form.isConnected) setFormErrors(form, error.errors, error.message);
          }),
        300,
      );
    }
  });
  root.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.id === 'task-filters') {
      event.preventDefault();
      if (busy) return;
      filters = { ...defaultFilters(), ...values(form) };
      page = 1;
      return load();
    }
    if (!['subject-form', 'task-form', 'delete-form'].includes(form.id)) return;
    event.preventDefault();
    if (busy) return;
    const body = values(form);
    const validation =
      form.id === 'subject-form'
        ? validateSubject(body)
        : form.id === 'task-form'
          ? validateTask(body)
          : {};
    setFormErrors(form, validation);
    if (Object.keys(validation).length) return;
    const type = kind,
      item = record;
    clearTimeout(warningTimer);
    warningVersion++;
    setBusy(form, true);
    try {
      if (form.id === 'task-form') {
        // Always re-check with the database clock before saving, including keyboard submission.
        const result = await request('/tasks/check-deadline', { method: 'POST', body });
        const fingerprint = `${body.due_date} ${body.due_time}`;
        if (result.is_past && warnedValue !== fingerprint) {
          form.querySelector('#deadline-warning').hidden = false;
          warnedValue = fingerprint;
          setBusy(form, false);
          return;
        }
      }
      if (type.startsWith('delete-'))
        await request(`/${type === 'delete-task' ? 'tasks' : 'subjects'}/${item.id}`, {
          method: 'DELETE',
          body: { confirm: true },
        });
      else
        await request(`/${type === 'task' ? 'tasks' : 'subjects'}${item ? `/${item.id}` : ''}`, {
          method: item ? 'PATCH' : 'POST',
          body,
        });
      busy = false;
      close(true);
      if (type === 'delete-task' && taskRoute.test(activeRoute)) go(taskOrigin(activeRoute));
      else await load();
      showToast(
        type.startsWith('delete-')
          ? `${type === 'delete-task' ? 'Задание удалено' : 'Предмет удалён'}.`
          : `${type === 'task' ? 'Задание' : 'Предмет'} ${item ? 'сохранено' : 'добавлено'}.`
              .replace('Предмет сохранено', 'Предмет сохранён')
              .replace('Предмет добавлено', 'Предмет добавлен'),
      );
    } catch (error) {
      if (error.status === 401) {
        busy = false;
        close(true);
        expireSession();
        return;
      }
      if (form.isConnected) {
        setBusy(form, false);
        setFormErrors(form, error.errors, error.message);
      } else busy = false;
    }
  });
  return {
    isRoute,
    isDirty,
    isBusy: () => busy,
    load,
    leave,
    reset: () => {
      page = 1;
      filters = defaultFilters();
      dashboardPage = 1;
      notificationsPage = 1;
      calendarQuery = { page: 1 };
    },
  };
}
