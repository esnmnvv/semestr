import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { makePool, withUser } from '../server/db.js';

const pool = makePool();
const prefix = `reminders-${randomUUID()}`;
const accounts = [];
const hours = (value) => new Date(Date.now() + value * 3600 * 1000).toISOString();
let server, base, alice, bob, subject;

async function call(path, { method = 'GET', body, cookie = alice?.cookie } = {}) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'Semester',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json(), headers: response.headers };
}
async function register(suffix) {
  const email = `${prefix}-${suffix}@example.test`,
    password = 'Reminders-testing9!';
  const response = await call('/auth/register', {
    method: 'POST',
    cookie: '',
    body: { name: 'Напоминания', email, password, confirmPassword: password },
  });
  assert.equal(response.status, 201);
  const account = {
    id: response.data.user.id,
    cookie: response.headers.get('set-cookie').split(';')[0],
  };
  accounts.push(account);
  return account;
}
async function seed(title, dueAt, status = 'todo') {
  return withUser(
    pool,
    alice.id,
    async (db) =>
      (
        await db.query(
          'INSERT INTO tasks(subject_id,title,due_at,status) VALUES ($1,$2,$3,$4) RETURNING *',
          [subject.id, title, dueAt, status],
        )
      ).rows[0],
  );
}
const check = (cookie) => call('/notifications/check', { method: 'POST', body: {}, cookie });
const list = (query = '') => call(`/notifications${query}`);
const types = async () =>
  (await list()).data.notifications.map((item) => `${item.title}:${item.type}`).sort();

before(async () => {
  const app = await createApp({ pool, secret: 'reminders-test-session-secret-more-than-32-chars' });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await register('alice');
  bob = await register('bob');
  subject = (
    await call('/subjects', { method: 'POST', body: { name: 'Сети', teacher: 'Преподаватель' } })
  ).data.subject;
});
beforeEach(async () => {
  await withUser(pool, alice.id, (db) => db.query('DELETE FROM tasks'));
});
after(async () => {
  for (const user of accounts) {
    await withUser(pool, user.id, async (db) => {
      await db.query('DELETE FROM tasks');
      await db.query('DELETE FROM subjects');
    });
    await pool.query('DELETE FROM app_sessions WHERE sess::text LIKE $1', [`%${user.id}%`]);
    await pool.query('DELETE FROM users WHERE id=$1', [user.id]);
  }
  await pool.end();
  server.close();
});

test('check creates one reminder 24 hours before and one after the deadline without duplicates', async () => {
  await seed('Скоро', hours(5));
  await seed('Просрочено', hours(-3));
  await seed('Через неделю', hours(24 * 7));
  await seed('Готово', hours(2), 'done');
  const first = await check();
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.deepEqual(first.data, { created: 2, unread: 2 });
  assert.deepEqual(await types(), ['Просрочено:overdue', 'Скоро:due_soon']);

  const parallel = await Promise.all([check(), check(), check()]);
  assert.deepEqual(
    parallel.map((result) => result.data.created),
    [0, 0, 0],
  );
  assert.equal((await list()).data.total, 2);
});

test('a reminder becomes an overdue notice once, and a moved deadline starts again', async () => {
  const task = await seed('Отчёт', hours(2));
  await check();
  await withUser(pool, alice.id, (db) =>
    db.query("UPDATE tasks SET due_at = now() - interval '1 minute' WHERE id = $1", [task.id]),
  );
  assert.equal((await list()).data.total, 0, 'moving the deadline removes old notifications');
  assert.equal((await check()).data.created, 1);
  assert.deepEqual(await types(), ['Отчёт:overdue']);

  await withUser(pool, alice.id, (db) =>
    db.query("UPDATE tasks SET due_at = now() + interval '3 hours' WHERE id = $1", [task.id]),
  );
  assert.equal((await check()).data.created, 1);
  assert.deepEqual(await types(), ['Отчёт:due_soon']);
});

test('done tasks lose notifications and get them back after returning to work', async () => {
  const task = await seed('Лабораторная', hours(-1));
  await check();
  const done = await call(`/tasks/${task.id}/state`, { method: 'PATCH', body: { status: 'done' } });
  assert.equal(done.status, 200);
  assert.equal((await list()).data.total, 0);
  assert.equal((await check()).data.created, 0);
  await call(`/tasks/${task.id}/state`, { method: 'PATCH', body: { status: 'in_progress' } });
  assert.equal((await check()).data.created, 1);
});

test('opening a notification marks it read, and other students cannot see or change it', async () => {
  await seed('Первое', hours(1));
  await seed('Второе', hours(-1));
  await check();
  const { data } = await list();
  assert.equal(data.unread, 2);
  assert.equal(data.page_size, 20);
  const target = data.notifications[0];
  assert.equal(target.is_read, false);
  assert.match(target.due_time, /^\d\d:\d\d$/);

  const foreign = await call(`/notifications/${target.id}/read`, {
    method: 'PATCH',
    body: {},
    cookie: bob.cookie,
  });
  assert.equal(foreign.status, 404);
  assert.equal((await check(bob.cookie)).data.unread, 0);
  assert.equal((await call('/notifications', { cookie: bob.cookie })).data.total, 0);

  const read = await call(`/notifications/${target.id}/read`, { method: 'PATCH', body: {} });
  assert.equal(read.status, 200);
  assert.deepEqual(read.data, {
    notification: { id: target.id, task_id: target.task_id },
    unread: 1,
  });
  const after = (await list()).data;
  assert.equal(after.unread, 1);
  assert.equal(after.notifications.at(-1).id, target.id, 'read notifications go last');
  assert.equal(
    (await call('/notifications/not-a-uuid/read', { method: 'PATCH', body: {} })).status,
    404,
  );
  assert.equal((await call('/notifications', { cookie: '' })).status, 401);
});

test('deleting a task removes its notifications and pages stay within range', async () => {
  for (let index = 1; index <= 21; index++) await seed(`Задание ${index}`, hours(-index));
  await check();
  const last = (await list('?page=5')).data;
  assert.equal(last.page, 2);
  assert.equal(last.notifications.length, 1);
  await withUser(pool, alice.id, (db) => db.query('DELETE FROM tasks'));
  assert.deepEqual((await check()).data, { created: 0, unread: 0 });
});
