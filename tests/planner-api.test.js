import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { makePool, withUser } from '../server/db.js';
const pool = makePool();
const prefix = `stage40-${randomUUID()}`;
const accounts = [];
let app, server, base, alice, bob, first, second, foreign, task;
const payload = {
  title: 'Лабораторная № 2',
  description: 'Спроектировать схему\nПодготовить запросы',
  due_date: '2030-05-10',
  due_time: '',
};
async function call(route, { method = 'GET', body, cookie = alice?.cookie } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'Semester',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json(), headers: response.headers };
}
async function register(suffix) {
  const email = `${prefix}-${suffix}@example.test`,
    password = 'Stage40-password9';
  const response = await call('/api/auth/register', {
    method: 'POST',
    cookie: '',
    body: { email, password, confirmPassword: password, name: 'Тест этапа 40' },
  });
  assert.equal(response.status, 201);
  const result = {
    id: response.data.user.id,
    email,
    password,
    cookie: response.headers.get('set-cookie').split(';')[0],
  };
  accounts.push(result);
  return result;
}
before(async () => {
  app = await createApp({ pool, secret: 'stage40-test-secret-with-more-than-32-characters' });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await register('alice');
  bob = await register('bob');
});
after(async () => {
  for (const account of accounts) {
    await withUser(pool, account.id, async (client) => {
      await client.query('DELETE FROM tasks');
      await client.query('DELETE FROM subjects');
    });
    await pool.query('DELETE FROM app_sessions WHERE sess::text LIKE $1', [`%${account.id}%`]);
    await pool.query('DELETE FROM users WHERE id=$1', [account.id]);
  }
  app.locals.sessionStore.close();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});
