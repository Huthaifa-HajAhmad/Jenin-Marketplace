import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/mobile',
  outputDir: './dist/mobile-results',
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  use: { hasTouch: true, locale: 'ar-PS', viewport: { width: 360, height: 800 } },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', isMobile: true } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit', isMobile: true } },
  ],
});
