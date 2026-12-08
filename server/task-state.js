import { withUser } from './db.js';
import { getTask } from './task-routes.js';
import { checkBody, fail } from './planner-errors.js';
import { validateTaskState } from '../src/validation.js';

// ФР 04 — статусы и приоритеты. Быстрое изменение меняет только статус или приоритет.
// Время завершения и очистку уведомлений выполняет триггер tasks_lifecycle (миграция 003).
export function mountTaskState(router, pool) {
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
}
