import { Router } from 'express';
import { withUser } from './db.js';
import {
  validateSubject,
  validateTask,
  validateDeadline,
  validateTaskState,
  TASK_STATUSES,
  TASK_PRIORITIES,
  isUuid,
} from '../src/validation.js';

const PAGE_SIZE = 20;
const overdueCondition = "t.due_at < now() AND t.status <> 'done'";
const taskFields = `t.id, t.subject_id, t.title, t.description, t.due_at, t.created_at,
  t.updated_at, t.status, t.priority, t.completed_at, t.reminder_revision, s.name AS subject_name, s.teacher, s.color AS subject_color,
  to_char(t.due_at AT TIME ZONE p.timezone, 'YYYY-MM-DD') AS due_date,
  to_char(t.due_at AT TIME ZONE p.timezone, 'HH24:MI') AS due_time,
  p.timezone, (t.due_at < now()) AS is_past,
  (${overdueCondition}) AS is_overdue`;
const taskJoin = `FROM tasks t JOIN subjects s ON s.id = t.subject_id
  JOIN profiles p ON p.id = s.user_id`;
const deadlineOrder = 't.due_at ASC, t.id ASC';

export const DEADLINE_FILTERS = {
  today: `(t.due_at AT TIME ZONE p.timezone)::date = (now() AT TIME ZONE p.timezone)::date`,
  week: `t.due_at >= now() AND t.due_at <= ((now() AT TIME ZONE p.timezone) + interval '7 days') AT TIME ZONE p.timezone`,
  overdue: overdueCondition,
};

function fail(status, message, errors) {
  return Object.assign(new Error(message), { plannerStatus: status, errors });
}
function checkBody(body, validate) {
  const errors = validate(body || {});
  if (Object.keys(errors).length) throw fail(422, 'Проверьте заполненные поля.', errors);
}
async function deadline(client, body, userId) {
  const profile = (await client.query('SELECT timezone FROM profiles WHERE id = $1', [userId]))
    .rows[0];
  if (!profile) throw fail(401, 'Войдите в аккаунт ещё раз.');
  if (body.timezone && body.timezone !== profile.timezone)
    throw fail(409, 'Часовой пояс профиля изменился. Откройте форму заново и проверьте срок.');
  const time = body.due_time || '23:59';
  const { rows } = await client.query(
    `SELECT due_at, due_at < now() AS is_past,
    to_char(due_at AT TIME ZONE $3, 'YYYY-MM-DD HH24:MI') AS local_time
    FROM (SELECT ($1::date + $2::time) AT TIME ZONE $3 AS due_at) d`,
    [body.due_date, time, profile.timezone],
  );
  if (rows[0].local_time !== `${body.due_date} ${time}`)
    throw fail(422, 'Проверьте время сдачи.', {
      due_time: 'Это время пропущено при переходе на летнее время. Выберите другое.',
    });
  return { due_at: rows[0].due_at, is_past: rows[0].is_past, timezone: profile.timezone };
}
async function ownSubject(client, subjectId) {
  const result = await client.query('SELECT id FROM subjects WHERE id = $1 FOR KEY SHARE', [
    subjectId,
  ]);
  if (!result.rowCount)
    throw fail(422, 'Выберите свой предмет.', {
      subject_id: 'Предмет недоступен или уже удалён. Выберите другой.',
    });
}
async function getTask(client, id) {
  const result = await client.query(`SELECT ${taskFields} ${taskJoin} WHERE t.id = $1`, [id]);
  if (!result.rowCount) throw fail(404, 'Задание не найдено или недоступно.');
  return result.rows[0];
}

function readPage(query, allowed) {
  const page = query.page === undefined ? 1 : Number(query.page);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > 100000 ||
    Object.keys(query).some((key) => !allowed.includes(key)) ||
    Object.values(query).some((value) => typeof value !== 'string')
  )
    throw fail(422, 'Проверьте параметры поиска и номер страницы.');
  return page;
}

