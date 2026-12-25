'use strict';

/**
 * Permanent, reusable Shopify Admin authentication workflow.
 *
 * Shopify login is a dynamic multi-step flow (email -> password -> optional
 * OTP / email verification -> Admin). This module is a state machine:
 * it detects the current screen from the live DOM/URL, acts on that screen,
 * then re-detects. It never assumes email and password share one page
 * (both variants occur) and never treats a button click as success -
 * success means: authenticated Admin UI on the expected store.
 *
 * Security rules enforced here:
 *  - Credentials are read from .env lazily and are never logged.
 *  - OTP / verification codes are never read, guessed, generated or
 *    submitted by automation. On a verification screen the test pauses
 *    (browser stays open, page is not reloaded) until the human finishes.
 *  - Shopify security checks (e.g. Cloudflare) are never bypassed; in a
 *    headed browser they clear on their own, and we simply wait.
 *  - Sensitive fields are cleared before any screenshot.
 */

const fs = require('node:fs');
const path = require('node:path');
const {
  getAdminUrl,
  getExpectedStoreHandle,
  getManualAuthTimeoutMs,
  getShopifyCredentials,
} = require('./env');

const AUTH_STATE_FILE = path.resolve(
  __dirname,
  '..',
  'playwright',
  '.auth',
  'shopify.json'
);

const { sleep, firstVisibleLocator } = require('./locators');
const log = (message) => console.log(`[ShopifyAuth] ${message}`);

// ---------------------------------------------------------------------------
// Locator strategies (verified against the live login page, Dec 2026):
//   input#account_email    name="account[email]"    type="email"
//   input#account_password name="account[password]" type="password"
//   button[name="commit"][type="submit"] "Continue with email"
// Multiple strategies are tried because Shopify changes markup over time;
// the first *visible* match wins. Hidden duplicates are skipped.
// ---------------------------------------------------------------------------

function emailInputCandidates(page) {
  return [
    page.locator('#account_email:visible'),
    page.locator('input[name="account[email]"]:visible'),
    page.locator('input[type="email"]:visible'),
    page.locator('input[autocomplete="username"]:visible'),
    page.locator('input[name="email"]:visible'),
    page.getByLabel(/^\s*e-?mail(\s*address)?\s*$/i),
  ];
}

function passwordInputCandidates(page) {
  return [
    page.locator('#account_password:visible'),
    page.locator('input[name="account[password]"]:visible'),
    page.locator('input[type="password"]:visible'),
    page.locator('input[autocomplete="current-password"]:visible'),
    page.getByLabel(/^\s*password\s*$/i),
  ];
}

function otpInputCandidates(page) {
  return [
    page.locator('input[autocomplete="one-time-code"]:visible'),
    page.locator('input[name*="code" i]:visible'),
    page.locator('input[aria-label*="code" i]:visible'),
    page.locator('input[inputmode="numeric"]:visible'),
    page.locator('input[inputmode="decimal"]:visible'),
  ];
}

function emailContinueButtonCandidates(page) {
  return [
    page.getByRole('button', { name: /^\s*continue with email\s*$/i }),
    page.locator('button[type="submit"]', { hasText: /continue with email/i }),
    page.locator('button[name="commit"]:visible'),
  ];
}

function passwordSubmitButtonCandidates(page) {
  // Anchored names exclude e.g. the "Sign in with passkey" button.
  return [
    page.getByRole('button', { name: /^\s*log in\s*$/i }),
    page.getByRole('button', { name: /^\s*(continue|sign in)\s*$/i }),
    page.getByRole('button', { name: /^\s*continue with email\s*$/i }),
    // Actual primary submit. The passkey button is type="button", so a
    // type="submit" fallback cannot accidentally trigger a passkey prompt.
    page.locator('button[type="submit"]:visible'),
  ];
}

/** Immediate (non-waiting) visibility check used by state detection. */
async function anyVisible(candidates) {
  for (const locator of candidates) {
    try {
      const count = await locator.count();
      for (let i = 0; i < count; i += 1) {
        if (await locator.nth(i).isVisible()) return true;
      }
    } catch {
      // Detached during a page transition - treat as not visible yet.
    }
  }
  return false;
}

