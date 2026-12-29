'use strict';

/**
 * Dynamic random available-product selection + Multiship dummy-address
 * submission (storefront only, dedicated CDP tab - Admin tab untouched).
 *
 *  QE-RAND-001  Inspect listings (record all, Sold Out skipped)
 *  QE-RAND-002  Randomly select 2 distinct available products,
 *               re-verified on their detail pages (seed not recorded
 *               by user decision; selected names are recorded)
 *  QE-RAND-003  Add first selected product (verified via /cart.js)
 *  QE-RAND-004  Add second selected product (verified via /cart.js)
 *  QE-SHIP-001  Cart contents + Multiship toggle
 *  QE-SHIP-002  Open Shipping Form for the first product
 *  QE-SHIP-003  Country dropdown: options + select India
 *  QE-SHIP-004  State refresh + select Gujarat
 *  QE-SHIP-005  PIN 380001 accepted
 *  QE-SHIP-006  Invalid PIN handling (observed, then corrected)
 *  QE-SHIP-007  Required Country/State cannot be left unselected
 *  QE-SHIP-008  Country change refreshes State / clears invalid state
 *  QE-SHIP-009  Fill all dummy data; verify Country/State/PIN; screenshot
 *  QE-SHIP-010  Submit dummy form; verify address association. No order.
 *
 * Reports/screenshots: test-results/qe-multiship-random-products/
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const {
  getCdpBrowserForAuth,
  getOrCreateStorefrontPage,
  waitForStorefrontUnlock,
} = require('../helpers/cdpBrowser');
const { captureObscuredScreenshot } = require('../helpers/qeSettings');
const { getCartItems } = require('../helpers/storefrontProducts');
const { setupTwoProductCart } = require('../helpers/qeShippingForm');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-multiship-random-products');
const HOME_URL = 'https://qeqastore.myshopify.com/';

// Approved dummy data (no real personal information).
const DUMMY = {
  firstName: 'Test',
  lastName: 'User',
  company: 'Test Company',
  street: '123 Test Street',
  apartment: 'Apt 1',
  city: 'Ahmedabad',
  phone: '9876543210',
  country: 'India',
  state: 'Gujarat',
  pin: '380001',
  invalidPin: '123',
  additional: {
    text: 'TestText',
    number: '123',
    email: 'test@example.com',
    textarea: 'Test address note',
    date: '2026-01-01',
  },
};

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) out = out.split(pwd).join('[redacted]');
  return out;
}

function initialResults() {
  const defs = [
    ['QE-RAND-001', 'Inspect product listings; record inspected/sold-out/available'],
    ['QE-RAND-002', 'Randomly select two distinct available products; detail-page re-verification'],
    ['QE-RAND-003', 'Add first selected product to cart (verified)'],
    ['QE-RAND-004', 'Add second selected product to cart (verified, distinct)'],
    ['QE-SHIP-001', 'Cart shows both products; enable Multiship toggle'],
    ['QE-SHIP-002', 'Open Shipping Form for the first product'],
    ['QE-SHIP-003', 'Country dropdown options listed; select India'],
    ['QE-SHIP-004', 'State options refresh for India; select Gujarat'],
    ['QE-SHIP-005', 'PIN 380001 accepted for Gujarat, India'],
    ['QE-SHIP-006', 'Invalid PIN handled by app validation (then corrected)'],
    ['QE-SHIP-007', 'Required Country/State cannot be left unselected (submit blocked)'],
    ['QE-SHIP-008', 'Changing country refreshes State and clears invalid previous State'],
    ['QE-SHIP-009', 'Fill all dummy data; verify Country/State/PIN; completed-form screenshot'],
    ['QE-SHIP-010', 'Submit dummy form; verify address association with first product'],
    ['QE-SHIP-011', 'Open Shipping Form for the second product'],
    ['QE-SHIP-012', 'Fill dummy data for second product (Country -> State -> PIN); verify before submit'],
    ['QE-SHIP-013', 'Submit second product form; verify its address association'],
    ['QE-SHIP-014', 'Final cart: exactly two products, both with assigned addresses'],
  ];
  return defs.map(([id, scenario]) => ({
    id, scenario, expected: '', actual: '', status: 'Not executed', screenshot: null, error: null,
  }));
}

function renderReport(results, meta, generatedAt) {
  const lines = [
    '# QE Multiship - Random Available Products + Shipping Form Report',
    '',
    `Generated: ${generatedAt}`,
    '',
    '## Selection summary',
    '',
    '```json',
    JSON.stringify(meta, null, 2),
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

test.describe('QE Multiship random available products + shipping form', () => {
  test('QE-RAND/SHIP dynamic selection, multiship dummy address submit', async ({ page }, testInfo) => {
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-RAND-001';
    const meta = { inspected: [], soldOutSkipped: [], availableOnListing: [], detailSkipped: [], selected: [] };

    const cdp = await getCdpBrowserForAuth();
    const adminPage = cdp ? cdp.page : page; // never navigated to the storefront
    const startUrl = adminPage.url();
    let sfPage = null;

    const shot = async (fileName, attachName) => {
      const filePath = path.join(OUT_DIR, fileName);
      fs.mkdirSync(OUT_DIR, { recursive: true });
      await sfPage.screenshot({ path: filePath, timeout: 60_000 }).catch(async () => {
        await captureObscuredScreenshot(sfPage, filePath);
      });
      await testInfo.attach(attachName, { path: filePath, contentType: 'image/png' }).catch(() => {});
      return path.relative(path.resolve(__dirname, '..'), filePath);
    };
    const pass = (id, actual, expectedText) => {
      byId[id].status = 'Pass';
      byId[id].actual = sanitize(actual);
      if (expectedText) byId[id].expected = expectedText;
    };
    const fail = (id, error) => {
      byId[id].status = 'Fail';
      byId[id].error = sanitize(error && error.message ? error.message : error);
      if (!byId[id].actual) byId[id].actual = 'Not verified';
    };

    try {
      // Dedicated Storefront tab (reused if present; Admin tab untouched).
      if (cdp) {
        sfPage = (await getOrCreateStorefrontPage(cdp.context)).page;
      } else {
        sfPage = await adminPage.context().newPage();
      }

      await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitForStorefrontUnlock(sfPage);
      // QE-RAND-001/002: guarded exactly-two setup. Reuses an existing
      // exactly-two cart without re-adding; otherwise clears and adds
      // two detail-verified products with an attempt limit and
      // per-add multiship-row verification (see setupTwoProductCart).
      currentId = 'QE-RAND-001';
      const setup = await setupTwoProductCart(sfPage);
      const listings = setup.listings || [];
      meta.inspected = listings.map((p) => p.handle);
      meta.soldOutSkipped = listings.filter((p) => p.soldOutListing).map((p) => p.handle);
      meta.availableOnListing = listings.filter((p) => !p.soldOutListing).map((p) => p.handle);
      meta.detailSkipped = setup.skippedDetail || [];
      meta.selected = setup.added.map((a) => a.name);
      meta.reusedExistingCart = !!setup.reused;
      pass(
        'QE-RAND-001',
        setup.reused
          ? `Existing exactly-two cart reused without re-adding: [${meta.selected.join(' | ')}].`
          : `Inspected ${listings.length} distinct products; sold out/skipped: [${meta.soldOutSkipped.join(', ')}]; available on listing: ${meta.availableOnListing.length}.`,
        'All listed products inspected; sold-out evidence recorded (or existing two-product cart reused)'
      );
      currentId = 'QE-RAND-002';
      const added = setup.added;
      for (const a of added) {
        if (a.screenshotDetail) {
          await testInfo.attach(`Selected product ${a.name}`, { path: a.screenshotDetail, contentType: 'image/png' }).catch(() => {});
        }
      }
      pass(
        'QE-RAND-002',
        `Selected (detail-verified): [${added.map((a) => a.name).join(' | ')}]; detail-skipped: [${meta.detailSkipped.join(', ') || 'none'}].`,
        'Two distinct detail-verified available products'
      );
      byId['QE-RAND-003'].status = 'Pass';
      byId['QE-RAND-003'].actual = sanitize(
        setup.reused
          ? `Cart already contains "${added[0].cartItem.title}" x${added[0].cartItem.quantity} (reused, not re-added).`
          : `Added "${added[0].cartItem.title}" x${added[0].cartItem.quantity}.`
      );
      byId['QE-RAND-003'].screenshot = added[0].screenshotDetail
        ? path.relative(path.resolve(__dirname, '..'), added[0].screenshotDetail)
        : null;
      byId['QE-RAND-004'].status = 'Pass';
      byId['QE-RAND-004'].actual = sanitize(
        setup.reused
          ? `Cart already contains "${added[1].cartItem.title}" x${added[1].cartItem.quantity} (reused, distinct from first).`
          : `Added "${added[1].cartItem.title}" x${added[1].cartItem.quantity} (distinct from first).`
      );
      byId['QE-RAND-004'].screenshot = added[1].screenshotDetail
        ? path.relative(path.resolve(__dirname, '..'), added[1].screenshotDetail)
        : null;
      meta.cartAfterAdds = await getCartItems(sfPage);

      // QE-SHIP-001/002: cart + toggle + open address form for first product.
      currentId = 'QE-SHIP-001';
      await sfPage.goto('https://qeqastore.myshopify.com/cart', { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await sfPage.waitForTimeout(3_000);
      const cartNow = await getCartItems(sfPage);
      const cartTitles = cartNow.items.map((i) => `${i.title} x${i.quantity}`);
      // STRICT exactly-two verification (correction): exactly 2 distinct
      // line items, quantity 1 each, names matching the two selected
      // products - any more/fewer is a hard failure, never silently continue.
      const strictProblems = [];
      if (cartNow.items.length !== 2) strictProblems.push(`expected exactly 2 line items, found ${cartNow.items.length}`);
      if (cartNow.count !== 2) strictProblems.push(`expected cart count 2, found ${cartNow.count}`);
      const matchedHandles = new Set();
      for (const a of added) {
        const hit = cartNow.items.find((i) => i.title.toLowerCase().includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(i.title.toLowerCase()));
        if (!hit) strictProblems.push(`selected product "${a.name}" missing from cart`);
        else if (hit.quantity !== 1) strictProblems.push(`"${hit.title}" quantity is ${hit.quantity}, expected 1`);
        else matchedHandles.add(hit.title);
      }
      if (matchedHandles.size !== 2) strictProblems.push(`expected 2 distinct matched products, matched ${matchedHandles.size}`);
      if (strictProblems.length) {
        fail('QE-SHIP-001', new Error(`Strict two-product cart check failed: ${strictProblems.join('; ')}. Cart: ${JSON.stringify(cartNow)}`));
        throw new Error('STOP: cart is not exactly the two selected products (qty 1 each).');
      }
      const inFormMode = () =>
        sfPage.evaluate(() => /Add Recipient Details/.test(document.body.innerText || '')).catch(() => false);
      if (!(await inFormMode())) {
        await sfPage.locator('.qe-ms-cf-toggle:visible').first().click();
        await expect.poll(inFormMode, { timeout: 30_000 }).toBe(true);
      }
      pass('QE-SHIP-001', `Exactly 2 distinct line items, qty 1 each: [${cartTitles.join(' | ')}]; Multiship toggle on (Add Recipient Details visible).`, 'Exactly the two selected products in cart; toggle enabled');
      meta.cartVerified = cartNow;

      currentId = 'QE-SHIP-002';
      // Per-product row resolution: each cart row has its own checkbox +
      // FULL ADDRESS textarea; match by the product title in the row.
      const textareaIndexFor = async (productName) =>
        sfPage
          .evaluate((name) => {
            const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const tas = [...document.querySelectorAll('textarea[placeholder="Click here to add an address"]')].filter(vis);
            for (let i = 0; i < tas.length; i += 1) {
              let n = tas[i];
              for (let d = 0; d < 8 && n; d += 1) {
                if ((n.innerText || '').includes(name)) return i;
                n = n.parentElement;
              }
            }
            return tas.length ? 0 : -1;
          }, productName)
          .catch(() => -1);
      const checkRowFor = async (productName) => {
        const info = await sfPage
          .evaluate((name) => {
            const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const cbs = [...document.querySelectorAll('input[type="checkbox"]')].filter(vis);
            for (let i = 0; i < cbs.length; i += 1) {
              let n = cbs[i];
              for (let d = 0; d < 8 && n; d += 1) {
                if ((n.innerText || '').includes(name)) return { index: i, checked: cbs[i].checked };
                n = n.parentElement;
              }
            }
            return null;
          }, productName)
          .catch(() => null);
        if (info && !info.checked) {
          await sfPage.locator('input[type="checkbox"]:visible').nth(info.index).click({ force: true }).catch(() => {});
          await sfPage.waitForTimeout(800);
        }
      };
      const openModal = async (productName) => {
        await checkRowFor(productName);
        const idx = await textareaIndexFor(productName);
        await sfPage.locator('textarea[placeholder="Click here to add an address"]').nth(idx < 0 ? 0 : idx).click();
        await expect
          .poll(async () => (await sfPage.locator('#modal-first-name:visible').count()) > 0, { timeout: 30_000 })
          .toBe(true);
      };
      await openModal(added[0].name);
      pass('QE-SHIP-002', 'Shipping Form modal open for first product (#modal-first-name visible).', 'Shipping form displayed');

      const countrySel = sfPage.locator('#aqe_ms_country');
      const stateSel = sfPage.locator('#aqe_ms_state');
      const pinInput = sfPage.locator('#aqe_ms_zippostalcode');
      const stateOptions = () =>
        stateSel.evaluate((s) => [...s.options].map((o) => o.textContent.trim())).catch(() => []);
      const pinObservation = () =>
        pinInput
          .evaluate((el) => ({
            value: el.value,
            valid: el.checkValidity(),
            message: el.validationMessage || '',
            ariaInvalid: el.getAttribute('aria-invalid'),
          }))
          .catch(() => null);

      // Shared modal fill (Country -> State -> PIN -> core fields ->
      // additional fields), used for BOTH products. Assumes modal open.
      const fillModalCore = async () => {
        await countrySel.selectOption({ label: DUMMY.country });
        await expect
          .poll(async () => (await stateOptions()).some((o) => o.toLowerCase() === DUMMY.state.toLowerCase()), { timeout: 20_000 })
          .toBe(true);
        await stateSel.selectOption({ label: DUMMY.state });
        await pinInput.click();
        await pinInput.fill(DUMMY.pin);
        await sfPage.locator('#modal-first-name').fill(DUMMY.firstName);
        await sfPage.locator('#modal-last-name').fill(DUMMY.lastName);
        await sfPage.locator('#modal-company').fill(DUMMY.company);
        await sfPage.locator('#modal-street').fill(DUMMY.street);
        await sfPage.locator('#modal-apartment').fill(DUMMY.apartment);
        await sfPage.locator('#modal-suburb').fill(DUMMY.city);
        await sfPage.locator('#modal-phone').fill(DUMMY.phone);
        const fillIf = async (selector, action) => {
          const loc = sfPage.locator(selector).first();
          if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) await action(loc).catch(() => {});
        };
        await fillIf('#modal-additional-0', (l) => l.fill(DUMMY.additional.text));
        await fillIf('#modal-additional-1', (l) => l.fill(DUMMY.additional.number));
        await fillIf('#modal-additional-2', (l) => l.fill(DUMMY.additional.email));
        await fillIf('#modal-additional-3', (l) => l.fill(DUMMY.additional.textarea));
        await fillIf('#modal-additional-4', (l) => l.check({ force: true }));
        await fillIf('#modal-additional-5', (l) => l.fill(DUMMY.additional.date));
        await fillIf('#modal-additional-6-0', (l) => l.check({ force: true }));
        await fillIf('#modal-additional-7', async (l) => {
          const firstReal = await l.evaluate((s) => [...s.options].find((o) => o.value)?.value).catch(() => null);
          if (firstReal) await l.selectOption(firstReal);
        });
        const verify = {
          country: await countrySel.inputValue(),
          state: await stateSel.inputValue(),
          pin: await pinInput.inputValue(),
          firstName: await sfPage.locator('#modal-first-name').inputValue(),
          lastName: await sfPage.locator('#modal-last-name').inputValue(),
          phone: await sfPage.locator('#modal-phone').inputValue(),
        };
        const ok =
          verify.country === DUMMY.country &&
          verify.state === DUMMY.state &&
          verify.pin === DUMMY.pin &&
          verify.firstName === DUMMY.firstName &&
          verify.lastName === DUMMY.lastName &&
          verify.phone === DUMMY.phone;
        if (!ok) throw new Error(`Completed-form verification mismatch: ${JSON.stringify(verify)}`);
        return verify;
      };

      // Submit via DOM click (hit-target intercepted for mouse clicks),
      // verify association in that product's FULL ADDRESS textarea, close
      // modal, and re-verify the association persists.
      const submitModalAndVerify = async (productName) => {
        const clicked = await sfPage
          .evaluate(() => {
            const b = [...document.querySelectorAll('.qe-modal-btn-primary')].find((x) =>
              /^\s*Submit1\s*$/i.test(x.innerText || '')
            );
            if (!b) return false;
            b.click();
            return true;
          })
          .catch(() => false);
        if (!clicked) throw new Error('Modal Submit1 button (.qe-modal-btn-primary) not found/clickable.');
        const readTextarea = async () => {
          const idx = await textareaIndexFor(productName);
          return sfPage
            .locator('textarea[placeholder="Click here to add an address"]')
            .nth(idx < 0 ? 0 : idx)
            .inputValue()
            .catch(() => '');
        };
        await expect
          .poll(async () => {
            const v = await readTextarea();
            return v.includes(DUMMY.street) && v.includes(DUMMY.city) && v.includes(DUMMY.pin);
          }, { timeout: 30_000 })
          .toBe(true);
        const associatedValue = await readTextarea();
        await sfPage
          .evaluate(() => {
            const b = [...document.querySelectorAll('.qe-modal-btn-secondary')].find((x) =>
              /testcancel/i.test(x.innerText || '')
            );
            if (b) b.click();
          })
          .catch(() => {});
        await sfPage.waitForTimeout(2_000);
        const persistedValue = await readTextarea();
        if (!persistedValue.includes(DUMMY.street)) {
          throw new Error(`Address association lost after closing modal: "${persistedValue.slice(0, 120)}"`);
        }
        return { associatedValue, persistedValue };
      };

      // QE-SHIP-003: country options + India.
      currentId = 'QE-SHIP-003';
      try {
        const countryOptions = await countrySel.evaluate((s) => [...s.options].map((o) => o.textContent.trim()));
        if (!countryOptions.some((o) => o.toLowerCase() === 'india')) throw new Error('India option not present in Country dropdown.');
        await countrySel.selectOption({ label: DUMMY.country });
        await expect.poll(async () => countrySel.inputValue(), { timeout: 10_000 }).toBe(DUMMY.country);
        pass('QE-SHIP-003', `Country options: ${countryOptions.length} (India present); selected "${DUMMY.country}".`, 'India selectable and verified');
      } catch (e) { fail('QE-SHIP-003', e); }

      // QE-SHIP-004: state refresh + Gujarat.
      currentId = 'QE-SHIP-004';
      try {
        await expect
          .poll(async () => (await stateOptions()).some((o) => o.toLowerCase() === 'gujarat'), { timeout: 20_000 })
          .toBe(true);
        const refreshed = await stateOptions();
        await stateSel.selectOption({ label: DUMMY.state });
        await expect.poll(async () => stateSel.inputValue(), { timeout: 10_000 }).toBe(DUMMY.state);
        pass('QE-SHIP-004', `State refreshed to ${refreshed.length} options for India; selected "${DUMMY.state}".`, 'Gujarat selectable after refresh');
      } catch (e) { fail('QE-SHIP-004', e); }

      // QE-SHIP-005: valid PIN.
      currentId = 'QE-SHIP-005';
      try {
        await pinInput.click();
        await pinInput.fill(DUMMY.pin);
        await pinInput.press('Tab');
        await sfPage.waitForTimeout(1_500);
        const obs = await pinObservation();
        if (!obs || obs.value !== DUMMY.pin) throw new Error(`PIN not retained: ${JSON.stringify(obs)}`);
        pass('QE-SHIP-005', `PIN "${obs.value}" retained; validity=${obs.valid}.`, '380001 accepted for Gujarat, India');
      } catch (e) { fail('QE-SHIP-005', e); }

      // QE-SHIP-006: invalid PIN observation, then restore valid PIN.
      currentId = 'QE-SHIP-006';
      try {
        await pinInput.click();
        await pinInput.fill(DUMMY.invalidPin);
        await pinInput.press('Tab');
        await sfPage.waitForTimeout(2_000);
        const obs = await pinObservation();
        const errorText = await sfPage
          .evaluate(() => {
            const el = document.getElementById('aqe_ms_zippostalcode');
            const container = el ? el.closest('div') : null;
            return container ? (container.innerText || '').replace(/\s+/g, ' ').slice(0, 200) : '';
          })
          .catch(() => '');
        const handled =
          obs && (obs.valid === false || obs.message || obs.ariaInvalid === 'true' || /invalid|valid|pin code|zip code/i.test(errorText.replace(/ZIP CODE \*/i, '')));
        await pinInput.click();
        await pinInput.fill(DUMMY.pin);
        await pinInput.press('Tab');
        await sfPage.waitForTimeout(1_000);
        const restored = await pinObservation();
        if (!handled) {
          throw new Error(`No validation signal observed for invalid PIN (obs=${JSON.stringify(obs)}, container="${errorText}").`);
        }
        pass('QE-SHIP-006', `Invalid PIN "${DUMMY.invalidPin}" flagged (valid=${obs.valid}, msg="${obs.message}"); restored to "${restored.value}".`, 'Invalid PIN handled by app validation');
      } catch (e) { fail('QE-SHIP-006', e); }

      // QE-SHIP-007: required dropdowns cannot be left unselected.
      currentId = 'QE-SHIP-007';
      try {
        await countrySel.selectOption({ index: 0 });
        await stateSel.selectOption({ index: 0 }).catch(() => {});
        await sfPage.getByRole('button', { name: /^\s*Submit1\s*$/i }).first().click();
        await sfPage.waitForTimeout(2_500);
        const modalStillOpen = (await sfPage.locator('#modal-first-name:visible').count()) > 0;
        if (!modalStillOpen) throw new Error('Modal closed/submitted despite unselected required Country/State.');
        pass('QE-SHIP-007', 'Submit with Country/State unselected was blocked (modal stayed open).', 'Required dropdowns enforced');
      } catch (e) { fail('QE-SHIP-007', e); }

      // QE-SHIP-008: country change refreshes states + clears invalid state.
      currentId = 'QE-SHIP-008';
      try {
        if ((await sfPage.locator('#modal-first-name:visible').count()) === 0) await openModal(added[0].name);
        await countrySel.selectOption({ label: DUMMY.country });
        await expect
          .poll(async () => (await stateOptions()).some((o) => o.toLowerCase() === 'gujarat'), { timeout: 20_000 })
          .toBe(true);
        await stateSel.selectOption({ label: DUMMY.state });
        await countrySel.selectOption({ label: 'Canada' });
        await sfPage.waitForTimeout(2_000);
        const canadaStates = await stateOptions();
        const stateAfterChange = await stateSel.inputValue().catch(() => '');
        if (canadaStates.some((o) => o.toLowerCase() === 'gujarat')) throw new Error('Gujarat still present after switching to Canada.');
        if (stateAfterChange === DUMMY.state) throw new Error('Invalid previous State (Gujarat) was retained after country change.');
        await countrySel.selectOption({ label: DUMMY.country });
        await expect
          .poll(async () => (await stateOptions()).some((o) => o.toLowerCase() === 'gujarat'), { timeout: 20_000 })
          .toBe(true);
        await stateSel.selectOption({ label: DUMMY.state });
        pass('QE-SHIP-008', `Canada refreshed State options (${canadaStates.length}, no Gujarat, selected=""); back to India/Gujarat selected.`, 'Dependent refresh + invalid state cleared');
      } catch (e) { fail('QE-SHIP-008', e); }

      // QE-SHIP-009: fill all dummy data, verify dropdowns/PIN, screenshot.
      currentId = 'QE-SHIP-009';
      try {
        if ((await sfPage.locator('#modal-first-name:visible').count()) === 0) await openModal(added[0].name);
        const verify = await fillModalCore();
        const completedShot = await shot('shipping-form-completed-p1.png', 'QE-SHIP-009 completed form (product 1)');
        byId['QE-SHIP-009'].screenshot = completedShot;
        pass('QE-SHIP-009', `Country=${verify.country}, State=${verify.state}, PIN=${verify.pin}, First=${verify.firstName}, Last=${verify.lastName}, Phone=${verify.phone}; screenshot captured.`, 'All dummy values verified before submit');
      } catch (e) { fail('QE-SHIP-009', e); }

      // QE-SHIP-010: submit modal + verify association with first product.
      // Verified live: the modal's Submit1 (type=button, hit-target is
      // intercepted by the map canvas for real mouse clicks) must be
      // DOM-clicked; it associates the address into the FULL ADDRESS
      // textarea value while the modal may stay open. Association is
      // therefore asserted on the textarea value, then the modal is
      // closed via TestCancel1 and the association re-checked.
      currentId = 'QE-SHIP-010';
      try {
        const { associatedValue, persistedValue } = await submitModalAndVerify(added[0].name);
        const afterShot = await shot('shipping-form-submitted-p1.png', 'QE-SHIP-010 after submit (product 1)');
        byId['QE-SHIP-010'].screenshot = afterShot;
        pass('QE-SHIP-010', `FULL ADDRESS textarea after submit: "${associatedValue.slice(0, 160)}"; retained after modal close.`, 'Dummy address associated with first product; no order placed');
        meta.associationP1 = { textareaAfterSubmit: associatedValue.slice(0, 300), textareaAfterClose: persistedValue.slice(0, 300) };
      } catch (e) { fail('QE-SHIP-010', e); }

      // QE-SHIP-011..014: second product address assignment + final cart.
      currentId = 'QE-SHIP-011';
      try {
        if ((await sfPage.locator('#modal-first-name:visible').count()) > 0) {
          await sfPage
            .evaluate(() => {
              const b = [...document.querySelectorAll('.qe-modal-btn-secondary')].find((x) => /testcancel/i.test(x.innerText || ''));
              if (b) b.click();
            })
            .catch(() => {});
          await sfPage.waitForTimeout(1_500);
        }
        await openModal(added[1].name);
        pass('QE-SHIP-011', `Shipping Form modal open for second product "${added[1].name}".`, 'Shipping form displayed for product 2');
      } catch (e) { fail('QE-SHIP-011', e); }

      currentId = 'QE-SHIP-012';
      try {
        if ((await sfPage.locator('#modal-first-name:visible').count()) === 0) await openModal(added[1].name);
        const verify2 = await fillModalCore();
        const completedShot2 = await shot('shipping-form-completed-p2.png', 'QE-SHIP-012 completed form (product 2)');
        byId['QE-SHIP-012'].screenshot = completedShot2;
        pass('QE-SHIP-012', `Country=${verify2.country}, State=${verify2.state}, PIN=${verify2.pin}, First=${verify2.firstName}, Last=${verify2.lastName}, Phone=${verify2.phone} (second product, verified before submit).`, 'All dummy values verified before submit (product 2)');
      } catch (e) { fail('QE-SHIP-012', e); }

      currentId = 'QE-SHIP-013';
      try {
        const { associatedValue, persistedValue } = await submitModalAndVerify(added[1].name);
        const afterShot2 = await shot('shipping-form-submitted-p2.png', 'QE-SHIP-013 after submit (product 2)');
        byId['QE-SHIP-013'].screenshot = afterShot2;
        pass('QE-SHIP-013', `FULL ADDRESS textarea after submit: "${associatedValue.slice(0, 160)}"; retained after modal close.`, 'Dummy address associated with second product; no order placed');
        meta.associationP2 = { textareaAfterSubmit: associatedValue.slice(0, 300), textareaAfterClose: persistedValue.slice(0, 300) };
      } catch (e) { fail('QE-SHIP-013', e); }

      currentId = 'QE-SHIP-014';
      try {
        const finalCart = await getCartItems(sfPage);
        const problems = [];
        if (finalCart.items.length !== 2) problems.push(`expected exactly 2 line items, found ${finalCart.items.length}`);
        for (const a of added) {
          const hit = finalCart.items.find((i) => i.title.toLowerCase().includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(i.title.toLowerCase()));
          if (!hit) problems.push(`"${a.name}" missing from final cart`);
          else if (hit.quantity !== 1) problems.push(`"${hit.title}" quantity ${hit.quantity} != 1`);
          const idx = await textareaIndexFor(a.name);
          const val = await sfPage
            .locator('textarea[placeholder="Click here to add an address"]')
            .nth(idx < 0 ? 0 : idx)
            .inputValue()
            .catch(() => '');
          if (!(val.includes(DUMMY.street) && val.includes(DUMMY.city) && val.includes(DUMMY.pin))) {
            problems.push(`"${a.name}" FULL ADDRESS not assigned (value="${val.slice(0, 120)}")`);
          }
        }
        const finalShot = await shot('final-cart-two-products.png', 'QE-SHIP-014 final cart (two products, addresses assigned)');
        byId['QE-SHIP-014'].screenshot = finalShot;
        if (problems.length) throw new Error(problems.join('; '));
        pass('QE-SHIP-014', `Exactly 2 distinct products [${finalCart.items.map((i) => `${i.title} x${i.quantity}`).join(' | ')}], both FULL ADDRESS textareas contain the dummy street/city/PIN.`, 'Final cart: exactly two products with assigned addresses');
        meta.finalCart = finalCart;
      } catch (e) { fail('QE-SHIP-014', e); }
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        fail(currentId, error);
      }
    } finally {
      const generatedAt = new Date().toISOString();
      const report = { generatedAt, store: 'qeqastore', dummyData: DUMMY, selection: meta, results };
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const jsonPath = path.join(OUT_DIR, 'random-products-report.json');
      const mdPath = path.join(OUT_DIR, 'random-products-report.md');
      fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
      fs.writeFileSync(mdPath, renderReport(results, meta, generatedAt));
      await testInfo.attach('QE random products report (Markdown)', { path: mdPath, contentType: 'text/markdown' }).catch(() => {});
      await testInfo.attach('QE random products report (JSON)', { path: jsonPath, contentType: 'application/json' }).catch(() => {});

      // Correction §6: after assertions, screenshots and reports are
      // complete, close the Storefront tab. The Admin tab and its
      // authenticated session are preserved; CDP disconnect below never
      // closes the Chrome browser.
      if (sfPage) {
        await sfPage.close().catch(() => {});
        console.log('[Storefront] Closed the Storefront tab after completion (Admin tab preserved).');
      }
      if (cdp) {
        if (adminPage.url() !== startUrl) {
          await adminPage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
        }
        await cdp.disconnect();
      }
    }

    const failed = results.filter((r) => r.status !== 'Pass');
    expect(
      failed.length,
      `QE random products incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
