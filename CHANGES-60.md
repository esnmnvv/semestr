# Изменения 40% → 60%

Полная версия проекта, основанная на присланном архиве 40%. Исходный архив не изменён.

Изменены:

- `.env.example`
- `README.md`
- `docs/design.md`
- `package-lock.json`
- `package.json`
- `playwright.config.js`
- `server/planner.js`
- `src/planner-views.js`
- `src/planner.css`
- `src/planner.js`
- `src/validation.js`
- `src/views.js`
- `tests/browser/planner.spec.js`
- `tests/browser/planner40.spec.js`

Добавлены:

- `UPGRADE-60.md`
- `db/migrations/003_task_workflow.sql`
- `docs/screenshots/filters-desktop-60.png`
- `docs/screenshots/task-detail-mobile-60.png`
- `docs/screenshots/task-form-mobile-60.png`
- `docs/screenshots/tasks-mobile-60.png`
- `docs/testing-stage60.md`
- `scripts/load-env.js`
- `tests/browser/planner60.spec.js`
- `tests/task-options.test.js`
- `tests/workflow-api.test.js`

Архив не содержит .env, .env.pgadmin, .local, пароли, пользовательские данные, резервные копии и node_modules. Перенесите свой файл настроек по UPGRADE-60.md. Версии установленных библиотек и их integrity в lockfile сохранены.
