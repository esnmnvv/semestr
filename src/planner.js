import { request } from './api.js';
import { validateSubject, validateTask, validateDeadline } from './validation.js';
import { icon, escape } from './views.js';
import {
  subjectsView,
  tasksView,
  taskDetailView,
  subjectForm,
  taskForm,
  deleteForm,
  loadingView,
  errorView,
} from './planner-views.js';

export function createPlanner({ root, getUser, drawIcons, showToast, go, expireSession }) {
  let activeRoute = '',
    version = 0,
    warningVersion = 0,
    page = 1;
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
  const isRoute = (value) =>
    value === 'subjects' || value === 'tasks' || /^tasks\/[0-9a-f-]+$/i.test(value);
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
  function errors(form, error = {}) {
    form.querySelectorAll('.field-error').forEach((node) => (node.textContent = ''));
    form.querySelectorAll('[aria-invalid]').forEach((node) => node.removeAttribute('aria-invalid'));
    const alert = form.querySelector('.form-alert');
    alert.textContent = error.message || '';
    alert.hidden = !error.message;
    for (const [name, text] of Object.entries(error.errors || {})) {
      const field = form.elements.namedItem(name);
      if (field?.setAttribute) field.setAttribute('aria-invalid', 'true');
      const label = form.querySelector(`#${name}-error`);
      if (label) label.textContent = text;
    }
    form.querySelector('[aria-invalid]')?.focus();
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
  async function load(route = activeRoute) {
    activeRoute = route;
    const current = ++version;
    const output = root.querySelector('#planner-content');
    if (!output) return;
    output.innerHTML = loadingView();
    try {
      const subjectData = await request('/subjects');
      let markup;
      if (route === 'subjects') markup = subjectsView(subjectData.subjects);
      else if (route === 'tasks') {
        let data = await request(`/tasks?${listQuery()}`);
        if (!data.tasks.length && page > 1) {
          page = Math.max(1, Math.ceil(data.total / 20));
          data = await request(`/tasks?${listQuery()}`);
        }
        if (current !== version) return;
        tasks = data.tasks;
        markup = tasksView(
          data,
          subjectData.subjects,
          data.timezone || getUser().timezone,
          filters,
        );
      } else {
        const data = await request(`/tasks/${route.split('/')[1]}`);
        if (current !== version) return;
        detail = data.task;
        markup = taskDetailView(detail);
      }
      if (current !== version || !output.isConnected) return;
      subjects = subjectData.subjects;
      output.innerHTML = markup;
      drawIcons();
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
      page += action === 'next-page' ? 1 : -1;
      return load();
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
        const expectedRoute = activeRoute;
        const { user: currentUser } = await request('/profile');
        if (expectedRoute !== activeRoute) return;
        open(
          'Новое задание',
          taskForm(null, subjects, currentUser.timezone, button.dataset.subject),
          'task',
          null,
        );
      }
      if (action === 'edit-task' || action === 'delete-task') {
        button.disabled = true;
        const expectedRoute = activeRoute;
        const task = (await request(`/tasks/${id}`)).task;
        if (expectedRoute !== activeRoute) return;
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
      showToast(field === 'status' ? 'Статус сохранён.' : 'Приоритет сохранён.');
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
            if (form.isConnected) errors(form, error);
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
    errors(form, { errors: validation });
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
      if (type === 'delete-task' && activeRoute.startsWith('tasks/')) go('tasks');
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
        errors(form, error);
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
    },
  };
}
