import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['{server,shared,games}/**/*.test.ts'] },
});
