'use strict';

/**
 * QE Multiship Settings navigation (read-only):
 *  dashboard -> optional Update gate -> Settings page -> five tabs.
 *
 * Reuses helpers/qeMultiship.js (Apps -> QE Multiship) and
 * helpers/shopifyAuth.js. This module never types into, clears or saves
 * any settings field: tabs are only clicked, and evidence screenshots
 * obscure form values with CSS (values themselves are untouched).
 *
 * Live DOM facts (verified Dec 2026):
 *  - App sub-navigation (Settings/Bulk Orders/Pricing) is in the main
 *    Admin page; two "Settings" links exist - the app one has an
 *    href containing "/apps/", the global Shopify one does not.
 *  - Settings content renders in a cross-origin iframe
 *    (apps.qeapps.com/.../multi-shipping/configuration).
 *  - Tabs are Polaris LegacyTabs: button[role="tab"] with text
 *    Form / General / Media Message / Translations / Advanced.
 */

const fs = require('node:fs');
const path = require('node:path');
const { verifyQeMultishipDashboard } = require('./qeMultiship');
const { sleep, firstVisibleLocator: firstVisible } = require('./locators');

const log = (message) => console.log(`[QESettings] ${message}`);

const SETTINGS_TABS = ['Form', 'General', 'Media Message', 'Translations', 'Advanced'];

const exactText = (text) =>
  new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');

async function pollUntil(find, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await find();
    if (last) return last;
    await sleep(intervalMs);
  }
  return last;
}

/** Main page first, then every (non-main) frame - app UI may live in either. */
function allRoots(page) {
  return [page, ...page.frames().filter((f) => f !== page.mainFrame())];
}

async function findVisibleAcrossRoots(page, candidateBuilders, roots = null) {
  const builders = Array.isArray(candidateBuilders) ? candidateBuilders : [candidateBuilders];
  for (const root of roots || allRoots(page)) {
    const locators = [];
    for (const build of builders) {
      const built = build(root);
      if (Array.isArray(built)) locators.push(...built);
      else locators.push(built);
    }
    const found = await firstVisible(locators, 1_000);
    if (found) return { root, locator: found };
  }
  return null;
}

function updateButtonCandidates(root) {
  return [
    root.getByRole('button', { name: exactText('Update') }),
    root.getByRole('link', { name: exactText('Update') }),
  ];
}

/**
 * Step 1.5: if an app Update button / update confirmation is displayed,
 * click it once and wait for the dashboard; otherwise continue untouched.
 * The Admin shell heading alone must not count as "dashboard", because
 * it is present even while an update screen is still loading - hence
 * the grace period where only the Update button is accepted.
 */
async function handleAppUpdateGate(page, options = {}) {
  const timeoutMs = options.updateTimeoutMs ?? 30_000;
  const graceMs = 6_000;
  const startedAt = Date.now();

  const outcome = await pollUntil(async () => {
    const update = await findVisibleAcrossRoots(page, updateButtonCandidates);
    if (update) {
      log('Update button detected on the QE Multiship access/update screen; clicking it...');
      await update.locator.click();
      const dashboard = await verifyQeMultishipDashboard(page, { timeoutMs: 30_000 });
      if (dashboard) return { updateClicked: true, dashboard };
      throw new Error(
        'Clicked the QE Multiship Update button but the dashboard did not appear within 30s.'
      );
    }
    if (Date.now() - startedAt >= graceMs) {
      const dashboard = await verifyQeMultishipDashboard(page, { timeoutMs: 1_500 });
      if (dashboard) return { updateClicked: false, dashboard };
    }
    return null;
  }, timeoutMs);

  if (!outcome) {
    throw new Error(
      'Neither a QE Multiship Update button nor the dashboard was detected within ' +
        `${Math.round(timeoutMs / 1000)}s (current URL: ${page.url()}).`
    );
  }
  log(
    outcome.updateClicked
      ? 'App update completed; QE Multiship dashboard verified.'
      : 'No Update button present; QE Multiship dashboard verified.'
  );
  return outcome;
}

/** The embedded-app frame that hosts the Settings UI (poll: it loads async). */
async function findSettingsFrame(page, options = {}) {
  const timeoutMs = options.timeoutMs ?? 30_000;
  return pollUntil(async () => {
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      try {
        const tab = frame.getByRole('tab', { name: exactText('Form') }).first();
        if ((await tab.count()) > 0 && (await tab.isVisible())) return frame;
      } catch {
        // Frame still loading/navigating - keep polling.
      }
    }
    return null;
  }, timeoutMs);
}

/**
 * Step 2: open the QE Multiship Settings page via the app sub-navigation
 * (main Admin page, "/apps/" href - not Shopify's global Settings).
 */
async function openQeSettings(page, options = {}) {
  const settingsLink = await firstVisible(
    [
      page.locator('a[href*="/apps/"]:visible', { hasText: exactText('Settings') }),
      page.getByRole('link', { name: exactText('Settings') }),
    ],
    15_000
  );
  if (!settingsLink) {
    throw new Error(
      'The QE Multiship "Settings" entry was not found in the app sub-navigation.'
    );
  }
  log('Opening QE Multiship Settings...');
  await settingsLink.click();

  const frame = await findSettingsFrame(page, options);
  if (!frame) {
    throw new Error(
      'Settings page content (app frame with settings tabs) did not load within ' +
        `${Math.round((options.timeoutMs ?? 30_000) / 1000)}s.`
    );
  }
  const heading = await frame
    .locator('h1:visible')
    .first()
    .innerText({ timeout: 5_000 })
    .then((t) => t.trim())
    .catch(() => '');
  return { url: page.url(), frameUrl: frame.url(), heading };
}

