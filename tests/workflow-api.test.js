import { DEADLINE_FILTERS } from '../server/planner.js';
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { makePool, withUser } from '../server/db.js';

const pool = makePool();
const prefix = `stage60-${randomUUID()}`;
const accounts = [];
let app, server, base, alice, bob, first, second, foreign;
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
    password = 'Stage60-testing9!';
  const response = await call('/auth/register', {
    method: 'POST',
    cookie: '',
    body: { name: 'Этап 60', email, password, confirmPassword: password },
  });
  assert.equal(response.status, 201);
  const account = {
    id: response.data.user.id,
    email,
    password,
    cookie: response.headers.get('set-cookie').split(';')[0],
  };
  accounts.push(account);
  return account;
}
async function create(overrides = {}) {
  const result = await call('/tasks', {
    method: 'POST',
    body: { title: 'Лабораторная', subject_id: first.id, due_date: '2032-05-10', ...overrides },
  });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  return result.data.task;
}
async function seed(overrides = {}) {
  const body = {
    title: 'Задание',
    subject_id: first.id,
    due_at: '2032-01-01T12:00Z',
    status: 'todo',
    priority: 'normal',
    created_at: '2026-01-01T12:00Z',
    ...overrides,
  };
  return withUser(
    pool,
    alice.id,
    async (db) =>
      (
        await db.query(
          'INSERT INTO tasks(subject_id,title,due_at,status,priority,created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
          [body.subject_id, body.title, body.due_at, body.status, body.priority, body.created_at],
        )
      ).rows[0],
  );
}
async function state(id, body, cookie) {
  return call(`/tasks/${id}/state`, { method: 'PATCH', body, ...(cookie ? { cookie } : {}) });
}
async function notify(task, type = 'due_soon', user = alice) {
  return withUser(pool, user.id, (db) =>
    db.query('INSERT INTO notifications(task_id,type,reminder_revision) VALUES ($1,$2,$3)', [
      task.id,
      type,
      task.reminder_revision,
    ]),
  );
}
async function notificationCount(id) {
  return (
    await withUser(pool, alice.id, (db) =>
      db.query('SELECT count(*)::int AS total FROM notifications WHERE task_id=$1', [id]),
    )
  ).rows[0].total;
}
before(async () => {
  app = await createApp({ pool, secret: 'stage60-test-session-secret-more-than-32-characters' });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await register('alice');
  bob = await register('bob');
  first = (
    await call('/subjects', {
      method: 'POST',
      body: { name: 'Базы данных', teacher: 'Преподаватель' },
    })
  ).data.subject;
  second = (
    await call('/subjects', {
      method: 'POST',
      body: { name: 'Математика', teacher: 'Преподаватель' },
    })
  ).data.subject;
  foreign = (
    await call('/subjects', {
      method: 'POST',
      cookie: bob.cookie,
      body: { name: 'Другой предмет', teacher: 'Преподаватель' },
    })
  ).data.subject;
});
beforeEach(async () => {
  await withUser(pool, alice.id, (db) => db.query('DELETE FROM tasks'));
  await call('/profile', { method: 'PATCH', body: { name: 'Этап 60', timezone: 'Asia/Bishkek' } });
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
  app.locals.sessionStore.close();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('new tasks default to todo/normal and the full form accepts every status and priority', async () => {
  const task = await create();
  assert.equal(task.status, 'todo');
  assert.equal(task.priority, 'normal');
  assert.equal(task.completed_at, null);
  for (const status of ['todo', 'in_progress', 'done'])
    for (const priority of ['low', 'normal', 'high']) {
      const row = await create({ status, priority });
      assert.equal(row.status, status);
      assert.equal(row.priority, priority);
      assert.equal(Boolean(row.completed_at), status === 'done');
    }
});
test('all nine state transitions work; completion time is stable and cleared on reopening', async () => {
  for (const from of ['todo', 'in_progress', 'done'])
    for (const to of ['todo', 'in_progress', 'done']) {
      const task = await create({ status: from });
      const result = await state(task.id, { status: to });
      assert.equal(result.status, 200);
      const row = result.data.task;
      assert.equal(row.status, to);
      assert.equal(Boolean(row.completed_at), to === 'done');
      if (from === 'done' && to === 'done') assert.equal(row.completed_at, task.completed_at);
      assert.equal(row.reminder_revision, from === 'done' && to !== 'done' ? 2 : 1);
    }
});
test('completion removes notifications; reopening, deadline changes and deletion update their lifecycle', async () => {
  let task = await create();
  await notify(task);
  await notify(task, 'overdue');
  await assert.rejects(notify(task), { code: '23505' });
  task = (await state(task.id, { status: 'done' })).data.task;
  assert.equal(await notificationCount(task.id), 0);
  task = (await state(task.id, { status: 'in_progress' })).data.task;
  assert.equal(task.completed_at, null);
  assert.equal(task.reminder_revision, 2);
  await notify(task);
  const edited = await call(`/tasks/${task.id}`, {
    method: 'PATCH',
    body: { title: task.title, subject_id: first.id, due_date: '2032-05-12', status: 'todo' },
  });
  task = edited.data.task;
  assert.equal(task.reminder_revision, 3);
  assert.equal(await notificationCount(task.id), 0);
  await notify(task);
  await call(`/tasks/${task.id}`, { method: 'DELETE', body: { confirm: true } });
  assert.equal(await notificationCount(task.id), 0);
});
test('priority-only and legacy full edits preserve status, completion time and deadline revision', async () => {
  const task = await create({ status: 'done' });
  const priority = (await state(task.id, { priority: 'high' })).data.task;
  assert.equal(priority.completed_at, task.completed_at);
  assert.equal(priority.reminder_revision, 1);
  const result = await call(`/tasks/${task.id}`, {
    method: 'PATCH',
    body: {
      title: 'Другое название',
      subject_id: first.id,
      due_date: task.due_date,
      due_time: task.due_time,
    },
  });
  assert.equal(result.data.task.status, 'done');
  assert.equal(result.data.task.priority, 'high');
  assert.equal(result.data.task.completed_at, task.completed_at);
  assert.equal(result.data.task.reminder_revision, 1);
});
test('the database trigger enforces completion and revisions even for direct SQL updates', async () => {
  const task = await create();
  const row = await withUser(
    pool,
    alice.id,
    async (db) =>
      (
        await db.query(
          "UPDATE tasks SET status='done', completed_at='2000-01-01', reminder_revision=90 WHERE id=$1 RETURNING *",
          [task.id],
        )
      ).rows[0],
  );
  assert.notEqual(row.completed_at.toISOString(), '2000-01-01T00:00:00.000Z');
  assert.equal(row.reminder_revision, 1);
  const undone = await withUser(
    pool,
    alice.id,
    async (db) =>
      (
        await db.query(
          "UPDATE tasks SET status='todo',due_at=due_at+interval '1 hour' WHERE id=$1 RETURNING *",
          [task.id],
        )
      ).rows[0],
  );
  assert.equal(undone.completed_at, null);
  assert.equal(undone.reminder_revision, 2);
});
test('invalid states and filter parameters are rejected without changing data', async () => {
  const task = await create();
  for (const body of [
    { status: 'overdue' },
    { priority: 'urgent' },
    { status: null },
    { priority: [] },
    {},
  ])
    assert.equal((await state(task.id, body)).status, 422);
  for (const q of [
    'status=overdue',
    'priority=urgent',
    'subject=bad',
    'deadline=tomorrow',
    'sort=title',
    'page=-1',
    'q=a&q=b',
    'status[todo]=yes',
    `q=${'a'.repeat(151)}`,
  ])
    assert.equal((await call('/tasks?' + q)).status, 422, q);
  assert.equal((await call(`/tasks/${task.id}`)).data.task.status, 'todo');
  await assert.rejects(
    withUser(pool, alice.id, (db) =>
      db.query("UPDATE tasks SET status='overdue' WHERE id=$1", [task.id]),
    ),
    { code: '23514' },
  );
});
test('case-insensitive Cyrillic search combines with subject, status, priority and deadline filters', async () => {
  const due = (await pool.query("SELECT now()+interval '1 hour' AS due")).rows[0].due;
  const match = await seed({
    title: 'Лабораторная ПО SQL',
    due_at: due,
    status: 'in_progress',
    priority: 'high',
  });
  await seed({ title: 'Лабораторная ПО SQL', due_at: due, status: 'todo', priority: 'high' });
  await seed({
    title: 'Лабораторная ПО SQL',
    due_at: due,
    subject_id: second.id,
    status: 'in_progress',
    priority: 'high',
  });
  await seed({ title: 'Лабораторная ПО SQL', due_at: due, status: 'in_progress', priority: 'low' });
  await seed({
    title: 'Лабораторная ПО SQL',
    due_at: '2001-01-01',
    status: 'in_progress',
    priority: 'high',
  });
  const result = await call(
    '/tasks?' +
      new URLSearchParams({
        q: 'лаБОРаторная по sql',
        subject: first.id,
        status: 'in_progress',
        priority: 'high',
        deadline: 'week',
      }),
  );
  assert.equal(result.status, 200);
  assert.deepEqual(
    result.data.tasks.map((t) => t.id),
    [match.id],
  );
  assert.equal(result.data.total, 1);
  assert.equal((await call('/tasks')).data.total, 5);
});
test('search treats percent, underscore, backslash and SQL-looking input as literal title text', async () => {
  const title = '100%_\\ отчёт';
  await seed({ title });
  await seed({ title: '100XYZ отчёт' });
  for (const q of ['%_\\', '100%_'])
    assert.equal((await call('/tasks?' + new URLSearchParams({ q }))).data.total, 1);
  assert.equal((await call('/tasks?' + new URLSearchParams({ q: "' OR 1=1 --" }))).data.total, 0);
});
test('overdue is computed by database time and never includes a done task', async () => {
  const old = await seed({ due_at: '2000-01-01', status: 'todo' });
  await seed({ due_at: '2000-01-01', status: 'done' });
  await seed();
  const rows = (await call('/tasks?deadline=overdue')).data.tasks;
  assert.deepEqual(
    rows.map((t) => t.id),
    [old.id],
  );
  assert.equal(rows[0].is_overdue, true);
  const done = (await call('/tasks?status=done')).data.tasks[0];
  assert.equal(done.is_past, true);
  assert.equal(done.is_overdue, false);
});
test('today uses the current profile timezone including dates on either side of local midnight', async () => {
  for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    assert.equal(
      (await call('/profile', { method: 'PATCH', body: { name: 'Этап 60', timezone: zone } }))
        .status,
      200,
    );
    const bounds = (
      await pool.query("SELECT date_trunc('day',now() AT TIME ZONE $1) AT TIME ZONE $1 AS start", [
        zone,
      ])
    ).rows[0];
    const start = new Date(bounds.start).getTime();
    const inside = await seed({ due_at: new Date(start + 1000) });
    await seed({ due_at: new Date(start - 1000) });
    await seed({ due_at: new Date(start + 86400000 + 1000) });
    const result = (await call('/tasks?deadline=today')).data;
    assert.equal(result.timezone, zone);
    assert.deepEqual(
      result.tasks.map((t) => t.id),
      [inside.id],
    );
    await withUser(pool, alice.id, (db) => db.query('DELETE FROM tasks'));
  }
});
test('next seven days excludes the past and dates beyond the same local time a week later', async () => {
  const now = (await pool.query('SELECT now() AS now')).rows[0].now.getTime();
  const near = await seed({ due_at: new Date(now + 60000) });
  const last = await seed({ due_at: new Date(now + 7 * 86400000 - 60000) });
  await seed({ due_at: new Date(now - 60000) });
  await seed({ due_at: new Date(now + 7 * 86400000 + 60000) });
  const result = (await call('/tasks?deadline=week')).data;
  assert.deepEqual(
    result.tasks.map((t) => t.id),
    [near.id, last.id],
  );
});
test('sorting uses high to low priority, newest creation, and stable deadline ordering', async () => {
  const a = await seed({ priority: 'low', due_at: '2030-01-01', created_at: '2025-01-01' });
  const b = await seed({ priority: 'normal', due_at: '2031-01-01', created_at: '2026-01-01' });
  const c = await seed({ priority: 'high', due_at: '2032-01-01', created_at: '2027-01-01' });
  assert.deepEqual(
    (await call('/tasks')).data.tasks.map((t) => t.id),
    [a.id, b.id, c.id],
  );
  for (const sort of ['priority', 'created'])
    assert.deepEqual(
      (await call('/tasks?sort=' + sort)).data.tasks.map((t) => t.id),
      [c.id, b.id, a.id],
    );
});
test('pagination applies after filtering, has 20 items, and has no duplicate or missing ties', async () => {
  for (let i = 0; i < 43; i++)
    await seed({ title: `Выборка ${i}`, priority: i < 23 ? 'high' : 'low' });
  const a = (await call('/tasks?priority=high')).data,
    b = (await call('/tasks?priority=high&page=2')).data;
  assert.equal(a.total, 23);
  assert.equal(a.tasks.length, 20);
  assert.equal(b.tasks.length, 3);
  assert.equal(new Set([...a.tasks, ...b.tasks].map((t) => t.id)).size, 23);
  const ids = [...a.tasks, ...b.tasks].map((t) => t.id);
  assert.deepEqual(ids, [...ids].sort());
});
test('state edits, filters and notifications cannot expose or modify another student data', async () => {
  const task = await create();
  await notify(task);
  assert.equal((await state(task.id, { status: 'done' }, bob.cookie)).status, 404);
  assert.equal((await call(`/tasks?subject=${first.id}`, { cookie: bob.cookie })).data.total, 0);
  assert.equal((await call(`/tasks?subject=${foreign.id}`)).data.total, 0);
  const direct = await withUser(pool, bob.id, (db) =>
    db.query('UPDATE tasks SET priority=$1 WHERE id=$2 RETURNING id', ['high', task.id]),
  );
  assert.equal(direct.rowCount, 0);
  assert.equal(
    (await withUser(pool, bob.id, (db) => db.query('SELECT * FROM notifications'))).rowCount,
    0,
  );
  await assert.rejects(notify(task, 'overdue', bob), { code: '42501' });
  assert.equal((await pool.query('SELECT * FROM notifications')).rowCount, 0);
});
test('status, priority and completion survive logout and a new authenticated session', async () => {
  const task = await create({ status: 'done', priority: 'high' });
  await call('/auth/logout', { method: 'POST', body: {} });
  const login = await call('/auth/login', {
    method: 'POST',
    cookie: '',
    body: { email: alice.email, password: alice.password },
  });
  alice.cookie = login.headers.get('set-cookie').split(';')[0];
  const saved = (await call(`/tasks/${task.id}`)).data.task;
  assert.equal(saved.status, 'done');
  assert.equal(saved.priority, 'high');
  assert.equal(saved.completed_at, task.completed_at);
});

test('today includes the correct 23-hour and 25-hour days across DST transitions', async () => {
  const predicate = DEADLINE_FILTERS.today.replaceAll('now()', '$1::timestamptz');
  for (const [clock, start, end] of [
    ['2030-03-10T16:00Z', '2030-03-10T05:00Z', '2030-03-11T04:00Z'],
    ['2030-11-03T17:00Z', '2030-11-03T04:00Z', '2030-11-04T05:00Z'],
  ]) {
    for (const [date, expected] of [
      [new Date(Date.parse(start) - 1), false],
      [new Date(start), true],
      [new Date(Date.parse(end) - 1), true],
      [new Date(end), false],
    ]) {
      const result = await pool.query(
        `SELECT (${predicate}) AS included FROM (SELECT $2::timestamptz AS due_at) t CROSS JOIN (SELECT 'America/New_York'::text AS timezone) p`,
        [clock, date],
      );
      assert.equal(result.rows[0].included, expected, date.toISOString());
    }
  }
});
test('seven days end at the same profile-local clock time across 167/169-hour DST weeks', async () => {
  const predicate = DEADLINE_FILTERS.week.replaceAll('now()', '$1::timestamptz');
  for (const [clock, end] of [
    ['2030-03-05T17:00Z', '2030-03-12T16:00Z'],
    ['2030-10-29T16:00Z', '2030-11-05T17:00Z'],
  ]) {
    for (const [date, expected] of [
      [new Date(Date.parse(clock) - 1), false],
      [new Date(clock), true],
      [new Date(end), true],
      [new Date(Date.parse(end) + 1), false],
    ]) {
      const result = await pool.query(
        `SELECT (${predicate}) AS included FROM (SELECT $2::timestamptz AS due_at) t CROSS JOIN (SELECT 'America/New_York'::text AS timezone) p`,
        [clock, date],
      );
      assert.equal(result.rows[0].included, expected, date.toISOString());
    }
  }
});

test('dashboard checks empty state, 50%, 25%, rounding and deletion', async () => {
  const empty = await call('/dashboard');
  assert.equal(empty.status, 200, JSON.stringify(empty.data));
  assert.deepEqual(empty.data, {
    total: 0,
    completed: 0,
    percent: 0,
    upcoming: [],
    overdue: [],
    overdue_total: 0,
    page: 1,
    page_size: 20,
  });
  const firstDone = await seed({ status: 'done' });
  const secondDone = await seed({ status: 'done' });
  await seed({ due_at: '2000-01-01T12:00Z' });
  await seed();
  const { data: half } = await call('/dashboard');
  assert.equal(half.total, 4);
  assert.equal(half.completed, 2);
  assert.equal(half.percent, 50);
  assert.equal(half.upcoming.length, 1);
  assert.equal(half.overdue.length, 1);
  assert.equal((await state(firstDone.id, { status: 'in_progress' })).status, 200);
  assert.equal((await call('/dashboard')).data.percent, 25);
  assert.equal(
    (await call(`/tasks/${firstDone.id}`, { method: 'DELETE', body: { confirm: true } })).status,
    200,
  );
  assert.equal((await call('/dashboard')).data.percent, 33);
  assert.equal(
    (await call(`/tasks/${secondDone.id}`, { method: 'DELETE', body: { confirm: true } })).status,
    200,
  );
  assert.equal((await call('/dashboard')).data.percent, 0);
});

test('dashboard limits the closest deadlines and pages overdue tasks without exposing foreign tasks', async () => {
  const dueDates = ['12', '11', '04', '03', '08', '09', '05'];
  const future = await Promise.all(
    dueDates.map((day) => seed({ due_at: `2032-01-${day}T12:00Z` })),
  );
  await seed({ status: 'done', due_at: '2000-01-01T00:00Z' });
  await withUser(pool, alice.id, (db) =>
    db.query(
      `INSERT INTO tasks (subject_id, title, due_at)
      SELECT $1, 'Просрочено ' || n, timestamptz '2000-02-01T00:00Z' + n * interval '1 hour'
      FROM generate_series(1, 21) n`,
      [first.id],
    ),
  );
  const foreignTask = await call('/tasks', {
    method: 'POST',
    cookie: bob.cookie,
    body: { subject_id: foreign.id, title: 'Чужая запись', due_date: '2032-01-01' },
  });
  assert.equal(foreignTask.status, 201);
  const { data } = await call('/dashboard');
  assert.deepEqual(
    data.upcoming.map((task) => task.id),
    [3, 2, 6, 4, 5].map((i) => future[i].id),
  );
  assert.equal(data.total, 29);
  assert.equal(data.overdue_total, 21);
  assert.equal(data.overdue.length, 20);
  const last = (await call('/dashboard?page=3')).data;
  assert.equal(last.page, 2);
  assert.deepEqual(
    last.overdue.map((task) => task.title),
    ['Просрочено 21'],
  );
  assert.equal((await call('/dashboard', { cookie: '' })).status, 401);
});

test('calendar uses the profile timezone at midnight, returns done tasks and excludes foreign records', async () => {
  const firstTask = await seed({ due_at: '2032-02-28T17:59Z', status: 'done' });
  const leapDayTask = await seed({ due_at: '2032-02-28T18:00Z' });
  const marchTask = await seed({ due_at: '2032-02-29T18:00Z' });
  const foreignTask = await call('/tasks', {
    method: 'POST',
    cookie: bob.cookie,
    body: { subject_id: foreign.id, title: 'Чужая запись', due_date: '2032-02-29' },
  });
  assert.equal(foreignTask.status, 201);
  const bishkek = await call('/calendar?month=2032-02&day=2032-02-29');
  assert.equal(bishkek.status, 200, JSON.stringify(bishkek.data));
  assert.equal(bishkek.data.timezone, 'Asia/Bishkek');
  assert.deepEqual(
    bishkek.data.days.map(({ date, total }) => [date, total]),
    [
      ['2032-02-28', 1],
      ['2032-02-29', 1],
    ],
  );
  assert.deepEqual(
    bishkek.data.tasks.map(({ id }) => id),
    [leapDayTask.id],
  );
  assert.equal(bishkek.data.tasks[0].due_time, '00:00');
  const march = (await call('/calendar?month=2032-03')).data;
  assert.equal(march.day, '2032-03-01');
  assert.deepEqual(
    march.tasks.map(({ id }) => id),
    [marchTask.id],
  );

  assert.equal(
    (await call('/profile', { method: 'PATCH', body: { name: 'Этап 80', timezone: 'UTC' } }))
      .status,
    200,
  );
  const utc = (await call('/calendar?month=2032-02&day=2032-02-28')).data;
  assert.deepEqual(
    utc.days.map(({ date, total }) => [date, total]),
    [
      ['2032-02-28', 2],
      ['2032-02-29', 1],
    ],
  );
  assert.deepEqual(
    utc.tasks.map(({ id }) => id),
    [firstTask.id, leapDayTask.id],
  );
  assert.equal(utc.tasks[0].status, 'done');
  assert.equal(utc.tasks[1].due_at, leapDayTask.due_at.toISOString());
  const today = (await call('/calendar')).data;
  const { rows } = await pool.query(
    "SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS today",
  );
  assert.equal(today.day, rows[0].today);
  assert.equal(today.month, today.day.slice(0, 7));
  assert.equal((await call('/calendar', { cookie: '' })).status, 401);
});

test('calendar validates civil dates and pages days with more than twenty tasks', async () => {
  for (const query of [
    'month=2032-13',
    'month=0000-01',
    'month=2032-2',
    'month=2031-02&day=2031-02-29',
    'month=2032-02&day=2032-03-01',
    'month=2032-02&month=2032-03',
    'page=0',
    'page=1&page=2',
    'user=foreign',
  ])
    assert.equal((await call('/calendar?' + query)).status, 422, query);
  await withUser(pool, alice.id, (db) =>
    db.query(
      `INSERT INTO tasks (subject_id, title, due_at)
      SELECT $1, 'Задание ' || n, timestamptz '2032-02-29T00:00Z' + n * interval '1 minute'
      FROM generate_series(1, 23) n`,
      [first.id],
    ),
  );
  const path = '/calendar?month=2032-02&day=2032-02-29';
  const { data: firstDay } = await call(path);
  assert.equal(firstDay.total, 23);
  assert.equal(firstDay.tasks.length, 20);
  assert.deepEqual(
    firstDay.days[0].previews.map(({ title }) => title),
    ['Задание 1', 'Задание 2'],
  );
  const { data: secondDay } = await call(path + '&page=2');
  assert.deepEqual(
    secondDay.tasks.map(({ title }) => title),
    ['Задание 21', 'Задание 22', 'Задание 23'],
  );
});
