import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import '../../scripts/load-env.js';
const emails = [];
const password = 'Stage60-browser9!';
let email;
async function register(page) {
  email = `ui60-${randomUUID()}@example.test`;
  emails.push(email);
  await page.goto('/#/register');
  await page.getByLabel('Как тебя зовут').fill('Алина');
  await page.getByLabel('Электронная почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByLabel('Повтори пароль').fill(password);
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Привет, Алина!' })).toBeVisible();
}
async function post(page, path, body) {
  const r = await page.request.post('/api' + path, {
    data: body,
    headers: { 'X-Requested-With': 'Semester' },
  });
  expect(r.ok()).toBeTruthy();
  return r.json();
}
async function subject(page, name = 'Базы данных') {
  return (await post(page, '/subjects', { name, teacher: 'Преподаватель' })).subject;
}
async function task(page, subject, title, body = {}) {
  return (
    await post(page, '/tasks', { subject_id: subject.id, title, due_date: '2032-05-10', ...body })
  ).task;
}
async function list(page) {
  await page.goto('/#/tasks');
  await expect(page.locator('#task-filters')).toBeVisible();
}
async function apply(page) {
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page.locator('#task-filters')).toBeVisible();
}
const state = (page, title) => page.getByLabel(`Статус задания ${title}`, { exact: true });
const priority = (page, title) => page.getByLabel(`Приоритет задания ${title}`, { exact: true });
test.afterAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const users = (await pool.query('SELECT id FROM users WHERE email=ANY($1)', [emails])).rows;
    for (const user of users) {
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query("SELECT set_config('app.user_id',$1,true)", [user.id]);
        await db.query('DELETE FROM tasks');
        await db.query('DELETE FROM subjects');
        await db.query('COMMIT');
      } catch (e) {
        await db.query('ROLLBACK');
        throw e;
      } finally {
        db.release();
      }
      await pool.query('DELETE FROM app_sessions WHERE sess::text LIKE $1', [`%${user.id}%`]);
      await pool.query('DELETE FROM users WHERE id=$1', [user.id]);
    }
  } finally {
    await pool.end();
  }
});

test('forms default to todo/normal; list and detail can change states and persist after login', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await register(page);
  const s = await subject(page);
  await list(page);
  await page.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Статус', { exact: true })).toHaveValue('todo');
  await expect(dialog.getByLabel('Приоритет', { exact: true })).toHaveValue('normal');
  await dialog.getByLabel('Название задания').fill('Работа со статусами');
  await dialog.getByLabel('Дата сдачи').fill('2032-05-10');
  await dialog.getByLabel('Статус', { exact: true }).selectOption('in_progress');
  await dialog.getByLabel('Приоритет', { exact: true }).selectOption('high');
  await dialog.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  await expect(state(page, 'Работа со статусами')).toHaveValue('in_progress');
  await state(page, 'Работа со статусами').selectOption('done');
  await expect(page.locator('.toast-message')).toHaveText('Статус сохранён.');
  await expect(state(page, 'Работа со статусами')).toHaveClass(/status-done/);
  await page.getByRole('link', { name: 'Работа со статусами', exact: true }).click();
  await expect(page.locator('.completed-note')).toBeVisible();
  await state(page, 'Работа со статусами').selectOption('todo');
  await expect(page.locator('.completed-note')).toHaveCount(0);
  await state(page, 'Работа со статусами').selectOption('in_progress');
  await expect(page.locator('.toast-message')).toHaveText('Статус сохранён.');
  await priority(page, 'Работа со статусами').selectOption('low');
  await expect(page.locator('.toast-message')).toHaveText('Приоритет сохранён.');
  await page.reload();
  await expect(state(page, 'Работа со статусами')).toHaveValue('in_progress');
  await page
    .getByRole('button', { name: 'Выйти из аккаунта', exact: true })
    .filter({ visible: true })
    .click();
  await page.getByLabel('Электронная почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти в Семестр' }).click();
  await expect(page.getByRole('heading', { name: 'Привет, Алина!' })).toBeVisible();
  await list(page);
  await expect(priority(page, 'Работа со статусами')).toHaveValue('low');
  expect(errors).toEqual([]);
});

