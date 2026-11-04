BEGIN;

CREATE TABLE IF NOT EXISTS subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name varchar(100) NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100 AND name = btrim(name)),
  teacher varchar(150) NOT NULL CHECK (char_length(btrim(teacher)) BETWEEN 1 AND 150 AND teacher = btrim(teacher)),
  color varchar(7) NOT NULL DEFAULT '#4263EB' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subjects_user_id_idx ON subjects(user_id);

CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  title varchar(150) NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 150 AND title = btrim(title)),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 3000),
  due_at timestamptz NOT NULL CHECK (isfinite(due_at)),
  status varchar(16) NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','done')),
  priority varchar(8) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  reminder_revision integer NOT NULL DEFAULT 1 CHECK (reminder_revision > 0),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_subject_status_due_idx ON tasks(subject_id,status,due_at);
CREATE INDEX IF NOT EXISTS tasks_status_due_idx ON tasks(status,due_at);

CREATE OR REPLACE FUNCTION planner_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS subjects_touch ON subjects;
CREATE TRIGGER subjects_touch BEFORE UPDATE ON subjects
FOR EACH ROW EXECUTE FUNCTION planner_touch_updated_at();
DROP TRIGGER IF EXISTS tasks_touch ON tasks;
CREATE TRIGGER tasks_touch BEFORE UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION planner_touch_updated_at();

ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_subjects ON subjects;
CREATE POLICY own_subjects ON subjects
  USING (user_id::text = current_setting('app.user_id', true))
  WITH CHECK (user_id::text = current_setting('app.user_id', true));

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_tasks ON tasks;
CREATE POLICY own_tasks ON tasks
  USING (EXISTS (SELECT 1 FROM subjects s WHERE s.id = subject_id AND s.user_id::text = current_setting('app.user_id', true)))
  WITH CHECK (EXISTS (SELECT 1 FROM subjects s WHERE s.id = subject_id AND s.user_id::text = current_setting('app.user_id', true)));

COMMIT;
