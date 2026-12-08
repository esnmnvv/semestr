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
  const email = `ui80-${randomUUID()}@example.test`;
  emails.push(email);
  const password = 'Stage80-browser9!';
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

test('calendar stays usable at 360px, lets users edit a task and moves it after a timezone change', async ({
  page,
}, testInfo) => {
  await register(page);
  const subject = await createSubject(page);
  const task = await createTask(page, subject, 'Сдать отчёт');
  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: 'Календарь' })
    .click();
  const today = page.locator('.calendar-day[aria-current="date"]');
  await expect(today).toBeVisible();
  const todayDate = await today.getAttribute('data-date');
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  await expect(today).toHaveCount(0);
  await page.getByRole('button', { name: 'Предыдущий месяц' }).click();
  await expect(today).toHaveAttribute('data-date', todayDate);
  await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
  await expect(today).toBeFocused();

  // Use dates relative to the current calendar month for navigation and the task date.
  const nextMonth = new Date(todayDate.slice(0, 7) + '-01T00:00:00Z');
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const firstDay = nextMonth.toISOString().slice(0, 10);
  const lastOfPrevious = new Date(nextMonth.getTime() - 86400000).toISOString().slice(0, 10);
  await send(page, 'PATCH', `/tasks/${task.id}`, {
    subject_id: subject.id,
    title: task.title,
    due_date: firstDay,
    due_time: '00:15',
  });
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  await expect(calendarDay(page, firstDay)).toHaveAccessibleName(/1 задание/);
  const calendar = page.locator('.calendar-panel');
  await expect(calendar.getByRole('link', { name: task.title })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-desktop.png'), fullPage: true });
  await calendar.getByRole('link', { name: task.title }).click();
  await expect(page.getByRole('heading', { name: task.title })).toBeVisible();
  await page.getByRole('link', { name: 'К календарю' }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  await noOverflow(page);
  await calendarDay(page, firstDay).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#calendar-day-title')).toBeFocused();
  const agenda = page.locator('.calendar-agenda');
  await expect(agenda.getByRole('link', { name: /Сдать отчёт/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('calendar-mobile.png'), fullPage: true });
  await agenda.getByRole('link', { name: /Сдать отчёт/ }).click();

  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await page.getByLabel('Название задания').fill('Отчёт по базам данных');
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.getByRole('heading', { name: 'Отчёт по базам данных' })).toBeVisible();
  await page.getByRole('link', { name: 'К календарю' }).click();
  await expect(agenda.getByRole('link', { name: /Отчёт по базам данных/ })).toBeVisible();

  await page.getByRole('link', { name: 'Мой профиль' }).click();
  await page.getByLabel('Часовой пояс', { exact: true }).selectOption('UTC');
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.locator('.toast-message')).toHaveText('Изменения профиля сохранены.');
  await page.getByRole('link', { name: 'Календарь', exact: true }).click();
  await expect(calendarDay(page, firstDay)).toHaveAccessibleName(/0 заданий/);
  await page.getByRole('button', { name: 'Предыдущий месяц' }).click();
  await expect(calendarDay(page, lastOfPrevious)).toHaveAccessibleName(/1 задание/);
  await calendarDay(page, lastOfPrevious).click();
  await expect(agenda.getByRole('link', { name: /Отчёт по базам данных.*18:15/ })).toBeVisible();
  await agenda.getByRole('link', { name: /Отчёт по базам данных/ }).click();
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await page.getByLabel('Дата сдачи').fill(firstDay);
  await page.getByRole('button', { name: 'Сохранить изменения' }).click();
  await expect(page.locator('.toast-message')).toHaveText('Задание сохранено.');
  await page.getByRole('link', { name: 'К календарю' }).click();
  await expect(agenda.getByText('На этот день заданий нет.')).toBeVisible();
  await page.getByRole('button', { name: 'Следующий месяц' }).click();
  await expect(calendarDay(page, firstDay)).toHaveAccessibleName(/1 задание/);
  await noOverflow(page);
});
