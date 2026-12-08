import { withUser } from './db.js';
import { checkBody, fail } from './planner-errors.js';
import { validateDeadline, validateTask } from '../src/validation.js';

export const PAGE_SIZE = 20;
export const overdueCondition = "t.due_at < now() AND t.status <> 'done'";
export const taskFields = `t.id, t.subject_id, t.title, t.description, t.due_at, t.created_at,
  t.updated_at, t.status, t.priority, t.completed_at, t.reminder_revision, s.name AS subject_name, s.teacher, s.color AS subject_color,
  to_char(t.due_at AT TIME ZONE p.timezone, 'YYYY-MM-DD') AS due_date,
  to_char(t.due_at AT TIME ZONE p.timezone, 'HH24:MI') AS due_time,
  p.timezone, (t.due_at < now()) AS is_past,
  (${overdueCondition}) AS is_overdue`;
export const taskJoin = `FROM tasks t JOIN subjects s ON s.id = t.subject_id
  JOIN profiles p ON p.id = s.user_id`;
export const deadlineOrder = 't.due_at ASC, t.id ASC';

export async function tasksByDeadline(client, where, params, limit, offset = 0) {
  const { rows } = await client.query(
    `SELECT ${taskFields} ${taskJoin} WHERE ${where}
    ORDER BY ${deadlineOrder} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return rows;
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
export async function getTask(client, id) {
  const result = await client.query(`SELECT ${taskFields} ${taskJoin} WHERE t.id = $1`, [id]);
  if (!result.rowCount) throw fail(404, 'Задание не найдено или недоступно.');
  return result.rows[0];
}

export function mountTaskRoutes(router, pool) {
  router.post('/tasks/check-deadline', async (req, res) => {
    checkBody(req.body, validateDeadline);
    res.json(
      await withUser(pool, req.session.userId, (client) =>
        deadline(client, req.body, req.session.userId),
      ),
    );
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
}
