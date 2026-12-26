import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: 'cinematic.spec.ts',
  workers: 1,
  outputDir: '../out/cinematic-test',
  use: { channel: process.env.BROWSER_CHANNEL ?? 'chrome' },
});