async function tasksByDeadline(client, where, params, limit, offset = 0) {
  const { rows } = await client.query(
    `SELECT ${taskFields} ${taskJoin} WHERE ${where}
    ORDER BY ${deadlineOrder} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return rows;
}

export function plannerRouter(pool, requireUser) {
  const router = Router();
  router.use(requireUser);
  router.param('id', (req, _res, next, id) => {
    if (!isUuid(id)) return next(fail(404, 'Запись не найдена.'));
    next();
  });
  router.get('/calendar', async (req, res) => {
    const requestedPage = readPage(req.query, ['month', 'day', 'page']);
    const { month, day } = req.query;
    if (
      (month !== undefined && validateDeadline({ due_date: `${month}-01` }).due_date) ||
      (day !== undefined &&
        (validateDeadline({ due_date: day }).due_date || day.slice(0, 7) !== month))
    )
      throw fail(422, 'Выберите существующий месяц и день в этом месяце.');

    const data = await withUser(
      pool,
      req.session.userId,
      async (client) => {
        const profile = (
          await client.query(
            `SELECT timezone, to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today
            FROM profiles WHERE id = $1`,
            [req.session.userId],
          )
        ).rows[0];
        if (!profile) throw fail(401, 'Войдите в аккаунт ещё раз.');
        const { today, timezone } = profile;
        const selectedMonth = month ?? today.slice(0, 7);
        const selectedDay =
          day ?? (today.startsWith(selectedMonth) ? today : `${selectedMonth}-01`);
        const localDate = '(t.due_at AT TIME ZONE $2)::date';
        const { rows: days } = await client.query(
          `WITH month_tasks AS (
            SELECT t.id, t.title, ${localDate} AS local_date,
              row_number() OVER (PARTITION BY ${localDate} ORDER BY ${deadlineOrder}) AS position
            ${taskJoin}
            WHERE ${localDate} >= $1::date AND ${localDate} < $1::date + interval '1 month'
          )
          SELECT to_char(local_date, 'YYYY-MM-DD') AS date, count(*)::int AS total,
            json_agg(json_build_object('id', id, 'title', title) ORDER BY position)
              FILTER (WHERE position <= 2) AS previews
          FROM month_tasks GROUP BY local_date ORDER BY local_date`,
          [`${selectedMonth}-01`, timezone],
        );
        const total = days.find((item) => item.date === selectedDay)?.total ?? 0;
        const page = Math.min(requestedPage, Math.ceil(total / PAGE_SIZE) || 1);
        const tasks = total
          ? await tasksByDeadline(
              client,
              `${localDate} = $1::date`,
              [selectedDay, timezone],
              PAGE_SIZE,
              (page - 1) * PAGE_SIZE,
            )
          : [];
        return {
          month: selectedMonth,
          day: selectedDay,
          today,
          timezone,
          days,
          tasks,
          total,
          page,
          page_size: PAGE_SIZE,
        };
      },
      { readOnlySnapshot: true },
    );
    res.json(data);
  });
  router.get('/subjects', async (req, res) => {
    const subjects = await withUser(
      pool,
      req.session.userId,
      async (client) =>
        (
          await client.query(`
      SELECT s.*, count(t.id)::int AS task_count FROM subjects s
      LEFT JOIN tasks t ON t.subject_id = s.id GROUP BY s.id ORDER BY s.created_at, s.id`)
        ).rows,
    );
    res.json({ subjects });
  });
  router.post('/subjects', async (req, res) => {
    checkBody(req.body, validateSubject);
    const subject = await withUser(
      pool,
      req.session.userId,
      async (client) =>
        (
          await client.query(
            'INSERT INTO subjects (user_id,name,teacher,color) VALUES ($1,$2,$3,$4) RETURNING *',
            [
              req.session.userId,
              req.body.name.trim(),
              req.body.teacher.trim(),
              req.body.color || '#4263EB',
            ],
          )
        ).rows[0],
    );
    res.status(201).json({ subject: { ...subject, task_count: 0 } });
  });
  router.patch('/subjects/:id', async (req, res) => {
    checkBody(req.body, validateSubject);
    const subject = await withUser(pool, req.session.userId, async (client) => {
      const result = await client.query(
        'UPDATE subjects SET name=$1, teacher=$2, color=$3 WHERE id=$4 RETURNING *',
        [req.body.name.trim(), req.body.teacher.trim(), req.body.color || '#4263EB', req.params.id],
      );
      if (!result.rowCount) throw fail(404, 'Предмет не найден или недоступен.');
      return result.rows[0];
    });
    res.json({ subject });
  });
  router.delete('/subjects/:id', async (req, res) => {
    await withUser(pool, req.session.userId, async (client) => {
      const result = await client.query('DELETE FROM subjects WHERE id=$1 RETURNING id', [
        req.params.id,
      ]);
      if (!result.rowCount) throw fail(404, 'Предмет не найден или недоступен.');
    });
    res.json({ ok: true });
  });
  router.post('/tasks/check-deadline', async (req, res) => {
    checkBody(req.body, validateDeadline);
    res.json(
      await withUser(pool, req.session.userId, (client) =>
        deadline(client, req.body, req.session.userId),
      ),
    );
  });
  router.get('/tasks', async (req, res) => {
    const query = req.query;
    const page = readPage(query, [
      'page',
      'q',
      'subject',
      'status',
      'priority',
      'deadline',
      'sort',
    ]);
    const q = (query.q || '').trim();
    if (
      [...q].length > 150 ||
      (query.subject && !isUuid(query.subject)) ||
      (query.status && !TASK_STATUSES.some((s) => s.value === query.status)) ||
      (query.priority && !TASK_PRIORITIES.some((p) => p.value === query.priority)) ||
      (query.deadline && !['today', 'week', 'overdue'].includes(query.deadline)) ||
      (query.sort && !['due', 'priority', 'created'].includes(query.sort))
    )
      throw fail(422, 'Проверьте параметры поиска и фильтров.');
    const result = await withUser(pool, req.session.userId, async (client) => {
      const params = [];
      const conditions = [];
      const parameter = (value) => {
        params.push(value);
        return '$' + params.length;
      };
      // Treat %, _ and backslash as literal search characters, not LIKE wildcards.
      if (q)
        conditions.push(
          `t.title COLLATE planner_unicode ILIKE ${parameter('%' + q.replace(/[\\%_]/g, '\\$&') + '%')}`,
        );
      if (query.subject) conditions.push(`t.subject_id = ${parameter(query.subject)}`);
      if (query.status) conditions.push(`t.status = ${parameter(query.status)}`);
      if (query.priority) conditions.push(`t.priority = ${parameter(query.priority)}`);
      if (query.deadline) conditions.push(DEADLINE_FILTERS[query.deadline]);
      const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
      const order = {
        due: deadlineOrder,
        priority:
          "CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.due_at ASC, t.id ASC",
        created: 't.created_at DESC, t.id ASC',
      }[query.sort || 'due'];
      const total = (
        await client.query(`SELECT count(*)::int AS count ${taskJoin} ${where}`, params)
      ).rows[0].count;
      const tasks = (
        await client.query(
          `SELECT ${taskFields} ${taskJoin} ${where}
        ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET $${params.length + 1}`,
          [...params, (page - 1) * PAGE_SIZE],
        )
      ).rows;
      const profile = (
        await client.query('SELECT timezone FROM profiles WHERE id=$1', [req.session.userId])
      ).rows[0];
      return { tasks, total, page, page_size: PAGE_SIZE, timezone: profile.timezone };
    });
    res.json(result);
  });
  router.get('/tasks/:id', async (req, res) => {
    res.json({
      task: await withUser(pool, req.session.userId, (client) => getTask(client, req.params.id)),
    });
  });
  router.post('/tasks', async (req, res) => {
    checkBody(req.body, validateTask);
    const task = await withUser(pool, req.session.userId, async (client) => {
      await ownSubject(client, req.body.subject_id);
      const due = await deadline(client, req.body, req.session.userId);
      const { rows } = await client.query(
        'INSERT INTO tasks (subject_id,title,description,due_at,status,priority) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [
          req.body.subject_id,
          req.body.title.trim(),
          req.body.description || '',
          due.due_at,
          req.body.status ?? 'todo',
          req.body.priority ?? 'normal',
        ],
      );
      return getTask(client, rows[0].id);
    });
    res.status(201).json({ task });
  });
  router.patch('/tasks/:id', async (req, res) => {
    checkBody(req.body, validateTask);
    const task = await withUser(pool, req.session.userId, async (client) => {
      await client.query('SELECT id FROM tasks WHERE id=$1 FOR UPDATE', [req.params.id]);
      const previous = await getTask(client, req.params.id);
      await ownSubject(client, req.body.subject_id);
      const due = await deadline(client, req.body, req.session.userId);
      // An unchanged local deadline keeps the original instant, including a DST overlap.
      const dueAt =
        previous.due_date === req.body.due_date &&
        previous.due_time === (req.body.due_time || '23:59')
          ? previous.due_at
          : due.due_at;
      const result = await client.query(
        'UPDATE tasks SET subject_id=$1,title=$2,description=$3,due_at=$4,status=$6,priority=$7 WHERE id=$5 RETURNING id',
        [
          req.body.subject_id,
          req.body.title.trim(),
          req.body.description || '',
          dueAt,
          req.params.id,
          req.body.status ?? previous.status,
          req.body.priority ?? previous.priority,
        ],
      );
      if (!result.rowCount) throw fail(404, 'Задание уже удалено.');
      return getTask(client, req.params.id);
    });
    res.json({ task });
  });
  router.patch('/tasks/:id/state', async (req, res) => {
    checkBody(req.body, validateTaskState);
    if (req.body?.status === undefined && req.body?.priority === undefined)
      throw fail(422, 'Выберите статус или приоритет.');
    const task = await withUser(pool, req.session.userId, async (client) => {
      const result = await client.query(
        'UPDATE tasks SET status=coalesce($1,status),priority=coalesce($2,priority) WHERE id=$3 RETURNING id',
        [req.body.status ?? null, req.body.priority ?? null, req.params.id],
      );
      if (!result.rowCount) throw fail(404, 'Задание не найдено или недоступно.');
      return getTask(client, req.params.id);
    });
    res.json({ task });
  });
  router.delete('/tasks/:id', async (req, res) => {
    if (req.body?.confirm !== true) throw fail(422, 'Подтвердите удаление задания.');
    await withUser(pool, req.session.userId, async (client) => {
      const result = await client.query('DELETE FROM tasks WHERE id=$1 RETURNING id', [
        req.params.id,
      ]);
      if (!result.rowCount) throw fail(404, 'Задание не найдено или уже удалено.');
    });
    res.json({ ok: true });
  });
  router.use((error, _req, res, next) => {
    if (error.plannerStatus)
      return res.status(error.plannerStatus).json({ message: error.message, errors: error.errors });
    if (['23503', '23001'].includes(error.code))
      return res.status(409).json({
        message:
          'У предмета есть задания. Сначала перенесите их в другой свой предмет или удалите.',
      });
    if (error.code === '42501') return res.status(403).json({ message: 'Эта запись недоступна.' });
    if (['23514', '22001', '22007', '22008'].includes(error.code))
      return res.status(422).json({ message: 'Проверьте длину текста, дату и обязательные поля.' });
    next(error);
  });
  return router;
}