test('subjects validate required fields, lengths and color, then create and edit in PostgreSQL', async () => {
  for (const body of [
    { name: ' ', teacher: 'Преподаватель' },
    { name: 'x'.repeat(101), teacher: 'a' },
    { name: 'a', teacher: 'x'.repeat(151) },
    { name: 'a', teacher: 'b', color: 'red' },
  ])
    assert.equal((await call('/api/subjects', { method: 'POST', body })).status, 422);
  const response = await call('/api/subjects', {
    method: 'POST',
    body: { name: ' Базы данных ', teacher: ' Сабаева К.К. ', color: '#4263EB' },
  });
  assert.equal(response.status, 201);
  first = response.data.subject;
  assert.equal(first.name, 'Базы данных');
  const edit = await call(`/api/subjects/${first.id}`, {
    method: 'PATCH',
    body: { name: 'Системы баз данных', teacher: 'Сабаева К.К.', color: '#2D8C70' },
  });
  assert.equal(edit.status, 200);
  assert.equal((await call('/api/subjects')).data.subjects[0].name, 'Системы баз данных');
  second = (
    await call('/api/subjects', {
      method: 'POST',
      body: { name: 'Программирование', teacher: 'Преподаватель' },
    })
  ).data.subject;
  foreign = (
    await call('/api/subjects', {
      method: 'POST',
      cookie: bob.cookie,
      body: { name: 'Чужой предмет', teacher: 'Другой преподаватель' },
    })
  ).data.subject;
});
test('creating a task defaults to 23:59 in the profile timezone and stores the correct instant', async () => {
  const response = await call('/api/tasks', {
    method: 'POST',
    body: { ...payload, subject_id: first.id },
  });
  assert.equal(response.status, 201);
  task = response.data.task;
  assert.equal(task.due_time, '23:59');
  assert.equal(task.due_at, '2030-05-10T17:59:00.000Z');
  const persisted = await withUser(pool, alice.id, (client) =>
    client.query('SELECT status,priority FROM tasks WHERE id=$1', [task.id]),
  );
  assert.deepEqual(persisted.rows[0], { status: 'todo', priority: 'normal' });
  assert.equal((await call(`/api/tasks/${task.id}`)).data.task.description, payload.description);
});
test('deleting a subject with tasks is blocked without deleting either record', async () => {
  const response = await call(`/api/subjects/${first.id}`, {
    method: 'DELETE',
    body: { confirm: true },
  });
  assert.equal(response.status, 409);
  assert.match(response.data.message, /есть задания/);
  assert.equal((await call(`/api/tasks/${task.id}`)).status, 200);
});
test('invalid task data is rejected without writing to the database', async () => {
  for (const overrides of [
    { title: ' ' },
    { title: 'x'.repeat(151) },
    { description: 'x'.repeat(3001) },
    { due_date: '2030-02-30' },
    { due_date: '' },
    { due_time: '24:00' },
    { subject_id: 'bad-id' },
  ]) {
    const response = await call('/api/tasks', {
      method: 'POST',
      body: { ...payload, subject_id: first.id, ...overrides },
    });
    assert.equal(response.status, 422);
  }
  assert.equal((await call('/api/tasks?page=0')).status, 422);
});
test('past-deadline check uses database time and past tasks can still be saved', async () => {
  const body = { ...payload, subject_id: first.id, due_date: '2000-01-01', due_time: '00:00' };
  assert.equal(
    (await call('/api/tasks/check-deadline', { method: 'POST', body })).data.is_past,
    true,
  );
  const saved = await call('/api/tasks', { method: 'POST', body });
  assert.equal(saved.status, 201);
  assert.equal(saved.data.task.is_past, true);
  await call(`/api/tasks/${saved.data.task.id}`, { method: 'DELETE', body: { confirm: true } });
});
test('foreign records are hidden and cannot be edited, deleted, selected or moved into', async () => {
  assert.equal((await call('/api/tasks', { cookie: bob.cookie })).data.total, 0);
  assert.equal((await call('/api/subjects', { cookie: bob.cookie })).data.subjects.length, 1);
  for (const method of ['GET', 'PATCH', 'DELETE']) {
    const response = await call(`/api/tasks/${task.id}`, {
      method,
      cookie: bob.cookie,
      body:
        method === 'PATCH'
          ? { ...payload, subject_id: foreign.id }
          : method === 'DELETE'
            ? { confirm: true }
            : undefined,
    });
    assert.equal(response.status, 404);
  }
  assert.equal(
    (
      await call(`/api/subjects/${first.id}`, {
        method: 'DELETE',
        cookie: bob.cookie,
        body: { confirm: true },
      })
    ).status,
    404,
  );
  assert.equal(
    (await call('/api/tasks', { method: 'POST', body: { ...payload, subject_id: foreign.id } }))
      .status,
    422,
  );
  assert.equal(
    (
      await call(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: { ...payload, subject_id: foreign.id },
      })
    ).status,
    422,
  );
  assert.equal((await call('/api/tasks', { cookie: '' })).status, 401);
});
test('FORCE RLS blocks direct SQL access and foreign subject reassignment', async () => {
  assert.equal((await pool.query('SELECT * FROM subjects')).rowCount, 0);
  assert.equal((await pool.query('SELECT * FROM tasks')).rowCount, 0);
  await withUser(pool, bob.id, async (client) => {
    assert.equal((await client.query('SELECT * FROM tasks WHERE id=$1', [task.id])).rowCount, 0);
    assert.equal(
      (await client.query('UPDATE tasks SET title=$1 WHERE id=$2', ['Changed', task.id])).rowCount,
      0,
    );
    assert.equal((await client.query('DELETE FROM subjects WHERE id=$1', [first.id])).rowCount, 0);
  });
  await assert.rejects(
    withUser(pool, alice.id, (client) =>
      client.query('UPDATE tasks SET subject_id=$1 WHERE id=$2', [foreign.id, task.id]),
    ),
    { code: '42501' },
  );
  await assert.rejects(
    withUser(pool, alice.id, (client) =>
      client.query('INSERT INTO subjects (user_id,name,teacher) VALUES ($1,$2,$3)', [
        bob.id,
        'Not mine',
        'Teacher',
      ]),
    ),
    { code: '42501' },
  );
});
test('tasks can be moved to another own subject, edited and read after signing in again', async () => {
  const edited = await call(`/api/tasks/${task.id}`, {
    method: 'PATCH',
    body: { ...payload, subject_id: second.id, title: 'Обновлённая работа', due_time: '08:30' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.task.due_time, '08:30');
  assert.equal(
    (await call(`/api/subjects/${first.id}`, { method: 'DELETE', body: { confirm: true } })).status,
    200,
  );
  await call('/api/auth/logout', { method: 'POST', body: {} });
  const login = await call('/api/auth/login', {
    method: 'POST',
    cookie: '',
    body: { email: alice.email, password: alice.password },
  });
  alice.cookie = login.headers.get('set-cookie').split(';')[0];
  const saved = (await call(`/api/tasks/${task.id}`)).data.task;
  assert.equal(saved.title, 'Обновлённая работа');
  assert.equal(saved.subject_id, second.id);
});
test('changing timezone changes display, not the stored deadline; DST gaps are rejected', async () => {
  await call(`/api/tasks/${task.id}`, {
    method: 'PATCH',
    body: { ...payload, subject_id: second.id, due_time: '00:30' },
  });
  const before = (await call(`/api/tasks/${task.id}`)).data.task;
  await call('/api/profile', {
    method: 'PATCH',
    body: { name: 'Тест', timezone: 'Europe/Moscow' },
  });
  const after = (await call(`/api/tasks/${task.id}`)).data.task;
  assert.equal(after.due_at, before.due_at);
  assert.equal(after.due_date, '2030-05-09');
  assert.equal(after.due_time, '21:30');
  await call('/api/profile', {
    method: 'PATCH',
    body: { name: 'Тест', timezone: 'Europe/Berlin' },
  });
  const gap = await call('/api/tasks/check-deadline', {
    method: 'POST',
    body: { due_date: '2030-03-31', due_time: '02:30' },
  });
  assert.equal(gap.status, 422);
  assert.ok(gap.data.errors.due_time);
  await call('/api/profile', { method: 'PATCH', body: { name: 'Тест', timezone: 'Asia/Bishkek' } });
});
test('task lists are stably sorted and paginated with 20 records per page', async () => {
  await withUser(pool, alice.id, async (client) => {
    for (let i = 1; i <= 21; i++)
      await client.query('INSERT INTO tasks(subject_id,title,due_at) VALUES ($1,$2,$3)', [
        second.id,
        `Пагинация ${i}`,
        `2031-01-${String(i).padStart(2, '0')}T12:00:00Z`,
      ]);
  });
  const a = (await call('/api/tasks?page=1')).data,
    b = (await call('/api/tasks?page=2')).data;
  assert.equal(a.total, 22);
  assert.equal(a.tasks.length, 20);
  assert.equal(b.tasks.length, 2);
  assert.equal(new Set([...a.tasks, ...b.tasks].map((t) => t.id)).size, 22);
  const dates = [...a.tasks, ...b.tasks].map((t) => t.due_at);
  assert.deepEqual(dates, [...dates].sort());
});
test('deleting a task requires explicit confirmation and removes it permanently', async () => {
  assert.equal((await call(`/api/tasks/${task.id}`, { method: 'DELETE', body: {} })).status, 422);
  assert.equal(
    (await call(`/api/tasks/${task.id}`, { method: 'DELETE', body: { confirm: true } })).status,
    200,
  );
  assert.equal((await call(`/api/tasks/${task.id}`)).status, 404);
});
