import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 90000,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.UI_URL || 'http://localhost:5173',
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
})
