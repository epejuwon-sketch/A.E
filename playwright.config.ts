import { defineConfig } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run start',
        url: baseURL,
        reuseExistingServer: true,
        timeout: 120_000,
        env: {
          SESSION_SECRET: 'e2e-only-session-signing-secret-32-characters',
          APP_URL: baseURL,
          // In-memory storage keeps parallel workers isolated from developer data.
          A_E_DATABASE_PATH: ':memory:',
          A_E_WORKSPACES_ROOT: '/tmp/ae-e2e-workspaces',
          A_E_PREVIEW_ROOT: '/tmp/ae-e2e-previews',
          A_E_PREVIEW_PROVIDER: 'docker',
          A_E_PREVIEW_MAX_ACTIVE_PER_OWNER: '10',
          A_E_DEVELOPMENT_DOCKER_HOST: process.env.A_E_DEVELOPMENT_DOCKER_HOST ?? '',
          A_E_DEVELOPMENT_IMAGE: process.env.A_E_DEVELOPMENT_IMAGE ?? 'node:24-alpine',
          // The full suite signs in per test and per viewport; production keeps its strict limit.
          A_E_LOGIN_RATE_LIMIT: '2000',
          A_E_JOBS_WORKER: 'off',
          A_E_RESEARCH_RATE_LIMIT: '100',
          A_E_SKILLFORGE_RATE_LIMIT: '120',
          A_E_VIGIL_RATE_LIMIT: '120',
          A_E_OWNER_USERNAME: 'e2e-owner',
          A_E_OWNER_EMAIL: 'owner@e2e.test',
          A_E_OWNER_DISPLAY_NAME: 'E2E Owner',
          A_E_OWNER_TIME_ZONE: 'Africa/Lagos',
          A_E_OWNER_BOOTSTRAP_TOKEN: 'e2e-owner-bootstrap-token-with-32-characters',
          A_E_TOKEN_ENCRYPTION_KEY: 'e2e-token-encryption-key-with-32-characters',
          A_E_OWNER_PASSPHRASE_HASH:
            'scrypt$1$16384$8$1$m0Uk3VS32Tl2eAVGA0SJbA$zlggun1iCwDWw_IFHtBoviZOfbYRGgvGVzeiiCPJqsQ',
          A_E_ADMIN_PASSPHRASE_HASH:
            'scrypt$1$16384$8$1$M9Yi5igvSVfvO5jr6_J9rA$UMaQjKXu_WVFrDN_2bdWei6jQho25pp9rpOQ8mrWBpo',
        },
      },
  projects: [
    {
      name: 'iphone-xr',
      use: {
        viewport: { width: 414, height: 896 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      },
    },
    {
      name: 'android-phone',
      use: {
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      },
    },
    {
      name: 'ipad',
      use: {
        viewport: { width: 768, height: 1024 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      use: {
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
