import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import '../../scripts/load-env.js';
import { withUser } from '../../server/db.js';

const emails = [];

async function send(page, method, path, data) {
  const response = await page.request.fetch('/api' + path, {
    method,
    data,
    headers: { 'X-Requested-With': 'Semester' },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

async function register(page) {
  const email = `ui-dashboard-${randomUUID()}@example.test`;
  emails.push(email);
  const password = 'Dashboard-browser9!';
  await send(page, 'POST', '/auth/register', {
    name: 'Алина',
    email,
    password,
    confirmPassword: password,
  });
  await page.goto('/#/home');
}

async function createSubject(page) {
  return (
    await send(page, 'POST', '/subjects', {
      name: 'Базы данных',
      teacher: 'Преподаватель',
    })
  ).subject;
}

async function createTask(page, subject, title, extra = {}) {
  return (
    await send(page, 'POST', '/tasks', {
      subject_id: subject.id,
      title,
      due_date: '2032-02-29',
      due_time: '00:15',
      ...extra,
    })
  ).task;
}

const section = (page, name) => page.getByRole('region', { name, exact: true });
const calendarDay = (page, date) => page.locator(`.calendar-day[data-date="${date}"]`);
const noOverflow = (page) =>
  expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(360);

test.afterAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows } = await pool.query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
    for (const { id } of rows) {
      await withUser(pool, id, async (db) => {
        await db.query('DELETE FROM tasks');
        await db.query('DELETE FROM subjects');
      });
      await pool.query('DELETE FROM app_sessions WHERE sess::text LIKE $1', [`%${id}%`]);
      await pool.query('DELETE FROM users WHERE id=$1', [id]);
    }
  } finally {
    await pool.end();
  }
});

test('overview supports the first subject, quick task creation and the 50% to 25% workflow', async ({
  page,
}, testInfo) => {
  await register(page);
  const progress = section(page, 'Выполнение заданий');
  await expect(progress.locator('progress')).toHaveAttribute('value', '0');
  await expect(section(page, 'Ближайшие задания').getByText(/Добавь предмет/)).toBeVisible();
  await page.getByRole('button', { name: 'Добавить предмет', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название предмета').fill('Базы данных');
  await dialog.getByLabel('Преподаватель').fill('Преподаватель');
  await dialog.getByRole('button', { name: 'Добавить предмет' }).click();

  await page.getByRole('button', { name: 'Добавить задание', exact: true }).first().click();
  await dialog.getByLabel('Название задания').fill('Ближайшая лабораторная');
  await dialog.getByLabel('Дата сдачи').fill('2032-02-28');
  await dialog.getByRole('button', { name: 'Добавить задание' }).click();
  const upcoming = section(page, 'Ближайшие задания');
  await expect(upcoming.getByRole('link', { name: /Ближайшая лабораторная/ })).toBeVisible();

  const subject = (await send(page, 'GET', '/subjects')).subjects[0];
  const done = await createTask(page, subject, 'Завершённый отчёт', { status: 'done' });
  await createTask(page, subject, 'Готовая контрольная', {
    status: 'done',
    due_date: '2000-01-01',
  });
  await createTask(page, subject, 'Пропущенный срок', { due_date: '2000-01-02' });
  await page.reload();
  await expect(progress.locator('progress')).toHaveAttribute('value', '50');
  await expect(progress.locator('dd')).toHaveText(['4', '2']);
  await expect(section(page, 'Просроченные').getByRole('link')).toHaveCount(1);
  await expect(
    section(page, 'Просроченные').getByRole('link', { name: /Пропущенный срок/ }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('overview-desktop.png'), fullPage: true });

  await page.goto(`/#/tasks/${done.id}`);
  await page.getByLabel('Статус задания Завершённый отчёт').selectOption('in_progress');
  await expect(page.locator('.toast-message')).toHaveText('Статус сохранён.');
  await page.getByRole('link', { name: 'Обзор' }).click();
  await expect(progress.locator('progress')).toHaveAttribute('value', '25');
  await expect(upcoming.getByRole('link', { name: /Завершённый отчёт/ })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('overview-mobile.png'), fullPage: true });
});
