import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { mkdirSync } from 'node:fs';
import '../../scripts/load-env.js';
const emails = [];
mkdirSync('docs/screenshots', { recursive: true });
test.afterAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const users = (await pool.query('SELECT id FROM users WHERE email=ANY($1)', [emails])).rows;
    for (const user of users) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT set_config('app.user_id',$1,true)", [user.id]);
        await client.query('DELETE FROM tasks');
        await client.query('DELETE FROM subjects');
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      await pool.query('DELETE FROM app_sessions WHERE sess::text LIKE $1', [`%${user.id}%`]);
      await pool.query('DELETE FROM users WHERE id=$1', [user.id]);
    }
  } finally {
    await pool.end();
  }
});
async function register(page) {
  const email = `ui40-${randomUUID()}@example.test`;
  emails.push(email);
  await page.goto('/#/register');
  await page.getByLabel('Как тебя зовут').fill('Алина Ким');
  await page.getByLabel('Электронная почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill('Student40-test!');
  await page.getByLabel('Повтори пароль').fill('Student40-test!');
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Привет, Алина!' })).toBeVisible();
  return email;
}
async function subjects(page) {
  await page.getByRole('link', { name: 'Предметы', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Мои предметы', exact: true })).toBeVisible();
}
async function addSubject(page, name = 'Базы данных', teacher = 'Сабаева К.К.', color = 'Синий') {
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название предмета').fill(name);
  await dialog.getByLabel('Преподаватель').fill(teacher);
  await dialog.getByRole('radio', { name: color, exact: true }).check();
  await dialog.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}
async function taskList(page) {
  await page.getByRole('link', { name: 'Задания', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Мои задания', exact: true })).toBeVisible();
}
async function addTask(
  page,
  title = 'Лабораторная № 2. Проектирование базы',
  subject = 'Базы данных',
  date = '2030-05-10',
) {
  await page.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название задания').fill(title);
  await dialog.getByLabel('Предмет', { exact: true }).selectOption({ label: subject });
  await dialog.getByLabel('Дата сдачи').fill(date);
  await dialog
    .getByLabel('Описание')
    .fill('Построить ER-диаграмму.\nПодготовить SQL-запросы и короткий отчёт.');
  await dialog.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
}
test('subjects and tasks: create, inspect, edit, move, delete and persist after login', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const email = await register(page);
  await subjects(page);
  await addSubject(page);
  await addSubject(page, 'Технология командной разработки', 'Таалайбеков Н.Т.', 'Зелёный');
  await addSubject(page, 'Дискретная математика', 'Иванова А.А.', 'Сиреневый');
  await page.screenshot({ path: 'docs/screenshots/subjects-desktop-40.png', fullPage: true });
  await page.getByRole('button', { name: 'Изменить предмет Базы данных', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Преподаватель').fill('Сабаева К.К., кафедра ПОКС');
  await page.getByRole('dialog').getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByText('Сабаева К.К., кафедра ПОКС')).toBeVisible();
  await taskList(page);
  await addTask(page);
  await addTask(
    page,
    'Настроить репозиторий команды',
    'Технология командной разработки',
    '2030-05-12',
  );
  await addTask(page, 'Решить задачи по теории графов', 'Дискретная математика', '2030-05-15');
  await page.screenshot({ path: 'docs/screenshots/tasks-desktop-40.png', fullPage: true });
  await page
    .getByRole('link', { name: 'Лабораторная № 2. Проектирование базы', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Что нужно сделать' })).toBeVisible();
  await expect(page.locator('.deadline-block')).toContainText('23:59');
  await page.screenshot({ path: 'docs/screenshots/task-detail-desktop-40.png', fullPage: true });
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Название задания').fill('Лабораторная № 2 — отчёт');
  await page.getByRole('dialog').getByLabel('Время', { exact: true }).fill('18:30');
  await page.getByRole('dialog').getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByRole('heading', { name: 'Лабораторная № 2 — отчёт' })).toBeVisible();
  await expect(page.locator('.deadline-block')).toContainText('18:30');
  await subjects(page);
  await page.getByRole('button', { name: 'Удалить предмет Базы данных', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Сначала перенеси');
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Понятно', exact: true }).click();
  await taskList(page);
  await page
    .getByRole('button', { name: 'Изменить задание Лабораторная № 2 — отчёт', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByLabel('Предмет', { exact: true })
    .selectOption({ label: 'Технология командной разработки' });
  await page.getByRole('dialog').getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await subjects(page);
  await page.getByRole('button', { name: 'Удалить предмет Базы данных', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Базы данных', exact: true })).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Выйти из аккаунта', exact: true })
    .filter({ visible: true })
    .click();
  await page.getByLabel('Электронная почта', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill('Student40-test!');
  await page.getByRole('button', { name: 'Войти в Семестр' }).click();
  await expect(page.getByRole('heading', { name: 'Привет, Алина!' })).toBeVisible();
  await taskList(page);
  await expect(
    page.getByRole('link', { name: 'Лабораторная № 2 — отчёт', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Удалить задание Лабораторная № 2 — отчёт', exact: true })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Лабораторная № 2 — отчёт', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Удалить задание Лабораторная № 2 — отчёт', exact: true })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Лабораторная № 2 — отчёт', exact: true }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('past warning is visible before saving and a failed request keeps the complete form', async ({
  page,
}) => {
  await register(page);
  await subjects(page);
  await addSubject(page);
  await taskList(page);
  await page.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название задания').fill('Задание с прошедшим сроком');
  await dialog.getByLabel('Дата сдачи').fill('2000-01-01');
  await dialog.getByLabel('Описание').fill('Этот текст должен остаться');
  await expect(dialog.locator('#deadline-warning')).toBeVisible();
  await page.route('**/api/tasks', async (route) => {
    if (route.request().method() === 'POST')
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'База временно недоступна. Повторите сохранение.' }),
      });
    else await route.continue();
  });
  await dialog.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Повторите сохранение');
  await expect(dialog.getByLabel('Название задания')).toHaveValue('Задание с прошедшим сроком');
  await expect(dialog.getByLabel('Описание')).toHaveValue('Этот текст должен остаться');
  await page.unroute('**/api/tasks');
  await dialog.getByRole('button', { name: 'Добавить задание', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Задание с прошедшим сроком', exact: true }),
  ).toBeVisible();
});
test('mobile subjects, tasks, details and dialogs fit 360px; keyboard and empty state work', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await register(page);
  await taskList(page);
  await expect(page.getByRole('heading', { name: 'Для заданий нужен предмет' })).toBeVisible();
  await page.getByRole('link', { name: 'Перейти к предметам', exact: true }).click();
  await addSubject(page);
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  await fits();
  await page.screenshot({ path: 'docs/screenshots/subjects-mobile-40.png', fullPage: true });
  await taskList(page);
  await addTask(page);
  await fits();
  await page.screenshot({ path: 'docs/screenshots/tasks-mobile-40.png', fullPage: true });
  await page
    .getByRole('link', { name: 'Лабораторная № 2. Проектирование базы', exact: true })
    .click();
  await fits();
  await page.screenshot({ path: 'docs/screenshots/task-detail-mobile-40.png', fullPage: true });
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel('Название задания')).toBeFocused();
  expect(
    await page.getByRole('dialog').evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/task-form-mobile-40.png', fullPage: true });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
});
test('user content is rendered as text and client validation prevents empty subjects', async ({
  page,
}) => {
  await register(page);
  await subjects(page);
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Добавить предмет', exact: true })
    .click();
  await expect(page.locator('#name-error')).toHaveText('Введите название от 1 до 100 символов.');
  await expect(page.getByRole('dialog').getByLabel('Название предмета')).toBeFocused();
  await page.getByRole('button', { name: 'Закрыть окно' }).click();
  const name = '<img src=x onerror=alert(1)>';
  await addSubject(page, name);
  await expect(page.locator('.subject-grid img')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
});

test('a timezone changed in another tab is used for list dates and reopened task forms', async ({
  page,
}) => {
  await register(page);
  await subjects(page);
  await addSubject(page);
  await taskList(page);
  await addTask(page);
  const patch = await page.request.patch('/api/profile', {
    headers: { 'X-Requested-With': 'Semester' },
    data: { name: 'Алина Ким', timezone: 'Asia/Tokyo' },
  });
  expect(patch.ok()).toBe(true);
  await subjects(page);
  await taskList(page);
  await expect(page.locator('.task-due')).toContainText('11 мая 2030');
  await expect(page.locator('.task-due')).toContainText('02:59');
  await page
    .getByRole('button', {
      name: 'Изменить задание Лабораторная № 2. Проектирование базы',
      exact: true,
    })
    .click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.locator('[name=timezone]')).toHaveValue('Asia/Tokyo');
  await expect(dialog.getByLabel('Дата сдачи')).toHaveValue('2030-05-11');
  await expect(dialog.getByLabel('Время', { exact: true })).toHaveValue('02:59');
  const changedAgain = await page.request.patch('/api/profile', {
    headers: { 'X-Requested-With': 'Semester' },
    data: { name: 'Алина Ким', timezone: 'UTC' },
  });
  expect(changedAgain.ok()).toBe(true);
  await dialog.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Часовой пояс профиля изменился');
  await dialog.getByRole('button', { name: 'Отменить', exact: true }).click();
  await page
    .getByRole('button', {
      name: 'Изменить задание Лабораторная № 2. Проектирование базы',
      exact: true,
    })
    .click();
  dialog = page.getByRole('dialog');
  await expect(dialog.locator('[name=timezone]')).toHaveValue('UTC');
  await expect(dialog.getByLabel('Время', { exact: true })).toHaveValue('17:59');
  await dialog.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(dialog).not.toBeVisible();
  await addTask(page, 'Задание после смены пояса');
  await expect(
    page.locator('.task-row').filter({ hasText: 'Задание после смены пояса' }),
  ).toContainText('23:59');
});
