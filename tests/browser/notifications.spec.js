import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import '../../scripts/load-env.js';
import { withUser } from '../../server/db.js';

const emails = [];
const users = [];

async function send(page, method, path, data) {
  const response = await page.request.fetch('/api' + path, {
    method,
    data,
    headers: { 'X-Requested-With': 'Semester' },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

test.afterAll(async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    for (const id of users) {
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

test('notifications show the unread counter, open the task and become read', async ({
  page,
}, testInfo) => {
  const email = `ui-reminders-${randomUUID()}@example.test`;
  emails.push(email);
  const password = 'Reminders-browser9!';
  const { user } = await send(page, 'POST', '/auth/register', {
    name: 'Алина',
    email,
    password,
    confirmPassword: password,
  });
  users.push(user.id);
  const { subject } = await send(page, 'POST', '/subjects', {
    name: 'Компьютерные сети',
    teacher: 'Преподаватель',
  });
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await withUser(pool, user.id, (db) =>
      db.query(
        `INSERT INTO tasks (subject_id, title, due_at) VALUES
        ($1, 'Отчёт по HTTP', now() + interval '5 hours'),
        ($1, 'Лабораторная по TCP', now() - interval '2 hours'),
        ($1, 'Курсовой проект', now() + interval '10 days')`,
        [subject.id],
      ),
    );
  } finally {
    await pool.end();
  }

  await page.goto('/#/home');
  const badge = page.locator('.sidebar [data-unread-count]');
  await expect(badge).toHaveText('2 непрочитанных');
  await page.getByRole('link', { name: /Уведомления/ }).click();
  await expect(page.getByRole('heading', { name: 'Уведомления', level: 1 })).toBeVisible();
  await expect(page.locator('#unread-summary')).toHaveText(/Непрочитанных: 2/);
  const items = page.locator('.notification-item');
  await expect(items).toHaveCount(2);
  await expect(items.filter({ hasText: 'Отчёт по HTTP' })).toContainText(
    'До сдачи не больше суток',
  );
  await expect(items.filter({ hasText: 'Лабораторная по TCP' })).toContainText('Срок прошёл');
  await expect(page.locator('.notification-item', { hasText: 'Курсовой проект' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('notifications-desktop.png'), fullPage: true });

  await items.filter({ hasText: 'Отчёт по HTTP' }).click();
  await expect(page.getByRole('heading', { name: 'Отчёт по HTTP', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'К уведомлениям' })).toBeVisible();
  await expect(badge).toHaveText('1 непрочитанных');
  await page.screenshot({ path: testInfo.outputPath('notification-task.png'), fullPage: true });

  await page.getByRole('link', { name: 'К уведомлениям' }).click();
  await expect(page.locator('#unread-summary')).toHaveText(/Непрочитанных: 1/);
  await expect(items.filter({ hasText: 'Отчёт по HTTP' })).toContainText('Прочитано');
  await page.screenshot({ path: testInfo.outputPath('notifications-read.png'), fullPage: true });

  await page.setViewportSize({ width: 360, height: 800 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(360);
  await page.screenshot({ path: testInfo.outputPath('notifications-mobile.png'), fullPage: true });
});
