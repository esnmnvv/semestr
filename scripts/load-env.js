import { existsSync } from 'node:fs';

// Keep the laptop's existing pgAdmin connection; do not write or replace credentials.
const file =
  process.env.SEMESTER_ENV_FILE || (existsSync('.env.pgadmin') ? '.env.pgadmin' : '.env');
if (existsSync(file)) process.loadEnvFile(file);
else if (process.env.SEMESTER_ENV_FILE) throw new Error('Указанный файл настроек не найден.');
