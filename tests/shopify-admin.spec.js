'use strict';

/**
 * Smoke test for the permanent Shopify Admin authentication workflow.
 * Uses the session saved by tests/auth.setup.js (project dependency),
 * re-verifies the authenticated Admin + expected store, and proves the
 * workflow is reusable: if the saved session has expired, this test runs
 * the same loginToShopifyAdmin() state machine and pauses for manual
 * OTP/email verification in the headed browser.
 */

const { test, expect } = require('@playwright/test');
const {
  loginToShopifyAdmin,
  detectAuthState,
} = require('../helpers/shopifyAuth');
const { getAdminUrl } = require('../helpers/env');

test.describe('Shopify Admin authentication', () => {
  test('is authenticated on the qeqastore Admin', async ({ page }) => {
    await page.goto(getAdminUrl(), { waitUntil: 'domcontentloaded' });

    // Fast path when the saved session is valid; full login (with manual
    // OTP pause) only when Shopify actually asks for it.
    const result = await loginToShopifyAdmin(page);
    expect(result.authenticated).toBe(true);
    expect(result.storeHandle).toBe('qeqastore');

    expect(new URL(page.url()).hostname).toBe('admin.shopify.com');
    expect(page.url()).toContain('/store/qeqastore');
    await expect
      .poll(() => detectAuthState(page), { timeout: 15_000 })
      .toBe('authenticated');
  });
});
