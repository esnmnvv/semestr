import { Router } from 'express';
import { withUser } from './db.js';
import { validateSubject, validateTask, validateDeadline, isUuid } from '../src/validation.js';

const taskFields = `t.id, t.subject_id, t.title, t.description, t.due_at, t.created_at,
  t.updated_at, s.name AS subject_name, s.teacher, s.color AS subject_color,
  to_char(t.due_at AT TIME ZONE p.timezone, 'YYYY-MM-DD') AS due_date,
  to_char(t.due_at AT TIME ZONE p.timezone, 'HH24:MI') AS due_time,
  p.timezone, (t.due_at < now()) AS is_past`;
const taskJoin = `FROM tasks t JOIN subjects s ON s.id = t.subject_id
  JOIN profiles p ON p.id = s.user_id`;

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
  router.post('/tasks/check-deadline', async (req, res) => {
    checkBody(req.body, validateDeadline);
    res.json(
      await withUser(pool, req.session.userId, (client) =>
        deadline(client, req.body, req.session.userId),
      ),
    );
  });
  router.get('/tasks', async (req, res) => {
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isInteger(page) || page < 1 || page > 100000)
      throw fail(422, 'Некорректный номер страницы.');
    const result = await withUser(pool, req.session.userId, async (client) => {
      const total = (await client.query('SELECT count(*)::int AS count FROM tasks')).rows[0].count;
      const tasks = (
        await client.query(
          `SELECT ${taskFields} ${taskJoin}
        ORDER BY t.due_at, t.id LIMIT 20 OFFSET $1`,
          [(page - 1) * 20],
        )
      ).rows;
      return { tasks, total, page, page_size: 20 };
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
        'INSERT INTO tasks (subject_id,title,description,due_at) VALUES ($1,$2,$3,$4) RETURNING id',
        [req.body.subject_id, req.body.title.trim(), req.body.description || '', due.due_at],
      );
      return getTask(client, rows[0].id);
    });
    res.status(201).json({ task });
  });
  router.patch('/tasks/:id', async (req, res) => {
    checkBody(req.body, validateTask);
    const task = await withUser(pool, req.session.userId, async (client) => {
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
        'UPDATE tasks SET subject_id=$1,title=$2,description=$3,due_at=$4 WHERE id=$5 RETURNING id',
        [
          req.body.subject_id,
          req.body.title.trim(),
          req.body.description || '',
          dueAt,
          req.params.id,
        ],
      );
      if (!result.rowCount) throw fail(404, 'Задание уже удалено.');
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
      return res
        .status(409)
        .json({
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
