import { Router } from 'express';
import { withUser } from './db.js';
import { getTask, mountTaskRoutes, taskFields, taskJoin } from './task-routes.js';
import { checkBody, fail } from './planner-errors.js';
import {
  validateSubject,
  validateTaskState,
  TASK_STATUSES,
  TASK_PRIORITIES,
  isUuid,
} from '../src/validation.js';

export const DEADLINE_FILTERS = {
  today: `(t.due_at AT TIME ZONE p.timezone)::date = (now() AT TIME ZONE p.timezone)::date`,
  week: `t.due_at >= now() AND t.due_at <= ((now() AT TIME ZONE p.timezone) + interval '7 days') AT TIME ZONE p.timezone`,
  overdue: `t.due_at < now() AND t.status <> 'done'`,
};

export function plannerRouter(pool, requireUser) {
  const router = Router();
  router.use(requireUser);
  router.param('id', (req, _res, next, id) => {
    if (!isUuid(id)) return next(fail(404, 'Запись не найдена.'));
    next();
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
  router.get('/tasks', async (req, res) => {
    const query = req.query;
    const page = query.page === undefined ? 1 : Number(query.page);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      Object.keys(query).some(
        (key) => !['page', 'q', 'subject', 'status', 'priority', 'deadline', 'sort'].includes(key),
      ) ||
      Object.values(query).some((value) => typeof value !== 'string')
    )
      throw fail(422, 'Проверьте параметры поиска и номер страницы.');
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
        due: 't.due_at ASC, t.id ASC',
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
        ORDER BY ${order} LIMIT 20 OFFSET $${params.length + 1}`,
          [...params, (page - 1) * 20],
        )
      ).rows;
      const profile = (
        await client.query('SELECT timezone FROM profiles WHERE id=$1', [req.session.userId])
      ).rows[0];
      return { tasks, total, page, page_size: 20, timezone: profile.timezone };
    });
    res.json(result);
  });
  mountTaskRoutes(router, pool);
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
