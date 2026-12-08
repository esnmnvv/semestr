import { withUser } from './db.js';
import { overdueCondition, PAGE_SIZE, taskJoin, tasksByDeadline } from './task-routes.js';
import { readPage } from './task-search.js';

// ФР 06 — главная страница. Счётчики и списки читаются из одного снимка данных
// (REPEATABLE READ READ ONLY). Процент: готовые / все × 100 с округлением, при 0 заданий — 0%.
export function mountDashboard(router, pool) {
  router.get('/dashboard', async (req, res) => {
    const requestedPage = readPage(req.query, ['page']);
    const data = await withUser(
      pool,
      req.session.userId,
      async (client) => {
        const {
          rows: [{ total, completed, overdue_total }],
        } = await client.query(`
          SELECT count(*)::int AS total, count(*) FILTER (WHERE t.status = 'done')::int AS completed,
            count(*) FILTER (WHERE ${overdueCondition})::int AS overdue_total
          ${taskJoin}`);
        const page = Math.min(requestedPage, Math.ceil(overdue_total / PAGE_SIZE) || 1);
        const upcoming = await tasksByDeadline(
          client,
          "t.due_at >= now() AND t.status <> 'done'",
          [],
          5,
        );
        const overdue = overdue_total
          ? await tasksByDeadline(client, overdueCondition, [], PAGE_SIZE, (page - 1) * PAGE_SIZE)
          : [];
        return {
          total,
          completed,
          percent: total ? Math.round((completed / total) * 100) : 0,
          upcoming,
          overdue,
          overdue_total,
          page,
          page_size: PAGE_SIZE,
        };
      },
      { readOnlySnapshot: true },
    );
    res.json(data);
  });
}
