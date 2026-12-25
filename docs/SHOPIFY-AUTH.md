# Permanent Shopify Admin Authentication Workflow

Reusable login state machine for every future Admin automation test in this
repo. Implemented in `helpers/shopifyAuth.js` (core), `helpers/qeMultiship.js`
(Apps → QE Multiship) and wired into Playwright via `playwright.config.js` +
`tests/auth.setup.js`.

## How to run

```powershell
npm run auth                  # authenticate + save session (playwright/.auth/shopify.json)
npm test                      # auth setup, then all tests reusing the saved session
npm run test:qe-multiship     # only the QE Multiship dashboard test
```

First run opens a **headed** Chromium window. Later runs reuse the saved
session and only re-login if Shopify has expired it.

### Option: your own Chrome over CDP (port 9222)

If Chrome is already running with remote debugging, the auth setup drives
that browser instead (`helpers/cdpBrowser.js#getCdpBrowserForAuth`):

```powershell
# Start a dedicated automation Chrome (once; log in to Shopify in it if needed)
& "C:\Program Files\Google\Chrome\Application\chrome.exe" `
  --remote-debugging-port=9222 `
  --user-data-dir="$env:LOCALAPPDATA\qeqa-chrome-profile"

npm run auth    # auto-detects http://localhost:9222
```

- Mode is controlled by `PW_USE_CDP` / `CDP_ENDPOINT_URL` in `.env`:
  unset = **auto** (CDP when reachable, launched browser otherwise),
  `true` = require CDP, `false` = never use CDP.
- An existing Shopify tab in that Chrome is reused as-is (not reloaded);
  otherwise a new tab is opened for automation and closed afterwards.
  **Your Chrome is never closed** — `browser.close()` is deliberately
  never called over CDP; the helper only disconnects.
- If that Chrome is already logged in, no credentials are read at all;
  the session cookies are exported to `playwright/.auth/shopify.json`
  for the dependent tests.
- The live Chrome on 9222 was verified end-to-end: the existing
  `admin.shopify.com/store/qeqastore` tab detects as authenticated, its
  storage state exports cleanly (10 cookies), the full suite passes, and
  Chrome is still running afterwards (disconnect never closes it).

## The flow

1. Navigate to `ADMIN_URL` (default `https://admin.shopify.com/store/qeqastore/`).
2. **Email screen** — detect the email field, fill `SHOPIFY_ADMIN_EMAIL` from
   `.env`, click the visible **Continue with email** button, wait for the
   next screen (condition-based polling, not a fixed sleep).
3. **Password screen** — if a password field is displayed (same page or the
   next one — both variants exist, so this is re-detected, never assumed),
   fill `SHOPIFY_ADMIN_PASSWORD` and click the actual visible
   Log in / Continue submit button.
3b. **Remembered account** — with a partial/remembered session (e.g.
   cookies imported into a fresh browser) Shopify may show "Choose an
   account" (`/select`) instead of credential fields. The workflow clicks
   the saved account matching `SHOPIFY_ADMIN_EMAIL` (compared in memory,
   never logged); if none matches it pauses for manual selection.
4. **OTP / email verification** — if Shopify requests a code, the test
   **pauses with the browser open**: no reload, no guessed/generated/bypassed
   codes, no repeated submissions. Complete the verification manually;
   automation resumes by itself when the authenticated Admin is detected
   (window: `SHOPIFY_MANUAL_AUTH_TIMEOUT_MS`, default 5 min — email delivery
   can be slow).
5. **Verification** — success means an authenticated Admin on host
   `admin.shopify.com` with visible Admin navigation *and* store handle
   `qeqastore` in the URL. Clicking the login button is never treated as
   success.
6. **QE Multiship** — Apps → QE Multiship, then verify the `/apps/` dashboard
   URL and visible Multiship content (embedded-app iframes are checked too).

## Verified live DOM facts (Dec 2026, headed Chromium, no credentials entered)

- Headless Chromium is stopped by a Shopify security check
  ("Just a moment… / Your connection needs to be verified") that never
  clears headless — **run headed** (`PW_HEADLESS=false` is the default
  outside CI). The workflow waits for this check to clear on its own; it
  never attempts to bypass it.
- Unauthenticated visits redirect to `accounts.shopify.com/lookup?…`.
- Email input: `input#account_email`, `name="account[email]"`, `type="email"`.
- Password input: `input#account_password`, `name="account[password]"`,
  `type="password"` — present on the same page in the current variant.
- Primary button: `button[name="commit"][type="submit"]` →
  "Continue with email". The passkey button is `type="button"` and is
  deliberately excluded from submit-button fallbacks.

Locators try several strategies in order and take the first *visible*
match, so markup changes degrade gracefully.

## Configuration (`.env`, see `.env.example`)

| Variable | Meaning |
|---|---|
| `SHOPIFY_ADMIN_EMAIL` | Admin login email (read lazily, never logged) |
| `SHOPIFY_ADMIN_PASSWORD` | Admin login password (read lazily, never logged) |
| `ADMIN_URL` | Store Admin entry URL |
| `SHOPIFY_MANUAL_AUTH_TIMEOUT_MS` | Manual OTP window, 60s–15min (default 300000) |
| `PW_HEADLESS` | `true`/`false`; default headed outside CI |
| `PW_USE_CDP` | Chrome-over-CDP mode: unset (auto) / `true` (require) / `false` (off) |
| `CDP_ENDPOINT_URL` | DevTools endpoint, default `http://localhost:9222` (setting it implies require-CDP) |
| `PW_SCREENSHOT=1` | Enable the QE Multiship evidence screenshot |

## Security rules (enforced in code)

- Credentials/OTPs/tokens are never printed, saved in test code, or written
  to reports. Missing-variable errors name the variable only.
- Playwright `screenshot`, `video` and `trace` are **off** by default
  (they can capture typed secrets). The only screenshot path is
  `safeScreenshot()`, which clears sensitive fields first. State files live
  in `playwright/.auth/` (git-ignored) and contain session cookies only.
- Password is submitted at most once per run; after submission the workflow
  only observes (Admin / OTP / error), it never resubmits.
- OTP screens are never auto-filled. Security checks are never bypassed.

## Reusing in a new test

```js
const { test, expect } = require('@playwright/test');
const { loginToShopifyAdmin } = require('../helpers/shopifyAuth');
const { getAdminUrl } = require('../helpers/env');

test('example', async ({ page }) => {
  await page.goto(getAdminUrl());
  await loginToShopifyAdmin(page); // no-op fast path if already authenticated
  // ... your Admin automation
});
```

Tests in the default `chromium` project automatically reuse the session
saved by `tests/auth.setup.js`.

## Troubleshooting

- **Stuck on "Just a moment…"** → run headed (`PW_HEADLESS=false`); headless
  cannot pass Shopify's check.
- **OTP email not arriving** → wait; the manual window is 5 min by default
  (`SHOPIFY_MANUAL_AUTH_TIMEOUT_MS=600000` to extend). The page is not
  reloaded while waiting.
- **"Shopify rejected the login"** → check the credentials in `.env`;
  the workflow stops after one attempt instead of retrying.
- **Session expired/fire stale state** → delete `playwright/.auth/shopify.json`
  and run `npm run auth`.
- **Locator drift after a Shopify redesign** → update the candidate lists at
  the top of `helpers/shopifyAuth.js` / `helpers/qeMultiship.js` (first
  visible match wins).
