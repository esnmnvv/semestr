import { withUser } from './db.js';
import { checkBody, fail } from './planner-errors.js';
import { validateSubject } from '../src/validation.js';

export const DEFAULT_SUBJECT_COLOR = '#4263EB';
export const SUBJECT_HAS_TASKS =
  'У предмета есть задания. Сначала перенесите их в другой свой предмет или удалите.';

// ФР 02 — предметы: список со счётчиком заданий, создание, изменение и удаление.
// Доступ только к своим строкам обеспечивает политика RLS own_subjects.
export function mountSubjectRoutes(router, pool) {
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
              req.body.color || DEFAULT_SUBJECT_COLOR,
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
        [
          req.body.name.trim(),
          req.body.teacher.trim(),
          req.body.color || DEFAULT_SUBJECT_COLOR,
          req.params.id,
        ],
      );
      if (!result.rowCount) throw fail(404, 'Предмет не найден или недоступен.');
      return result.rows[0];
    });
    res.json({ subject });
  });
  router.delete('/subjects/:id', async (req, res) => {
    // Предмет с заданиями защищён внешним ключом ON DELETE RESTRICT (ошибка 23503 → 409).
    await withUser(pool, req.session.userId, async (client) => {
      const result = await client.query('DELETE FROM subjects WHERE id=$1 RETURNING id', [
        req.params.id,
      ]);
      if (!result.rowCount) throw fail(404, 'Предмет не найден или недоступен.');
    });
    res.json({ ok: true });
  });
}
