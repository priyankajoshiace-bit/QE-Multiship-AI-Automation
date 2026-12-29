'use strict';

/**
 * Phase 2 (storefront): verify the saved QE Multiship Personal
 * Information configuration on the real storefront.
 *  QE-PI-FE-001  Storefront URL loads
 *  QE-PI-FE-002  Multi-Address Shipping page loads
 *  QE-PI-FE-003  First Name configuration matches Admin
 *  QE-PI-FE-004  Last Name configuration matches Admin
 *  QE-PI-FE-005  Phone Number configuration matches Admin
 *
 * Expected values are read back from the saved Admin configuration
 * (read-only) in this test, then compared with the storefront Shipping
 * Form (label, placeholder, computed color/font-size, required
 * indicator, visibility). No form is submitted, no order/payment.
 *
 * Storefront access: the store is password-protected. If the CDP
 * Chrome profile is already unlocked it is used as-is (new tab);
 * otherwise set STOREFRONT_PASSWORD in .env to unlock automatically.
 * Without either, FE-001 fails with a clear blocked message and the
 * remaining cases stay Not executed (never marked Pass).
 *
 * Reports: test-results/qe-personal-information/storefront-report.{md,json}
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const {
  getCdpBrowserForAuth,
  getOrCreateStorefrontPage,
  waitForStorefrontUnlock,
} = require('../helpers/cdpBrowser');
const { loginToShopifyAdmin } = require('../helpers/shopifyAuth');
const { openQeMultiship } = require('../helpers/qeMultiship');
const { captureObscuredScreenshot } = require('../helpers/qeSettings');
const {
  waitForAppFrameReady,
  openSettingsFrame,
  expandPersonalInformation,
  readFieldConfig,
} = require('../helpers/qePersonalInformation');

// Storefront evidence kept separate from Admin evidence.
const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-personal-information', 'storefront');
const HOME_URL = 'https://qeqastore.myshopify.com/';
const MULTI_URL = 'https://qeqastore.myshopify.com/pages/multi-address-shipping';

const FIELDS = [
  { id: 'QE-PI-FE-003', prefix: 'fname', subTab: 'First Name', tokens: ['modal-first-name', 'fname', 'first_name', 'first-name', 'firstname', 'first name'] },
  { id: 'QE-PI-FE-004', prefix: 'lname', subTab: 'Last Name', tokens: ['modal-last-name', 'lname', 'last_name', 'last-name', 'lastname', 'last name'] },
  { id: 'QE-PI-FE-005', prefix: 'phone', subTab: 'Phone Number', tokens: ['modal-phone', 'phone', 'telephone', 'tel'] },
];

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 400);
  const email = process.env.SHOPIFY_ADMIN_EMAIL;
  if (email) out = out.split(email).join('[redacted]').split(email.toLowerCase()).join('[redacted]');
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) out = out.split(pwd).join('[redacted]');
  return out;
}

function initialResults() {
  return [
    { id: 'QE-PI-FE-001', scenario: 'Storefront URL loads', expected: 'https://qeqastore.myshopify.com/ loads (200, not password page)', actual: '', status: 'Not executed', screenshot: null, error: null },
    { id: 'QE-PI-FE-002', scenario: 'Multi-Address Shipping page loads', expected: `${MULTI_URL} loads (redirects to cart); with cart item + multiship toggle the Shipping Form opens`, actual: '', status: 'Not executed', screenshot: null, error: null },
    ...FIELDS.map((f) => ({
      id: f.id,
      scenario: `${f.subTab} configuration matches Admin (label, placeholder, color, font, required, visibility)`,
      expected: 'All six properties match saved Admin values',
      actual: '',
      status: 'Not executed',
      screenshot: null,
      error: null,
    })),
  ];
}

function renderReport(results, adminExpected, generatedAt) {
  const lines = [
    '# QE Multiship Personal Information - Storefront Report',
    '',
    `Generated: ${generatedAt}`,
    'Store: qeqastore',
    '',
    '## Expected (saved Admin configuration)',
    '',
    '```json',
    JSON.stringify(adminExpected, null, 2),
    '```',
    '',
    '| Test Case ID | Scenario | Expected | Actual | Status | Screenshot | Error |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    const c = (v) => String(v ?? '').replace(/\|/g, '\\|');
    lines.push(`| ${r.id} | ${c(r.scenario)} | ${c(r.expected)} | ${c(r.actual)} | **${r.status}** | ${c(r.screenshot || '-')} | ${c(r.error || '')} |`);
  }
  lines.push('', `Summary: ${results.filter((r) => r.status === 'Pass').length}/${results.length} passed.`);
  return lines.join('\n') + '\n';
}

/** Discovers a storefront form field by label/placeholder/name tokens (read-only). */
async function discoverField(page, field, expected) {
  return page.evaluate(({ tokens, expectedLabel, expectedPlaceholder }) => {
    const clean = (s) => (s || '').trim().replace(/\s+/g, ' ').replace(/\s*\*$/, '');
    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const labelFor = (el) => {
      if (el.labels && el.labels.length) return el.labels[0];
      if (el.id) { try { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return l; } catch {} }
      const wrap = el.closest('label');
      if (wrap) return wrap;
      const group = el.closest('div');
      return group ? group.querySelector('label') : null;
    };
    let best = null;
    for (const el of document.querySelectorAll('input,textarea,select')) {
      if ((el.getAttribute('type') || '').toLowerCase() === 'password') continue;
      const labelEl = labelFor(el);
      const labelText = labelEl ? clean(labelEl.innerText) : '';
      const placeholder = el.getAttribute('placeholder') || '';
      const nameId = `${el.getAttribute('name') || ''} ${el.id || ''}`.toLowerCase();
      let score = 0;
      if (labelText && expectedLabel && labelText.toLowerCase() === expectedLabel.toLowerCase()) score += 50;
      else if (labelText && expectedLabel && labelText.toLowerCase().includes(expectedLabel.toLowerCase())) score += 30;
      if (expectedPlaceholder && placeholder === expectedPlaceholder) score += 25;
      for (const token of tokens) if (nameId.includes(token)) score += 20;
      if (placeholder) score += 5;
      if (score === 0) continue;
      const target = labelEl ? (labelEl.querySelector('span') || labelEl) : null;
      const cs = target ? getComputedStyle(target) : null;
      const candidate = {
        score,
        visible: isVisible(el),
        id: el.id || null,
        name: el.getAttribute('name'),
        type: el.getAttribute('type'),
        placeholder,
        required: el.required === true || el.getAttribute('aria-required') === 'true',
        labelText: labelEl ? clean(labelEl.innerText) : '',
        labelRawText: labelEl ? (labelEl.innerText || '').trim() : '',
        labelColor: cs ? cs.color : null,
        labelFont: cs ? cs.fontSize : null,
      };
      if (!best || candidate.score > best.score) best = candidate;
    }
    return best;
  }, { tokens: field.tokens, expectedLabel: expected.fieldLabel, expectedPlaceholder: expected.placeholderText });
}

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

