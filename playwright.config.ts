import { defineConfig } from '@playwright/test';

const PORT = 3190;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: 'npm start',
    env: { PORT: String(PORT), LOG_LEVEL: 'warn' },
    port: PORT,
    reuseExistingServer: false,
  },
});
