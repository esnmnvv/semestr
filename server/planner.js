import { Router } from 'express';
import { withUser } from './db.js';
import { getTask, mountTaskRoutes } from './task-routes.js';
import { mountTaskSearch } from './task-search.js';
import { checkBody, fail } from './planner-errors.js';
import { validateSubject, validateTaskState, isUuid } from '../src/validation.js';

export { DEADLINE_FILTERS } from './task-search.js';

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
  mountTaskSearch(router, pool);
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
