import { withUser } from './db.js';
import { fail } from './planner-errors.js';
import { taskFields, taskJoin, deadlineOrder, overdueCondition, PAGE_SIZE } from './task-routes.js';
import { isUuid, TASK_PRIORITIES, TASK_STATUSES } from '../src/validation.js';

export const DEADLINE_FILTERS = {
  today: `(t.due_at AT TIME ZONE p.timezone)::date = (now() AT TIME ZONE p.timezone)::date`,
  week: `t.due_at >= now() AND t.due_at <= ((now() AT TIME ZONE p.timezone) + interval '7 days') AT TIME ZONE p.timezone`,
  overdue: overdueCondition,
};

export function readPage(query, allowed) {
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

export function mountTaskSearch(router, pool) {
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
}
