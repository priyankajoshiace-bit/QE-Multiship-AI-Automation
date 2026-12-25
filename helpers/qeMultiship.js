'use strict';

/**
 * QE Multiship navigation: Apps -> QE Multiship -> verify the dashboard.
 *
 * Works against the authenticated Admin produced by helpers/shopifyAuth.js.
 * Shopify's Apps section may expand in place (installed-app list) or open
 * an app list page - both are handled by condition-based waits instead of
 * assuming one fixed layout. QE Multiship is an embedded app, so its
 * content may render inside an iframe; verification therefore checks the
 * main page and every frame.
 */

const { detectAuthState, verifyExpectedStore } = require('./shopifyAuth');
const { sleep, firstVisibleLocator: firstVisible } = require('./locators');

const log = (message) => console.log(`[QEMultiship] ${message}`);

function appsNavigationCandidates(page) {
  return [
    page.getByRole('link', { name: /^\s*apps\s*$/i }),
    page.getByRole('button', { name: /^\s*apps\s*$/i }),
    page.locator('nav a[href*="/apps"]:visible'),
  ];
}

function multishipLinkCandidates(page) {
  return [
    page.getByRole('link', { name: /multiship/i }),
    page.locator('a:visible', { hasText: /multiship/i }),
    page.getByRole('button', { name: /multiship/i }),
  ];
}

/** Polls until `find()` returns a truthy value or the timeout expires. */
async function pollUntil(find, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await find();
    if (last) return last;
    await sleep(intervalMs);
  }
  return last || null;
}

async function visibleAppNames(page) {
  try {
    const names = await page
      .getByRole('link')
      .evaluateAll((els) =>
        els
          .filter((el) => el.getBoundingClientRect().width > 0)
          .map((el) => (el.innerText || '').trim())
          .filter((text) => text.length > 0 && text.length < 80)
          .slice(0, 40)
      );
    return [...new Set(names)];
  } catch {
    return [];
  }
}

/**
 * Verifies the QE Multiship dashboard is actually rendered: on the
 * expected store, under an /apps/ URL (or with embedded-app frame), with
 * visible app content mentioning Multiship.
 */
async function verifyQeMultishipDashboard(page, options = {}) {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const found = await pollUntil(async () => {
    const url = page.url();
    const onAppsUrl = /\/apps\//i.test(url);

    // Authenticated Admin context: either the Admin shell is detected, or
    // we are on an /apps/ URL of the expected store (embedded apps render
    // inside the Admin shell, whose markers may lag the app frame).
    // verifyExpectedStore() still enforces host + store handle below.
    let storeOk = false;
    try {
      verifyExpectedStore(page, options);
      storeOk = true;
    } catch {
      storeOk = false;
    }
    if (
      (await detectAuthState(page, options)) !== 'authenticated' &&
      !(storeOk && onAppsUrl)
    ) {
      return null;
    }

    const texts = [];
    try {
      texts.push(await page.locator('body').innerText({ timeout: 1_500 }));
    } catch {
      // Frame navigation in progress - keep polling.
    }
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      try {
        texts.push(await frame.locator('body').innerText({ timeout: 1_500 }));
      } catch {
        // Detached/loading frame - keep polling.
      }
    }

    for (const text of texts) {
      const line = text
        .split('\n')
        .map((l) => l.trim())
        .find((l) => /multiship/i.test(l) && l.length <= 120);
      if (line && (onAppsUrl || page.frames().length > 1)) return { url, heading: line };
      if (line && /dashboard/i.test(text)) return { url, heading: line };
    }
    return null;
  }, timeoutMs);

  if (!found) return null;
  verifyExpectedStore(page, options);
  return found;
}

/**
 * From an authenticated Admin home, opens Apps -> QE Multiship and
 * verifies the dashboard URL + visible dashboard content.
 */
async function openQeMultiship(page, options = {}) {
  // Admin is a SPA: right after navigation the auth state may still be
  // 'unknown' while it hydrates (or settles through account selection).
  // Poll the condition instead of checking a single instant.
  let lastState = 'unknown';
  const authenticated = await pollUntil(async () => {
    lastState = await detectAuthState(page, options);
    return lastState === 'authenticated' ? lastState : null;
  }, options.timeoutMs ?? 30_000);
  if (!authenticated) {
    throw new Error(
      `Cannot open QE Multiship: Admin is not authenticated (last detected state: ${lastState}). ` +
        'Run the auth setup first (npm run auth) and call loginToShopifyAdmin(page) before openQeMultiship(page).'
    );
  }
  verifyExpectedStore(page, options);

  let multishipLink = await firstVisible(multishipLinkCandidates(page), 2_000);
  if (!multishipLink) {
    const appsEntry = await firstVisible(appsNavigationCandidates(page), 15_000);
    if (!appsEntry) {
      throw new Error(
        'The "Apps" entry was not found in the Shopify Admin navigation. ' +
          'The Admin layout may have changed; update appsNavigationCandidates() in helpers/qeMultiship.js.'
      );
    }
    log('Opening Apps in Shopify Admin...');
    await appsEntry.click();

    multishipLink = await pollUntil(
      async () => firstVisible(multishipLinkCandidates(page), 1_000),
      15_000
    );

    // Variant: an app-list page with an app search box. Only an explicit
    // "search apps" field is used - never the global Admin search.
    if (!multishipLink) {
      const appSearch = page.getByPlaceholder(/search apps/i).first();
      if ((await appSearch.count()) > 0 && (await appSearch.isVisible())) {
        await appSearch.fill('Multiship');
        multishipLink = await pollUntil(
          async () => firstVisible(multishipLinkCandidates(page), 1_000),
          10_000
        );
      }
    }
  }

  if (!multishipLink) {
    const names = await visibleAppNames(page);
    throw new Error(
      'QE Multiship was not found under Apps. Visible navigation/app entries were: ' +
        `${names.length ? names.join(' | ') : '(none detected)'}. ` +
        'Confirm the QE Multiship app is installed on this store.'
    );
  }

  log('Opening QE Multiship...');
  await multishipLink.click();

  const dashboard = await verifyQeMultishipDashboard(page, options);
  if (!dashboard) {
    throw new Error(
      'QE Multiship was clicked but no dashboard content was detected ' +
        `(current URL: ${page.url()}). The embedded app may still be loading - ` +
        'check helpers/qeMultiship.js timeout/locators.'
    );
  }

  log(`QE Multiship dashboard verified - URL: ${dashboard.url}`);
  log(`Dashboard heading/content match: "${dashboard.heading}"`);
  return dashboard;
}

module.exports = {
  openQeMultiship,
  verifyQeMultishipDashboard,
  appsNavigationCandidates,
  multishipLinkCandidates,
};