function settingsTabCandidates(root, tabName) {
  return [
    root.getByRole('tab', { name: exactText(tabName) }),
    root.locator('button[role="tab"]:visible', { hasText: exactText(tabName) }),
    root.getByRole('link', { name: exactText(tabName) }),
    root.getByRole('button', { name: exactText(tabName) }),
  ];
}

async function frameHeadings(frame) {
  try {
    return await frame
      .locator('h1:visible, h2:visible')
      .evaluateAll((els) =>
        els
          .map((el) => (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 80))
          .filter(Boolean)
          .slice(0, 6)
      );
  } catch {
    return [];
  }
}

/**
 * Step 3 (one tab): verify visible + enabled, click, then verify the tab
 * became selected and/or its content region changed. Read-only - no
 * settings field is touched.
 */
async function verifySettingsTab(page, tabName, options = {}) {
  const frame = await findSettingsFrame(page, options);
  if (!frame) {
    throw new Error(`Cannot verify tab "${tabName}": settings frame not found.`);
  }

  const tab = await findVisibleAcrossRoots(
    page,
    settingsTabCandidatesBuilders(tabName),
    [frame, page]
  );
  if (!tab) {
    throw new Error(`Settings tab "${tabName}" was not found (visible) in the app frame.`);
  }

  const locator = tab.locator;
  if (!(await locator.isVisible())) {
    throw new Error(`Settings tab "${tabName}" is not visible.`);
  }
  const ariaDisabled = await locator.getAttribute('aria-disabled').catch(() => null);
  const enabled = (await locator.isEnabled().catch(() => false)) && ariaDisabled !== 'true';
  if (!enabled) {
    throw new Error(`Settings tab "${tabName}" is not enabled.`);
  }

  const selectedAttrs = async () =>
    locator
      .evaluate((el) => ({
        selected: el.getAttribute('aria-selected'),
        className: typeof el.className === 'string' ? el.className : '',
      }))
      .catch(() => null);
  const isSelected = (attrs) =>
    !!attrs && (attrs.selected === 'true' || /--selected/i.test(attrs.className));

  const bodyTextOf = async () => {
    try {
      return (await frame.locator('body').innerText({ timeout: 2_000 })).slice(0, 6_000);
    } catch {
      return '';
    }
  };
  const textBefore = await bodyTextOf();

  log(`Clicking Settings tab "${tabName}"...`);
  await locator.click();

  const outcome = await pollUntil(async () => {
    const attrs = await selectedAttrs();
    const textAfter = await bodyTextOf();
    const contentChanged = !!textAfter && textAfter !== textBefore;
    if (isSelected(attrs) || contentChanged) {
      return { selected: isSelected(attrs), contentChanged, attrs };
    }
    return null;
  }, options.timeoutMs ?? 15_000);

  if (!outcome) {
    throw new Error(
      `Settings tab "${tabName}" was clicked but neither a selected state nor changed ` +
        'content was detected within 15s.'
    );
  }

  const headings = await frameHeadings(frame);
  const heading = headings.find((h) => h.toLowerCase() !== 'settings') || headings[0] || '';
  return {
    tab: tabName,
    selected: outcome.selected,
    contentChanged: outcome.contentChanged,
    heading,
    frameUrl: frame.url(),
  };
}

function settingsTabCandidatesBuilders(tabName) {
  return [
    (root) => root.getByRole('tab', { name: exactText(tabName) }),
    (root) => root.locator('button[role="tab"]:visible', { hasText: exactText(tabName) }),
    (root) => root.getByRole('link', { name: exactText(tabName) }),
    (root) => root.getByRole('button', { name: exactText(tabName) }),
  ];
}

/**
 * Screenshot with form values obscured by CSS only (inputs keep their
 * values - nothing is typed, cleared or saved). Applied to the main
 * page and every frame, captured, then removed.
 */
async function captureObscuredScreenshot(page, filePath) {
  const styleId = 'qe-evidence-obscure';
  const css =
    'input,textarea,select{color:transparent !important;' +
    '-webkit-text-security:disc !important;}';
  const inject = (root) =>
    root
      .evaluate(
        ({ id, cssText }) => {
          let el = document.getElementById(id);
          if (!el) {
            el = document.createElement('style');
            el.id = id;
            document.head.appendChild(el);
          }
          el.textContent = cssText;
        },
        { id: styleId, cssText: css }
      )
      .catch(() => {});
  const eject = (root) =>
    root
      .evaluate((id) => document.getElementById(id)?.remove(), styleId)
      .catch(() => {});

  for (const root of allRoots(page)) await inject(root);
  try {
    fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
    // Long explicit timeout + disabled animations: embedded-app pages can
    // keep rendering (preview/tab transitions) past the default action
    // timeout. One retry covers a still-settling frame.
    let lastError = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await page.screenshot({ path: filePath, timeout: 60_000, animations: 'disabled' });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        await sleep(2_000);
      }
    }
    if (lastError) throw lastError;
  } finally {
    for (const root of allRoots(page)) await eject(root);
  }
  return filePath;
}

/** URL without query string (drops session/appLoad identifiers from reports). */
function urlWithoutQuery(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return String(url).split('?')[0];
  }
}

module.exports = {
  SETTINGS_TABS,
  handleAppUpdateGate,
  openQeSettings,
  verifySettingsTab,
  captureObscuredScreenshot,
  findSettingsFrame,
  urlWithoutQuery,
  _internals: { exactText, settingsTabCandidates, updateButtonCandidates },
};
