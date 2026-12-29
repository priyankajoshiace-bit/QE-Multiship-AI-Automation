'use strict';

/**
 * Connect to an already-running Chrome over CDP (Chrome DevTools Protocol),
 * e.g. launched with:
 *   chrome.exe --remote-debugging-port=9222 --user-data-dir=<dedicated-dir>
 *
 * Why: the user's real Chrome profile passes Shopify's security checks
 * naturally and may already hold an authenticated Shopify session, so the
 * multi-step login (and any manual OTP) happens in that browser.
 *
 * Safety rules for CDP connections:
 *  - browser.close() is NEVER called: over CDP it terminates the user's
 *    Chrome. disconnect() only closes a tab created by this helper.
 *  - An existing tab is reused only when it is already a Shopify page;
 *    otherwise a fresh tab is opened instead of hijacking whatever tab
 *    happens to be first.
 */

const { chromium } = require('@playwright/test');
const { getCdpEndpoint, getCdpMode, getManualAuthTimeoutMs } = require('./env');

const log = (message) => console.log(`[CDP] ${message}`);

function isShopifyUrl(url) {
  try {
    return /(^|\.)shopify\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function isUsablePageUrl(url) {
  return /^(https?|about:blank)/i.test(url || '');
}

function launchHint(endpoint) {
  return (
    `No Chrome DevTools endpoint reachable at ${endpoint}. Start Chrome with ` +
    'remote debugging enabled, for example (Windows, dedicated profile dir):\n' +
    '  & "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" ' +
    '--remote-debugging-port=9222 --user-data-dir="$env:LOCALAPPDATA\\qeqa-chrome-profile"\n' +
    'then log in to Shopify in that window if needed, or set PW_USE_CDP=false to use a Playwright-launched browser instead.'
  );
}

/**
 * Connects to Chrome over CDP.
 * @param {object} [options] endpoint, timeoutMs
 * @returns {Promise<{browser, context, page, createdPage, endpoint, disconnect}>}
 */
async function connectToBrowser(options = {}) {
  const endpoint = options.endpoint || getCdpEndpoint();
  let browser;
  try {
    browser = await chromium.connectOverCDP(endpoint, {
      timeout: options.timeoutMs ?? 30_000,
    });
  } catch (error) {
    throw new Error(`${launchHint(endpoint)}\n(Cause: ${error.message.split('\n')[0]})`);
  }

  const context = browser.contexts()[0] || (await browser.newContext());
  const pages = context.pages().filter((p) => isUsablePageUrl(p.url()));
  const shopifyPage = pages.find((p) => isShopifyUrl(p.url()));

  let page;
  let createdPage = false;
  if (shopifyPage) {
    page = shopifyPage;
  } else {
    page = await context.newPage();
    createdPage = true;
  }

  log(
    `Connected to Chrome at ${endpoint} ` +
      `(${createdPage ? 'opened a new tab for automation' : 'reusing the existing Shopify tab'}).`
  );

  return {
    browser,
    context,
    page,
    createdPage,
    endpoint,
    /**
     * Detaches from Chrome WITHOUT closing it. Only a tab created by
     * connectToBrowser() is closed; the user's browser and tabs stay open.
     * (browser.close() over CDP would terminate the user's Chrome.)
     */
    async disconnect() {
      if (createdPage) {
        await page.close().catch(() => {});
      }
      log('Disconnected from Chrome (your browser remains open).');
    },
  };
}

/** Like connectToBrowser(), but returns null instead of throwing. */
async function tryConnectToBrowser(options = {}) {
  try {
    return await connectToBrowser(options);
  } catch {
    return null;
  }
}

/**
 * Resolves the browser source for the auth setup according to CDP mode
 * (see helpers/env.js#getCdpMode):
 *  required -> connected Chrome, or throws with launch instructions
 *  auto     -> connected Chrome when reachable, else null (launch fallback)
 *  disabled -> null (launch fallback)
 */
async function getCdpBrowserForAuth() {
  const mode = getCdpMode();
  if (mode === 'disabled') return null;

  const endpoint = getCdpEndpoint();
  if (mode === 'required') {
    return connectToBrowser({ endpoint });
  }

  const connected = await tryConnectToBrowser({ endpoint, timeoutMs: 10_000 });
  if (!connected) {
    log(
      `No Chrome DevTools endpoint at ${endpoint}; falling back to a Playwright-launched browser.`
    );
  }
  return connected;
}

// ---------------------------------------------------------------------------
// Separate Storefront tab (customer-facing operations)
// Admin work stays on the existing Shopify Admin tab; ALL storefront work
// happens in its own tab in the same Chrome profile. The Storefront tab is
// reused when one already exists (no duplicates per run) and is NEVER
// closed by these helpers - both tabs stay open after disconnect.
// ---------------------------------------------------------------------------

function isStorefrontUrl(url) {
  try {
    return new URL(url).hostname.endsWith('.myshopify.com');
  } catch {
    return false;
  }
}

/** Existing storefront tab in this context, if any (Admin tab excluded). */
function findStorefrontPage(context) {
  return context.pages().find((p) => isStorefrontUrl(p.url())) || null;
}

/**
 * Returns the dedicated Storefront tab for this context: the existing
 * storefront tab when one is open, otherwise a newly created tab.
 * The Admin tab is never returned or navigated by this helper, and the
 * returned tab must be left open (do not close it).
 */
async function getOrCreateStorefrontPage(context) {
  const existing = findStorefrontPage(context);
  if (existing) {
    log('Reusing the existing Storefront tab (separate from the Admin tab).');
    return { page: existing, created: false };
  }
  const page = await context.newPage();
  log('Created a separate Storefront tab (Admin tab untouched).');
  return { page, created: true };
}

/**
 * Waits until the storefront is unlocked in the given (Storefront) tab.
 * If it shows the password page: when STOREFRONT_PASSWORD is set in .env
 * it is submitted automatically (never logged); otherwise automation
 * pauses and polls for up to the manual-auth timeout while the user
 * enters the password manually in that tab. The password itself is
 * never printed or stored by this helper.
 */
async function waitForStorefrontUnlock(page, options = {}) {
  const timeoutMs = options.timeoutMs ?? getManualAuthTimeoutMs();
  const isLocked = async () => {
    try {
      if (page.url().includes('/password')) return true;
      const text = await page
        .evaluate(() => (document.body ? document.body.innerText.slice(0, 500) : ''))
        .catch(() => '');
      return /enter store password/i.test(text);
    } catch {
      return true;
    }
  };

  if (!(await isLocked())) {
    return { unlocked: true, method: 'already-unlocked' };
  }

  let method = 'manual';
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) {
    method = 'env';
    await page.locator('#password').fill(pwd).catch(() => {});
    await page
      .locator('form button[type="submit"], form input[type="submit"]')
      .first()
      .click()
      .catch(() => {});
  } else {
    log(
      'Storefront password page is shown in the separate Storefront tab. ' +
        'Enter the store password manually in that tab - automation will resume ' +
        `on its own once the storefront loads (waiting up to ${Math.round(timeoutMs / 60000)} min).`
    );
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isLocked())) {
      log(`Storefront unlocked (${method}); resuming.`);
      return { unlocked: true, method };
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(
    `Storefront still password-protected after ${Math.round(timeoutMs / 60000)} min waiting ` +
      'for manual unlock in the separate Storefront tab. Unlock it in that tab ' +
      '(or set STOREFRONT_PASSWORD in .env) and re-run.'
  );
}

module.exports = {
  connectToBrowser,
  tryConnectToBrowser,
  getCdpBrowserForAuth,
  findStorefrontPage,
  getOrCreateStorefrontPage,
  waitForStorefrontUnlock,
  _internals: { isShopifyUrl, isUsablePageUrl, isStorefrontUrl },
};
