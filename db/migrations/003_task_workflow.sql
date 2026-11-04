BEGIN;

-- Unicode case folding also works when a local cluster was initialized with locale C.
CREATE COLLATION IF NOT EXISTS planner_unicode (provider = icu, locale = 'und', deterministic = true);

-- Lifecycle storage needed at 60%. Generation and the notifications UI belong to a later stage.
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  type varchar(8) NOT NULL CHECK (type IN ('due_soon', 'overdue')),
  reminder_revision integer NOT NULL CHECK (reminder_revision > 0),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, type, reminder_revision)
);
CREATE INDEX IF NOT EXISTS notifications_task_idx ON notifications(task_id);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_notifications ON notifications;
CREATE POLICY own_notifications ON notifications
  USING (EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id))
  WITH CHECK (EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id));

CREATE OR REPLACE FUNCTION planner_task_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.reminder_revision = 1;
    NEW.completed_at = CASE WHEN NEW.status = 'done' THEN now() ELSE NULL END;
  ELSE
    NEW.reminder_revision = OLD.reminder_revision;
    IF NEW.due_at IS DISTINCT FROM OLD.due_at
       OR (OLD.status = 'done' AND NEW.status <> 'done') THEN
      NEW.reminder_revision = OLD.reminder_revision + 1;
      DELETE FROM public.notifications WHERE task_id = OLD.id;
    END IF;
    IF NEW.status = 'done' THEN
      NEW.completed_at = CASE WHEN OLD.status = 'done' THEN coalesce(OLD.completed_at, now()) ELSE now() END;
      DELETE FROM public.notifications WHERE task_id = OLD.id;
    ELSE
      NEW.completed_at = NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tasks_lifecycle ON tasks;
CREATE TRIGGER tasks_lifecycle BEFORE INSERT OR UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION planner_task_lifecycle();

COMMIT;
