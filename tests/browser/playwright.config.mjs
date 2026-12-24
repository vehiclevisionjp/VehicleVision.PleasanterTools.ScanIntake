import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  outputDir: '../../artifacts/playwright',
  use: { browserName: 'chromium' }
});
