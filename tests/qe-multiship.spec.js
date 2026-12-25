'use strict';

/**
 * QE Multiship dashboard test: from the authenticated Admin (session
 * saved by tests/auth.setup.js), navigate Apps -> QE Multiship and
 * verify the dashboard URL and visible dashboard content.
 */

const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { openQeMultiship } = require('../helpers/qeMultiship');
const { loginToShopifyAdmin, safeScreenshot } = require('../helpers/shopifyAuth');
const { getAdminUrl } = require('../helpers/env');

test.describe('QE Multiship', () => {
  test('Apps -> QE Multiship dashboard loads', async ({ page }) => {
    await page.goto(getAdminUrl(), { waitUntil: 'domcontentloaded' });

    // Establish the authenticated Admin first (handles saved-session
    // fast path, remembered-account selection and manual OTP pause).
    await loginToShopifyAdmin(page);

    const dashboard = await openQeMultiship(page);
    expect(dashboard.url).toContain('/store/qeqastore');
    expect(dashboard.url).toMatch(/\/apps\//i);
    expect(dashboard.heading).toMatch(/multiship/i);

    // Optional evidence screenshot (PW_SCREENSHOT=1). safeScreenshot()
    // clears any sensitive fields first, so credentials/OTPs can never
    // be captured.
    if (process.env.PW_SCREENSHOT === '1') {
      await safeScreenshot(
        page,
        path.resolve(__dirname, '..', 'test-results', 'qe-multiship-dashboard.png')
      );
    }
  });
});
