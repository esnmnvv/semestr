export const DEFAULT_TIMEZONE = 'Asia/Bishkek';
const TIMEZONES = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);
export const length = (value) => [...value].length;
export const normalizeEmail = (email) =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';
export function validTimezone(value) {
  return typeof value === 'string' && TIMEZONES.has(value);
}
export function validateProfile(data) {
  const errors = {};
  if (typeof data.name !== 'string' || !data.name.trim() || length(data.name.trim()) > 100)
    errors.name = 'Введите имя от 1 до 100 символов.';
  if (!validTimezone(data.timezone)) errors.timezone = 'Выберите существующий часовой пояс.';
  return errors;
}
export function validateAuth(data, mode) {
  const errors = {};
  const email = normalizeEmail(data.email);
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    errors.email = 'Введите корректную электронную почту.';
  if (typeof data.password !== 'string' || length(data.password) < 8 || length(data.password) > 128)
    errors.password = 'Пароль должен содержать от 8 до 128 символов.';
  if (mode === 'register') {
    Object.assign(errors, validateProfile({ name: data.name, timezone: DEFAULT_TIMEZONE }));
    if (data.confirmPassword !== data.password) errors.confirmPassword = 'Пароли не совпадают.';
  }
  return errors;
}

export const SUBJECT_COLORS = [
  { value: '#4263EB', label: 'Синий' },
  { value: '#2D8C70', label: 'Зелёный' },
  { value: '#C47B27', label: 'Охра' },
  { value: '#8B65B7', label: 'Сиреневый' },
  { value: '#C46579', label: 'Розовый' },
  { value: '#65758B', label: 'Серый' },
];
export const isUuid = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const TASK_STATUSES = [
  { value: 'todo', label: 'Нужно сделать' },
  { value: 'in_progress', label: 'В процессе' },
  { value: 'done', label: 'Готово' },
];
export const TASK_PRIORITIES = [
  { value: 'low', label: 'Низкий' },
  { value: 'normal', label: 'Обычный' },
  { value: 'high', label: 'Высокий' },
];
export function validateTaskState(data) {
  const errors = {};
  if (data.status !== undefined && !TASK_STATUSES.some((s) => s.value === data.status))
    errors.status = 'Выберите статус задания.';
  if (data.priority !== undefined && !TASK_PRIORITIES.some((p) => p.value === data.priority))
    errors.priority = 'Выберите приоритет задания.';
  return errors;
}
export function validateSubject(data) {
  const errors = {};
  if (typeof data.name !== 'string' || !data.name.trim() || length(data.name.trim()) > 100)
    errors.name = 'Введите название от 1 до 100 символов.';
  if (typeof data.teacher !== 'string' || !data.teacher.trim() || length(data.teacher.trim()) > 150)
    errors.teacher = 'Введите имя преподавателя от 1 до 150 символов.';
  if (data.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(data.color))
    errors.color = 'Выберите цвет предмета.';
  return errors;
}
export function validateDeadline(data) {
  const errors = {};
  const date =
    typeof data.due_date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.due_date) &&
    !data.due_date.startsWith('0000')
      ? new Date(data.due_date + 'T00:00:00Z')
      : null;
  if (
    !date ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== data.due_date
  )
    errors.due_date = 'Выберите существующую дату сдачи.';
  if (
    data.due_time !== undefined &&
    data.due_time !== '' &&
    (typeof data.due_time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(data.due_time))
  )
    errors.due_time = 'Введите время от 00:00 до 23:59.';
  return errors;
}
export function validateTask(data) {
  const errors = { ...validateDeadline(data), ...validateTaskState(data) };
  if (typeof data.title !== 'string' || !data.title.trim() || length(data.title.trim()) > 150)
    errors.title = 'Введите название от 1 до 150 символов.';
  if (!isUuid(data.subject_id)) errors.subject_id = 'Выберите предмет.';
  if (
    data.description !== undefined &&
    (typeof data.description !== 'string' || length(data.description) > 3000)
  )
    errors.description = 'Описание не должно превышать 3000 символов.';
  return errors;
}