test.describe('QE Multiship Personal Information storefront', () => {
  test('QE-PI-FE-001..005 storefront matches saved Admin config', async ({ page }, testInfo) => {
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-PI-FE-001';

    const cdp = await getCdpBrowserForAuth();
    const adminPage = cdp ? cdp.page : page;
    const startUrl = adminPage.url();
    let sfPage = null;
    let sfTabCreated = false;
    const adminExpected = {};

    const screenshot = async (fileName, attachName) => {
      const filePath = path.join(OUT_DIR, fileName);
      await captureObscuredScreenshot(sfPage, filePath);
      await testInfo.attach(attachName, { path: filePath, contentType: 'image/png' }).catch(() => {});
      return path.relative(path.resolve(__dirname, '..'), filePath);
    };

    try {
      // Expected values: read back the saved Admin configuration (read-only).
      await loginToShopifyAdmin(adminPage);
      await openQeMultiship(adminPage);
      await waitForAppFrameReady(adminPage);
      await openSettingsFrame(adminPage);
      await expandPersonalInformation(adminPage);
      for (const field of FIELDS) {
        adminExpected[field.prefix] = await readFieldConfig(adminPage, field.prefix);
      }

      // Separate Storefront tab: reused when one already exists in the
      // CDP Chrome (no duplicates per run), otherwise created fresh.
      // The Admin tab above is never navigated to the storefront. In
      // launched-browser fallback a second tab in the same context is
      // used so the Admin page object is likewise never reused.
      if (cdp) {
        const sf = await getOrCreateStorefrontPage(cdp.context);
        sfPage = sf.page;
        sfTabCreated = sf.created;
      } else {
        sfPage = await adminPage.context().newPage();
        sfTabCreated = true;
      }
      // If locked, pause here: the user unlocks manually in this tab
      // (or STOREFRONT_PASSWORD from .env is submitted automatically).
      const unlockIfNeeded = () => waitForStorefrontUnlock(sfPage);

      // QE-PI-FE-001: home loads.
      currentId = 'QE-PI-FE-001';
      const homeResp = await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await unlockIfNeeded();
      await sfPage.waitForTimeout(2_000);
      if (sfPage.url().includes('/password')) throw new Error('Storefront still on password page after unlock attempt.');
      await expect.poll(() => sfPage.title(), { timeout: 15_000 }).not.toBe('');
      byId['QE-PI-FE-001'].status = 'Pass';
      byId['QE-PI-FE-001'].actual = sanitize(
        `HTTP ${homeResp ? homeResp.status() : '?'} at ${sfPage.url().split('?')[0]} (title: "${await sfPage.title()}")`
      );

      // QE-PI-FE-002: multi-address page loads (redirects to /cart);
      // with an item in cart + multiship toggle on, the Shipping Form
      // modal opens (verified live DOM flow). No checkout/order.
      currentId = 'QE-PI-FE-002';
      const multiResp = await sfPage.goto(MULTI_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await unlockIfNeeded();
      await sfPage.waitForTimeout(2_000);
      if (sfPage.url().includes('/password')) throw new Error('Multi-address page redirected to password page.');

      const cartCount = () =>
        sfPage
          .evaluate(async () => {
            const r = await fetch('/cart.js');
            const j = await r.json();
            return j.item_count || 0;
          })
          .catch(() => 0);
      if ((await cartCount()) === 0) {
        // Add the first storefront product so the cart form can render.
        await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await unlockIfNeeded();
        const product = sfPage.locator('a[href*="/products/"]:visible').first();
        await product.click();
        await sfPage.getByRole('button', { name: /add to cart/i }).first().click();
        await expect.poll(cartCount, { timeout: 30_000 }).toBeGreaterThan(0);
      }
      await sfPage.goto('https://qeqastore.myshopify.com/cart', { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await sfPage.waitForTimeout(3_000);

      const inFormMode = () =>
        sfPage.evaluate(() => /Add Recipient Details/.test(document.body.innerText || '')).catch(() => false);
      if (!(await inFormMode())) {
        await sfPage.locator('.qe-ms-cf-toggle:visible').first().click();
        await expect.poll(inFormMode, { timeout: 30_000 }).toBe(true);
      }
      // Open the recipient Shipping Form via the address textarea.
      await sfPage.locator('textarea[placeholder="Click here to add an address"]').first().click();
      const modalFirstName = sfPage.locator('#modal-first-name:visible');
      await expect.poll(async () => (await modalFirstName.count()) > 0, { timeout: 30_000 }).toBe(true);

      byId['QE-PI-FE-002'].status = 'Pass';
      byId['QE-PI-FE-002'].actual = sanitize(
        `HTTP ${multiResp ? multiResp.status() : '?'}; multi-address URL landed on ${sfPage.url().split('?')[0]}; ` +
          'cart item present, multiship toggle on, Shipping Form modal open (#modal-first-name visible).'
      );

      // QE-PI-FE-003..005: per-field comparison with saved Admin values.
      for (const field of FIELDS) {
        currentId = field.id;
        const entry = byId[field.id];
        const expected = adminExpected[field.prefix];
        try {
          const found = await discoverField(sfPage, field, expected);
          const failures = [];
          if (!expected.display) {
            if (found && found.visible) failures.push('field should be hidden but is visible');
          } else if (!found || !found.visible) {
            failures.push('field not found/visible on storefront');
          } else {
            if (found.labelText.toLowerCase() !== String(expected.fieldLabel || '').toLowerCase()) {
              failures.push(`label "${found.labelText}" != "${expected.fieldLabel}"`);
            }
            if (String(expected.placeholderText || '') !== '') {
              if (found.placeholder !== expected.placeholderText) {
                failures.push(`placeholder "${found.placeholder}" != "${expected.placeholderText}"`);
              }
            }
            // Empty configured placeholder: storefront renders '' (modal)
            // or an app default - both faithfully reflect the saved Admin
            // value; a non-empty mismatch above is the failure case.
            const expectedRgb = hexToRgb(expected.labelTextColor);
            if (expectedRgb && found.labelColor !== expectedRgb) {
              failures.push(`label color ${found.labelColor} != ${expectedRgb} (${expected.labelTextColor})`);
            }
            if (found.labelFont !== `${expected.fontSize}px`) {
              failures.push(`label font ${found.labelFont} != ${expected.fontSize}px`);
            }
            const hasIndicator = found.labelRawText.includes('*') || found.required;
            if (Boolean(expected.required) !== hasIndicator) {
              failures.push(`required indicator mismatch (expected ${expected.required}, label="${found.labelRawText}", requiredAttr=${found.required})`);
            }
          }
          const shot = await screenshot(`storefront-pi-${field.prefix}.png`, `${field.id} ${field.subTab}`).catch(() => null);
          entry.screenshot = shot;
          if (failures.length) {
            entry.status = 'Fail';
            entry.actual = sanitize(found ? JSON.stringify(found) : 'field not found');
            entry.error = sanitize(failures.join('; '));
          } else {
            entry.status = 'Pass';
            entry.actual = sanitize(
              expected.display
                ? `label="${found.labelText}" placeholder="${found.placeholder}" color=${found.labelColor} font=${found.labelFont} required=${expected.required} visible=true`
                : 'hidden as configured'
            );
          }
        } catch (error) {
          entry.status = 'Fail';
          entry.error = sanitize(error && error.message ? error.message : error);
          entry.actual = sanitize(entry.actual || 'Not verified');
        }
      }
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Fail';
        byId[currentId].actual = 'Not verified';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
      }
    } finally {
      const generatedAt = new Date().toISOString();
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const jsonPath = path.join(OUT_DIR, 'storefront-report.json');
      const mdPath = path.join(OUT_DIR, 'storefront-report.md');
      fs.writeFileSync(jsonPath, JSON.stringify({ generatedAt, store: 'qeqastore', adminExpected, results }, null, 2));
      fs.writeFileSync(mdPath, renderReport(results, adminExpected, generatedAt));
      await testInfo.attach('QE Personal Information storefront report (Markdown)', { path: mdPath, contentType: 'text/markdown' }).catch(() => {});
      await testInfo.attach('QE Personal Information storefront report (JSON)', { path: jsonPath, contentType: 'application/json' }).catch(() => {});

      // Keep BOTH tabs open: the Storefront tab (reused next run, session
      // preserved in the Chrome profile) and the Admin tab. Never close
      // the manually authenticated Chrome or its Storefront tab here.
      if (sfPage) {
        console.log('[Storefront] Keeping the Storefront tab open (separate from the Admin tab).');
      }
      if (cdp) {
        if (startUrl && adminPage.url() !== startUrl) {
          await adminPage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
        }
        await cdp.disconnect();
      }
    }

    const failed = results.filter((r) => r.status !== 'Pass');
    expect(
      failed.length,
      `QE Personal Information storefront incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
