import './scripts/load-env.js';
import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const installedBrowser =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  path.join(
    os.homedir(),
    'Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell',
  );
const baseURL = process.env.APP_ORIGIN || 'http://localhost:5173';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    baseURL,
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    ...(existsSync(installedBrowser)
      ? { launchOptions: { executablePath: installedBrowser } }
      : {}),
  },
  webServer: {
    command: 'npm run dev',
    url: `${baseURL}/api/health`,
    reuseExistingServer: true,
    timeout: 30000,
  },
});