async function visibleBodyText(page, maxLength = 8_000) {
  try {
    const text = await page.locator('body').innerText({ timeout: 2_000 });
    return text.slice(0, maxLength);
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// State detection
// ---------------------------------------------------------------------------

function adminNavMarkerCandidates(page) {
  return [
    page.getByRole('link', { name: /^\s*home\s*$/i }),
    page.getByRole('link', { name: /^\s*orders\s*$/i }),
    page.getByRole('link', { name: /^\s*products\s*$/i }),
    page.getByRole('link', { name: /^\s*customers\s*$/i }),
    page.getByRole('link', { name: /^\s*apps\s*$/i }),
    page.getByPlaceholder(/^\s*search\b/i),
    page.locator('nav a[href*="/store/"]:visible'),
  ];
}

const OTP_TEXT_PATTERN =
  /(authentication code|verification code|one[- ]time code|enter (?:the )?code|check your (?:email|inbox)|we (?:sent|e-?mailed)(?: you)?[^.]{0,60}code|two[- ]step verification|verify your (?:identity|account|login)|security code)/i;

const SECURITY_CHECK_TEXT_PATTERN =
  /(just a moment|your connection needs to be verified|checking your browser|verify you are (?:a )?human)/i;

const AUTH_ERROR_TEXT_PATTERN =
  /(incorrect (?:email|password|code)|password is incorrect|invalid (?:email|password|code)|wrong (?:email|password|code)|couldn'?t find (?:your )?account|code doesn'?t match|password doesn'?t match|can'?t be blank)/i;

function resolveOptions(options = {}) {
  const adminUrl = options.adminUrl || getAdminUrl();
  return {
    adminUrl,
    expectedStoreHandle:
      options.expectedStoreHandle || getExpectedStoreHandle(adminUrl),
    manualTimeoutMs: options.manualTimeoutMs ?? getManualAuthTimeoutMs(),
    adminHostname: options.adminHostname || 'admin.shopify.com',
    // Test-only escape hatch for synthetic pages (see docs/SHOPIFY-AUTH.md).
    allowAnyHost: options.allowAnyHost === true,
    email: options.email,
    password: options.password,
  };
}

function currentStoreHandle(page) {
  try {
    const match = new URL(page.url()).pathname.match(/\/store\/([^/]+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function accountSelectLinkCandidates(page) {
  return [
    page.locator('a[href*="/select?"]:visible'),
    page.locator('a[href*="/select"]:visible'),
    page.getByRole('link', { name: /@/ }),
  ];
}

/** All visible matches from the first candidate that has any. */
async function visibleLocatorList(candidates) {
  for (const locator of candidates) {
    try {
      const count = await locator.count();
      const visible = [];
      for (let i = 0; i < count; i += 1) {
        const item = locator.nth(i);
        if (await item.isVisible()) visible.push(item);
      }
      if (visible.length) return visible;
    } catch {
      // Detached during a transition - try the next candidate.
    }
  }
  return [];
}

/**
 * Classifies the current screen:
 * 'authenticated' | 'otp-challenge' | 'password' | 'email' |
 * 'account-select' | 'security-check' | 'unknown'
 */
async function detectAuthState(page, options = {}) {
  const opts = resolveOptions(options);
  let url;
  try {
    url = new URL(page.url());
  } catch {
    return 'unknown';
  }

  const onExpectedAdminStore =
    (opts.allowAnyHost || url.hostname === opts.adminHostname) &&
    currentStoreHandle(page) === opts.expectedStoreHandle;

  // Authenticated means Admin UI on the expected store - not "we clicked
  // a button". The login entry URL is identical pre/post login, so the
  // URL alone is not enough; visible Admin navigation must be present.
  // (Unauthenticated visits redirect to accounts.shopify.com/lookup.)
  if (onExpectedAdminStore && (await anyVisible(adminNavMarkerCandidates(page)))) {
    return 'authenticated';
  }

  const bodyText = await visibleBodyText(page);

  if (SECURITY_CHECK_TEXT_PATTERN.test(bodyText) || /just a moment/i.test(await page.title().catch(() => ''))) {
    return 'security-check';
  }

  const hasOtpInput = await anyVisible(otpInputCandidates(page));
  const onLoginHost =
    /accounts\.shopify\.com|login\.shopify\.com/.test(url.hostname) ||
    /\/(lookup|verify|authentication|otp|challenge)/i.test(url.pathname);
  if (
    (hasOtpInput && OTP_TEXT_PATTERN.test(bodyText)) ||
    (onLoginHost && hasOtpInput) ||
    (onLoginHost && OTP_TEXT_PATTERN.test(bodyText))
  ) {
    return 'otp-challenge';
  }

  if (await anyVisible(passwordInputCandidates(page))) return 'password';
  if (await anyVisible(emailInputCandidates(page))) return 'email';

  // Remembered-account screen ("Choose an account", accounts.../select):
  // shown when a partial/remembered session exists (e.g. cookies imported
  // into a fresh browser). No credential fields are present on it.
  if (
    (/choose an account/i.test(bodyText) || /\/select\/?$/i.test(url.pathname)) &&
    (await anyVisible(accountSelectLinkCandidates(page)))
  ) {
    return 'account-select';
  }

  return 'unknown';
}

/** Throws unless the page is the authenticated Admin of the expected store. */
function verifyExpectedStore(page, options = {}) {
  const opts = resolveOptions(options);
  let url;
  try {
    url = new URL(page.url());
  } catch {
    throw new Error('Cannot verify the Shopify store because the page URL is invalid.');
  }
  if (!opts.allowAnyHost && url.hostname !== opts.adminHostname) {
    throw new Error(
      `Expected host ${opts.adminHostname} after login but found ${url.hostname}.`
    );
  }
  const handle = currentStoreHandle(page);
  if (handle && handle !== opts.expectedStoreHandle) {
    throw new Error(
      `Authenticated store "${handle}" does not match the expected store "${opts.expectedStoreHandle}". Refusing to continue.`
    );
  }
  return opts.expectedStoreHandle;
}

async function visibleAuthErrorText(page) {
  try {
    const alert = page.locator('[role="alert"]:visible').first();
    if ((await alert.count()) > 0 && (await alert.isVisible())) {
      const text = (await alert.innerText({ timeout: 1_000 })).trim();
      if (text) return text;
    }
  } catch {
    // Fall through to the body-text check.
  }
  const bodyText = await visibleBodyText(page);
  const match = bodyText.match(AUTH_ERROR_TEXT_PATTERN);
  return match ? match[0] : null;
}

// ---------------------------------------------------------------------------
// Sensitive-data hygiene
// ---------------------------------------------------------------------------

/** Clears email/password/OTP fields. MUST run before any screenshot. */
async function clearSensitiveFields(page) {
  const groups = [
    emailInputCandidates(page),
    passwordInputCandidates(page),
    otpInputCandidates(page),
  ];
  for (const candidates of groups) {
    for (const locator of candidates) {
      try {
        const count = await locator.count();
        for (let i = 0; i < count; i += 1) {
          const item = locator.nth(i);
          if (await item.isVisible()) await item.fill('').catch(() => {});
        }
      } catch {
        // Page is transitioning/detached - nothing sensitive remains visible.
      }
    }
  }
}

/** Screenshot helper: clears sensitive fields first, so credentials/OTPs
 *  can never be captured. */
async function safeScreenshot(page, filePath) {
  await clearSensitiveFields(page);
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  await page.screenshot({ path: filePath });
  return filePath;
}

// ---------------------------------------------------------------------------
// Manual verification wait (OTP / email verification / extra checks)
// ---------------------------------------------------------------------------

/**
 * Waits for the human to complete OTP/email verification in the open,
 * headed browser. Automation does not reload the page, does not touch
 * OTP fields and does not submit anything; it only polls the auth state
 * and resumes on its own once the authenticated Admin is detected.
 */
async function waitForManualVerification(page, options = {}) {
  const opts = resolveOptions(options);
  const reason = options.manualReason || 'OTP / email verification';
  log(
    `Manual verification required (${reason}). ` +
      'Complete it in the open browser window - do not reload the page. ' +
      `Automation will resume automatically once Admin loads (waiting up to ${Math.round(opts.manualTimeoutMs / 60000)} min; email delivery can be slow).`
  );
  const deadline = Date.now() + opts.manualTimeoutMs;
  let lastState = 'otp-challenge';
  while (Date.now() < deadline) {
    lastState = await detectAuthState(page, opts);
    if (lastState === 'authenticated') {
      verifyExpectedStore(page, opts);
      await clearSensitiveFields(page);
      log(`Manual verification completed; authenticated Admin for store "${opts.expectedStoreHandle}".`);
      return { authenticated: true, storeHandle: opts.expectedStoreHandle, url: page.url() };
    }
    await sleep(1_000);
  }
  throw new Error(
    `Timed out after ${Math.round(opts.manualTimeoutMs / 60000)} min waiting for manual ` +
      `verification (last detected state: ${lastState}). Re-run the auth setup in a headed ` +
      'browser and complete the verification, or raise SHOPIFY_MANUAL_AUTH_TIMEOUT_MS.'
  );
}

// ---------------------------------------------------------------------------
// Main workflow
// ---------------------------------------------------------------------------

/**
 * Logs in to Shopify Admin (multi-step state machine) and verifies the
 * expected store. Reusable by any future Admin test.
 *
 * @param {import('@playwright/test').Page} page
 * @param {object} [options] adminUrl, manualTimeoutMs, expectedStoreHandle,
 *   email/password (test-only overrides; production reads .env lazily)
 * @returns {Promise<{authenticated:true, storeHandle:string, url:string}>}
 */
async function loginToShopifyAdmin(page, options = {}) {
  const opts = resolveOptions(options);
  const credentials = () => {
    if (opts.email && opts.password) {
      return { email: opts.email, password: opts.password };
    }
    return getShopifyCredentials();
  };

  // Reuse the page only when it is already a Shopify page (e.g. a tab in
  // the user's CDP-connected Chrome, possibly mid-OTP - never reload
  // that). Any other page (blank or unrelated site) navigates to Admin.
  let reuseCurrentPage = /^https?:\/\//.test(page.url());
  if (reuseCurrentPage && !opts.allowAnyHost) {
    try {
      reuseCurrentPage = /(^|\.)shopify\.com$/i.test(new URL(page.url()).hostname);
    } catch {
      reuseCurrentPage = false;
    }
  }
  if (!reuseCurrentPage) {
    log(`Navigating to Shopify Admin for store "${opts.expectedStoreHandle}"...`);
    await page.goto(opts.adminUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  } else {
    log('Reusing the current page; detecting the current authentication state...');
  }

  // Overall budget: manual-verification window + time for the automated
  // steps. If an OTP screen appears later, the deadline extends to a full
  // manual window from that moment (email delivery may be delayed).
  let overallDeadline = Date.now() + opts.manualTimeoutMs + 180_000;
  let lastState = 'unknown';
  let emailSubmittedAt = 0;
  let passwordSubmittedAt = 0;
  let announcedOtp = false;
  let announcedSecurityCheck = false;
  let announcedEmailStep = false;
  let accountSelectClickedAt = 0;

  for (;;) {
    if (Date.now() > overallDeadline) {
      throw new Error(
        `Shopify login did not reach an authenticated Admin within the allotted time ` +
          `(last detected state: ${lastState}). If Shopify requested a code, complete it in ` +
          'the headed browser and re-run, or raise SHOPIFY_MANUAL_AUTH_TIMEOUT_MS.'
      );
    }

    const state = await detectAuthState(page, opts);
    lastState = state;

    if (state === 'authenticated') {
      const storeHandle = verifyExpectedStore(page, opts);
      await clearSensitiveFields(page);
      log(`Authenticated Admin verified for store "${storeHandle}".`);
      return { authenticated: true, storeHandle, url: page.url() };
    }

    if (state === 'security-check') {
      if (!announcedSecurityCheck) {
        announcedSecurityCheck = true;
        log(
          'Shopify/browser security check in progress. Waiting for it to clear in the ' +
            'headed browser (no bypass is attempted). If it asks for interaction, ' +
            'complete it manually in the open window.'
        );
      }
      await sleep(1_000);
      continue;
    }

    if (state === 'otp-challenge') {
      if (!announcedOtp) {
        announcedOtp = true;
        overallDeadline = Math.max(overallDeadline, Date.now() + opts.manualTimeoutMs);
      }
      // Hand over to the human; resume only on authenticated state.
      const done = await waitForManualVerification(page, opts);
      return done;
    }

    if (state === 'account-select') {
      const now = Date.now();
      if (accountSelectClickedAt && now - accountSelectClickedAt < 20_000) {
        await sleep(750); // click already issued; wait for the transition
        continue;
      }
      if (accountSelectClickedAt) {
        // The saved-account click did not progress - hand over to the human.
        return waitForManualVerification(page, {
          ...opts,
          manualReason: 'saved-account selection',
        });
      }
      const links = await visibleLocatorList(accountSelectLinkCandidates(page));
      if (!links.length) {
        await sleep(750);
        continue;
      }
      let target = links.length === 1 ? links[0] : null;
      if (!target) {
        // Multiple saved accounts: pick the one matching the configured
        // email. Link text (name/email) is compared in memory only and
        // is never logged.
        const configuredEmail = credentials().email.toLowerCase();
        for (const link of links) {
          const text = (await link.innerText().catch(() => '')).toLowerCase();
          if (text.includes(configuredEmail)) {
            target = link;
            break;
          }
        }
      }
      if (!target) {
        return waitForManualVerification(page, {
          ...opts,
          manualReason: 'saved-account selection (no saved account matches the configured email)',
        });
      }
      log('Saved-account screen detected; selecting the matching account...');
      await target.click();
      accountSelectClickedAt = Date.now();
      continue;
    }

    if (state === 'email' || state === 'password') {
      const now = Date.now();

      if (passwordSubmittedAt) {
        // Never resubmit automatically. Either Admin/OTP appears, Shopify
        // shows an error, or the step is stuck - all handled without
        // touching the credentials again.
        const errorText = await visibleAuthErrorText(page);
        if (errorText) {
          throw new Error(
            'Shopify rejected the login after the password step (an error is shown on the ' +
              'login page). Check SHOPIFY_ADMIN_EMAIL / SHOPIFY_ADMIN_PASSWORD in .env. ' +
              'No further attempts were made automatically.'
          );
        }
        if (now - passwordSubmittedAt > 30_000) {
          throw new Error(
            'The password step did not progress to Admin or a verification screen within ' +
              '30s. No further attempts were made automatically; re-run the auth setup.'
          );
        }
        await sleep(750);
        continue;
      }

      const emailInput = await firstVisibleLocator(emailInputCandidates(page), 3_000);
      const passwordInput = await firstVisibleLocator(passwordInputCandidates(page), 3_000);

      if (!emailSubmittedAt) {
        if (emailInput) {
          // Email step (split-page variant, and step 1 of the combined
          // variant): fill the email, then click "Continue with email".
          await emailInput.fill(credentials().email);
          const button = await firstVisibleLocator(emailContinueButtonCandidates(page), 10_000);
          if (!button) {
            throw new Error('The "Continue with email" button was not found on the email screen.');
          }
          if (!announcedEmailStep) {
            announcedEmailStep = true;
            log('Email screen detected; submitting the email step...');
          }
          await button.click();
          emailSubmittedAt = Date.now();
          await sleep(500); // brief settle; the loop re-detects the next screen
          continue;
        }
        if (!passwordInput) {
          await sleep(750);
          continue;
        }
        // Directly on a password screen (remembered account): skip email.
        emailSubmittedAt = now;
      }

      // Password step: reached on the next screen (split variant) or on
      // the same screen after "Continue with email" (combined variant).
      if (passwordInput) {
        // On the combined page the email field is still visible; make sure
        // it holds the address (without ever logging its value).
        if (emailInput) {
          const currentEmail = await emailInput.inputValue().catch(() => '');
          if (!currentEmail) await emailInput.fill(credentials().email);
        }
        log('Password screen detected; submitting the password step...');
        await passwordInput.fill(credentials().password);
        const button = await firstVisibleLocator(passwordSubmitButtonCandidates(page), 10_000);
        if (!button) {
          throw new Error('No visible login/continue button was found on the password screen.');
        }
        await button.click();
        passwordSubmittedAt = Date.now();
        await clearSensitiveFields(page).catch(() => {});
        continue;
      }

      // Email submitted, password screen not shown yet: wait for the
      // transition instead of sleeping a fixed duration.
      if (now - emailSubmittedAt > 45_000) {
        throw new Error(
          'The email step did not progress to a password or verification screen within ' +
            '45s. Re-run the auth setup in a headed browser.'
        );
      }
      await sleep(750);
      continue;
    }

    // 'unknown' - page still loading/transitioning; poll the condition.
    await sleep(750);
  }
}

/** Persists the authenticated browser state for reuse by later test runs. */
async function saveAuthState(page, filePath = AUTH_STATE_FILE) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  await page.context().storageState({ path: filePath });
  log(`Saved authenticated session state to ${path.relative(process.cwd(), filePath)} (contains session cookies - keep it out of git).`);
  return filePath;
}

module.exports = {
  AUTH_STATE_FILE,
  loginToShopifyAdmin,
  detectAuthState,
  verifyExpectedStore,
  waitForManualVerification,
  clearSensitiveFields,
  safeScreenshot,
  saveAuthState,
  // Exported for tests/diagnostics (no sensitive data involved).
  _internals: {
    emailInputCandidates,
    passwordInputCandidates,
    otpInputCandidates,
    emailContinueButtonCandidates,
    passwordSubmitButtonCandidates,
    firstVisibleLocator,
    resolveOptions,
  },
};
