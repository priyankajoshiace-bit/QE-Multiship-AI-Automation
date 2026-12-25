'use strict';

const path = require('node:path');
const { defineConfig } = require('@playwright/test');
const {
  getAdminUrl,
  getManualAuthTimeoutMs,
  shouldRunHeadless,
} = require('./helpers/env');

const AUTH_FILE = path.resolve(__dirname, 'playwright', '.auth', 'shopify.json');

// Shopify's login must run in a HEADED browser outside CI: in a headless
// browser Shopify serves a "Just a moment..." security check that never
// clears on its own, and OTP/email verification needs a human anyway.
// Set PW_HEADLESS=true explicitly to override (e.g. with a valid saved
// session in CI). No stealth/anti-detection tricks are used anywhere.
// Note: when the auth setup connects to Chrome over CDP (see
// helpers/cdpBrowser.js), this setting does not apply to that browser.
const headless = shouldRunHeadless();

const manualTimeoutMs = getManualAuthTimeoutMs();
// Auth project budget: manual verification window + automated steps.
const authProjectTimeoutMs = manualTimeoutMs + 180_000;

module.exports = defineConfig({
  testDir: path.resolve(__dirname, 'tests'),
  // Auth is stateful and browser-visible; keep it sequential and stable.
  fullyParallel: false,
  workers: 1,
  // Never auto-retry auth: a retry could resubmit credentials / OTP screens.
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: authProjectTimeoutMs,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [['list']]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: getAdminUrl(),
    headless,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
    // Sensitive-data hygiene: screenshots/video/traces can capture typed
    // credentials or OTPs, so they are OFF by default. Use the
    // safeScreenshot() helper (which clears sensitive fields first) when
    // a screenshot is genuinely needed.
    screenshot: 'off',
    video: 'off',
    trace: process.env.PW_TRACE ? 'retain-on-failure' : 'off',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.js$/,
      timeout: authProjectTimeoutMs,
      use: { browserName: 'chromium' },
    },
    {
      name: 'chromium',
      dependencies: ['setup'],
      timeout: authProjectTimeoutMs,
      use: {
        browserName: 'chromium',
        // Created/refreshed by the setup project on every run. A missing
        // or expired file is handled inside the setup project itself.
        storageState: AUTH_FILE,
      },
    },
  ],
});
