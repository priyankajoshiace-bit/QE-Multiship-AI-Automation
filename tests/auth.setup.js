'use strict';

/**
 * Auth setup project: establishes (or reuses) an authenticated Shopify
 * Admin session for store "qeqastore" and saves it to
 * playwright/.auth/shopify.json for every dependent test.
 *
 * Run it explicitly with:  npm run auth
 * It also runs automatically before the chromium project.
 *
 * Browser source, in order:
 *  1. Chrome over CDP (http://localhost:9222) when PW_USE_CDP / CDP mode
 *     allows it - see helpers/cdpBrowser.js. Your Chrome is never closed;
 *     an existing Shopify tab is reused as-is, otherwise a new tab is
 *     opened for automation and closed afterwards.
 *  2. A Playwright-launched headed Chromium (fallback when no Chrome
 *     DevTools endpoint is reachable, unless PW_USE_CDP=true requires CDP).
 *
 * If Shopify asks for an OTP / email verification code, complete it
 * manually in the open browser; the test resumes on its own once the
 * authenticated Admin is detected. No credentials are read at all when
 * the browser is already authenticated.
 */

const fs = require('node:fs');
const { chromium, test: setup, expect } = require('@playwright/test');
const {
  loginToShopifyAdmin,
  saveAuthState,
  AUTH_STATE_FILE,
} = require('../helpers/shopifyAuth');
const { getCdpBrowserForAuth } = require('../helpers/cdpBrowser');
const { getManualAuthTimeoutMs, shouldRunHeadless } = require('../helpers/env');

setup('authenticate to Shopify Admin (qeqastore)', async () => {
  setup.setTimeout(getManualAuthTimeoutMs() + 180_000);

  const cdp = await getCdpBrowserForAuth();

  if (cdp) {
    try {
      const result = await loginToShopifyAdmin(cdp.page);
      expect(result.authenticated).toBe(true);
      expect(result.storeHandle).toBe('qeqastore');
      await saveAuthState(cdp.page, AUTH_STATE_FILE);
    } finally {
      // Detaches only - the user's Chrome (and its tabs) stay open.
      await cdp.disconnect();
    }
    return;
  }

  // Fallback: Playwright-launched browser. Reuse the saved session when
  // it is still valid (fast path); if it has expired or is unreadable,
  // fall back to a fresh context and run the full multi-step login.
  const browser = await chromium.launch({ headless: shouldRunHeadless() });
  try {
    let context;
    if (fs.existsSync(AUTH_STATE_FILE)) {
      try {
        context = await browser.newContext({
          storageState: AUTH_STATE_FILE,
          viewport: { width: 1440, height: 900 },
        });
      } catch {
        context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
        });
      }
    } else {
      context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
    }

    try {
      const page = await context.newPage();
      const result = await loginToShopifyAdmin(page);
      expect(result.authenticated).toBe(true);
      expect(result.storeHandle).toBe('qeqastore');
      await saveAuthState(page, AUTH_STATE_FILE);
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