test('all filters combine with Cyrillic search, keep their values and reset to the full list', async ({
  page,
}) => {
  await register(page);
  const s = await subject(page),
    other = await subject(page, 'Математика');
  const future = new Date(Date.now() + 3600000).toISOString();
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Bishkek',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(future));
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bishkek',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(future));
  const body = { due_date: date, due_time: time, status: 'in_progress', priority: 'high' };
  await task(page, s, 'Лабораторная — совпадение', body);
  await task(page, s, 'Лабораторная — другой статус', { ...body, status: 'todo' });
  await task(page, other, 'Лабораторная — другой предмет', body);
  await task(page, s, 'Лабораторная — другой приоритет', { ...body, priority: 'low' });
  await task(page, s, 'Лабораторная — старый срок', { ...body, due_date: '2000-01-01' });
  await list(page);
  await page.getByLabel('Поиск по названию').fill('лаБОРаторная');
  await page.getByLabel('По предмету').selectOption(s.id);
  await page.getByLabel('По статусу').selectOption('in_progress');
  await page.getByLabel('По приоритету').selectOption('high');
  await page.getByLabel('По сроку').selectOption('week');
  await apply(page);
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(
    page.getByRole('link', { name: 'Лабораторная — совпадение', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Поиск по названию')).toHaveValue('лаБОРаторная');
  await page.screenshot({ path: 'docs/screenshots/filters-desktop-60.png', fullPage: true });
  await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click();
  await expect(page.locator('.task-row')).toHaveCount(5);
  await expect(page.getByLabel('Поиск по названию')).toHaveValue('');
  await page.getByLabel('Поиск по названию').fill('Такого нет');
  await apply(page);
  await expect(page.getByRole('heading', { name: 'Ничего не нашлось' })).toBeVisible();
  await page.locator('.planner-empty').getByRole('button', { name: 'Сбросить фильтры' }).click();
  await expect(page.locator('.task-row')).toHaveCount(5);
});

test('a completed past task stops being overdue and returns when reopened', async ({ page }) => {
  await register(page);
  const s = await subject(page);
  await task(page, s, 'Прошлый срок', { due_date: '2000-01-01' });
  await list(page);
  await expect(page.locator('.overdue-label')).toHaveText('Просрочено');
  await page.getByLabel('По сроку').selectOption('overdue');
  await apply(page);
  await state(page, 'Прошлый срок').selectOption('done');
  await expect(page.getByRole('heading', { name: 'Ничего не нашлось' })).toBeVisible();
  await page.locator('#task-filters').getByRole('button', { name: 'Сбросить фильтры' }).click();
  await expect(state(page, 'Прошлый срок')).toHaveValue('done');
  await expect(page.locator('.overdue-label')).toHaveCount(0);
  await state(page, 'Прошлый срок').selectOption('in_progress');
  await expect(page.locator('.overdue-label')).toHaveText('Просрочено');
});

test('filtered pagination has 20 records, sorting is applied before paging, and resetting returns page one', async ({
  page,
}) => {
  await register(page);
  const s = await subject(page);
  for (let i = 0; i < 23; i++)
    await task(page, s, `Работа ${String(i).padStart(2, '0')}`, {
      priority: i < 21 ? 'high' : 'low',
      due_date: `2032-05-${String(i + 1).padStart(2, '0')}`,
    });
  await list(page);
  await expect(page.locator('.task-row')).toHaveCount(20);
  await page.getByLabel('По приоритету').selectOption('high');
  await apply(page);
  await page.getByRole('button', { name: /Далее/ }).click();
  await expect(page.locator('.task-row')).toHaveCount(1);
  await expect(page.getByLabel('По приоритету')).toHaveValue('high');
  await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click();
  await expect(page.locator('.planner-pagination')).toContainText('1 из 2');
  await expect(page.locator('.task-row')).toHaveCount(20);
  await page.getByLabel('Сортировка').selectOption('created');
  await apply(page);
  await expect(page.locator('.task-title').first()).toHaveText('Работа 22');
  await page.getByLabel('Сортировка').selectOption('priority');
  await apply(page);
  await expect(priority(page, 'Работа 00')).toHaveValue('high');
});

test('failed state writes restore the previous selection and full edits keep every field for retry', async ({
  page,
}) => {
  await register(page);
  const s = await subject(page);
  await task(page, s, 'Проверка сбоя');
  await list(page);
  await page.route('**/api/tasks/*/state', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Не удалось сохранить изменение.' }),
    }),
  );
  await state(page, 'Проверка сбоя').selectOption('done');
  await expect(page.locator('.toast-message')).toHaveText('Не удалось сохранить изменение.');
  await expect(state(page, 'Проверка сбоя')).toHaveValue('todo');
  await page.unroute('**/api/tasks/*/state');
  await page.getByRole('button', { name: 'Изменить задание Проверка сбоя', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название задания').fill('Сохранённые поля');
  await dialog.getByLabel('Статус', { exact: true }).selectOption('in_progress');
  await dialog.getByLabel('Приоритет', { exact: true }).selectOption('high');
  await page.route('**/api/tasks/*', async (route) => {
    if (route.request().method() === 'PATCH')
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Повторите сохранение.' }),
      });
    else await route.continue();
  });
  await dialog.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Повторите сохранение.');
  await expect(dialog.getByLabel('Название задания')).toHaveValue('Сохранённые поля');
  await expect(dialog.getByLabel('Статус', { exact: true })).toHaveValue('in_progress');
  await expect(dialog.getByLabel('Приоритет', { exact: true })).toHaveValue('high');
  await page.unroute('**/api/tasks/*');
  await dialog.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(state(page, 'Сохранённые поля')).toHaveValue('in_progress');
});

test('filters, state controls and edit form fit 360 pixels and remain keyboard accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await register(page);
  const s = await subject(page);
  await task(page, s, 'Мобильная работа', { priority: 'high', status: 'in_progress' });
  await list(page);
  await expect(page.getByLabel('Поиск по названию')).toBeVisible();
  await page.getByLabel('Поиск по названию').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('По предмету')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/tasks-mobile-60.png', fullPage: true });
  await page
    .getByRole('button', { name: 'Изменить задание Мобильная работа', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByLabel('Название задания')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/task-form-mobile-60.png', fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('link', { name: 'Мобильная работа', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/task-detail-mobile-60.png', fullPage: true });
});
