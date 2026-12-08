import { withUser } from './db.js';
import { fail } from './planner-errors.js';
import { PAGE_SIZE } from './task-routes.js';
import { readPage } from './task-search.js';

// Тип уведомления: срок уже прошёл — overdue, до срока не больше суток — due_soon.
const reminderType = "CASE WHEN t.due_at < now() THEN 'overdue' ELSE 'due_soon' END";

// АЛГ 03. Для каждой версии срока (reminder_revision) создаётся не больше одного напоминания
// каждого типа. ON CONFLICT защищает от дублей, если проверку одновременно запустили
// несколько вкладок. RLS пропускает только задания текущего студента.
export async function createDueReminders(client) {
  const { rowCount } = await client.query(`
    INSERT INTO notifications (task_id, type, reminder_revision)
    SELECT t.id, ${reminderType}, t.reminder_revision
    FROM tasks t
    WHERE t.status <> 'done' AND t.due_at <= now() + interval '24 hours'
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.task_id = t.id AND n.reminder_revision = t.reminder_revision
          AND n.type = ${reminderType}
      )
    ON CONFLICT (task_id, type, reminder_revision) DO NOTHING`);
  return rowCount;
}

export async function countUnread(client) {
  const { rows } = await client.query(
    'SELECT count(*)::int AS unread FROM notifications WHERE NOT is_read',
  );
  return rows[0].unread;
}

export function mountNotifications(router, pool) {
  router.post('/notifications/check', async (req, res) => {
    res.json(
      await withUser(pool, req.session.userId, async (client) => ({
        created: await createDueReminders(client),
        unread: await countUnread(client),
      })),
    );
  });
  router.get('/notifications', async (req, res) => {
    const requestedPage = readPage(req.query, ['page']);
    const data = await withUser(
      pool,
      req.session.userId,
      async (client) => {
        const {
          rows: [{ total, unread }],
        } = await client.query(
          'SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT is_read)::int AS unread FROM notifications',
        );
        const page = Math.min(requestedPage, Math.ceil(total / PAGE_SIZE) || 1);
        const { rows: notifications } = await client.query(
          `SELECT n.id, n.type, n.is_read, n.created_at, t.id AS task_id, t.title, t.due_at,
            s.name AS subject_name, s.color AS subject_color, p.timezone,
            to_char(t.due_at AT TIME ZONE p.timezone, 'YYYY-MM-DD') AS due_date,
            to_char(t.due_at AT TIME ZONE p.timezone, 'HH24:MI') AS due_time
          FROM notifications n JOIN tasks t ON t.id = n.task_id
          JOIN subjects s ON s.id = t.subject_id JOIN profiles p ON p.id = s.user_id
          ORDER BY n.is_read, n.created_at DESC, t.due_at, n.id
          LIMIT $1 OFFSET $2`,
          [PAGE_SIZE, (page - 1) * PAGE_SIZE],
        );
        return { notifications, total, unread, page, page_size: PAGE_SIZE };
      },
      { readOnlySnapshot: true },
    );
    res.json(data);
  });
  router.patch('/notifications/:id/read', async (req, res) => {
    res.json(
      await withUser(pool, req.session.userId, async (client) => {
        const result = await client.query(
          'UPDATE notifications SET is_read = true WHERE id = $1 RETURNING id, task_id',
          [req.params.id],
        );
        if (!result.rowCount) throw fail(404, 'Уведомление не найдено или уже удалено.');
        return { notification: result.rows[0], unread: await countUnread(client) };
      }),
    );
  });
}
