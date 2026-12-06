import { defineConfig } from '@playwright/test';
import { targetUrl } from './target.mjs';

export default defineConfig({
    testDir: '.',
    testMatch: 'browser.spec.mjs',
    timeout: 45000,
    retries: process.env.CI ? 1 : 0,
    workers: 4,
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    reporter: process.env.CI ? [['github'], ['list']] : 'list',
    use: { baseURL: targetUrl(), browserName: 'chromium' }
});
