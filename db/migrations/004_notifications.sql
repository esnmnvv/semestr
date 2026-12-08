BEGIN;

-- ФР 08 — напоминания. Таблица notifications создана в 003; здесь — индекс для счётчика
-- непрочитанных и списка раздела «Уведомления».
CREATE INDEX IF NOT EXISTS notifications_task_read_idx ON notifications(task_id, is_read);

COMMIT;
