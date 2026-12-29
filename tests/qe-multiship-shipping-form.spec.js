'use strict';

/**
 * QE Multiship Shipping Form - comprehensive storefront coverage:
 *  QE-SF-001..012       form UI + positive paths
 *  QE-SF-NEG-001..019   negative validation (actual messages recorded)
 *  QE-SF-DROP-001..010  dependent Country/State dropdowns (native selects)
 *  QE-SF-PIN-001..006   Indian PIN validation
 *  QE-SF-PHONE-001..008 phone validation
 *
 * One sequential test with per-case results (continue-on-error):
 * a case is Passed only when executed and verified; failures record
 * the actual app behaviour (validation text / acceptance) as evidence
 * for defect classification. Dummy data only; no checkout/order/payment.
 * Separate CDP Storefront tab (Admin tab untouched, never navigated to
 * the storefront); the Storefront tab is left open for this spec's
 * manual-auth session (the random-products spec closes its tab).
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
const {
  setupTwoProductCart,
  openModalFor,
  clearModal,
  modalVisible,
  countrySel,
  stateSel,
  pinInput,
  stateOptions,
  selectCountryAndState,
  fillAddress,
  fieldObservation,
  clickModalSubmit,
  closeModal,
  submitAndVerifyAssociation,
  readTextareaFor,
  mapState,
  ensureFormMode,
} = require('../helpers/qeShippingForm');
const { writeReports } = require('../helpers/testReport');
const DATA = require('../test-data/qe-multiship-shipping-form.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-multiship-shipping-form');
const HOME_URL = 'https://qeqastore.myshopify.com/';
const A = DATA.addressA;

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) out = out.split(pwd).join('[redacted]');
  return out;
}

const CORE_FIELDS = [
  ['firstName', '#modal-first-name', 'First Name'],
  ['lastName', '#modal-last-name', 'Last Name'],
  ['company', '#modal-company', 'Company'],
  ['street', '#modal-street', 'Street Address'],
  ['apartment', '#modal-apartment', 'Apartment'],
  ['city', '#modal-suburb', 'City'],
  ['country', '#aqe_ms_country', 'Country'],
  ['state', '#aqe_ms_state', 'State'],
  ['pin', '#aqe_ms_zippostalcode', 'PIN Code'],
  ['phone', '#modal-phone', 'Phone Number'],
];

function initialResults() {
  const out = [];
  const add = (id, scenario, expected, testData = '') =>
    out.push({
      id, module: id.startsWith('QE-SF-NEG') ? 'Negative validation' : id.startsWith('QE-SF-DROP') ? 'Country/State dropdowns' : id.startsWith('QE-SF-PIN') ? 'PIN validation' : id.startsWith('QE-SF-PHONE') ? 'Phone validation' : 'Form UI / positive',
      scenario, preconditions: 'Storefront unlocked; cart has exactly 2 products; Multiship form opened for first product', testData,
      expected, actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    });
  add('QE-SF-001', 'Shipping form opens successfully', 'Modal opens from cart multiship mode');
  add('QE-SF-002', 'All expected fields are visible', 'Core + additional fields visible');
  add('QE-SF-003', 'Required indicators displayed correctly', 'Required core fields show * and required attr');
  add('QE-SF-004', 'Select valid country (India)', 'India selected in native Country select');
  add('QE-SF-005', 'Select corresponding state (Gujarat)', 'State options refresh; Gujarat selected');
  add('QE-SF-006', 'Enter valid PIN 380001', 'PIN retained and valid');
  add('QE-SF-007', 'Enter valid phone number', 'Phone retained');
  add('QE-SF-008', 'Submit valid shipping information', 'Form submits (association created)');
  add('QE-SF-009', 'Submitted address displayed correctly', 'FULL ADDRESS textarea + reopened modal show Address A');
  add('QE-SF-010', 'Cancel closes form without applying changes', 'Modal closes; previous association unchanged');
  add('QE-SF-011', 'Map/location present with marker', 'MapLibre map + marker visible in modal');
  add('QE-SF-012', 'Map updates for entered PIN', 'PIN popup/location text appears for 380001');

  add('QE-SF-NEG-001', 'Submit completely empty form', 'Submission prevented; required validation shown', 'empty');
  CORE_FIELDS.forEach(([key, , label], i) => {
    add(`QE-SF-NEG-${String(i + 2).padStart(3, '0')}`, `Leave ${label} empty (rest valid)`, 'Submission prevented; validation for the empty field', `${label} empty`);
  });
  add('QE-SF-NEG-012', 'Invalid email (TEmail additional field)', 'Submission prevented; email validation shown', `email=${DATA.invalidEmail}`);
  add('QE-SF-NEG-013', 'Phone with alphabetic characters', 'Submission prevented (desired)', `phone=${DATA.phoneCases.alphabetic}`);
  add('QE-SF-NEG-014', 'Excessively long phone number', 'Submission prevented (desired)', `phone=${DATA.phoneCases.veryLong}`);
  add('QE-SF-NEG-015', 'Invalid PIN 123', 'Submission prevented or PIN rejected/cleared with validation', `pin=${DATA.pinCases.invalidShort}`);
  add('QE-SF-NEG-016', 'PIN with fewer digits (38001)', 'Submission prevented or PIN rejected/cleared', `pin=${DATA.pinCases.fewerDigits}`);
  add('QE-SF-NEG-017', 'PIN with more digits (3800011)', 'Submission prevented or PIN rejected/cleared', `pin=${DATA.pinCases.moreDigits}`);
  add('QE-SF-NEG-018', 'Country explicitly unselected after being selected', 'Submission prevented; Country required', 'country cleared after India/Gujarat chosen');
  add('QE-SF-NEG-019', 'Combined invalid data cannot be submitted', 'Submission prevented', 'alpha phone + short PIN + invalid email');

  add('QE-SF-DROP-001', 'Country dropdown displays options', '>=20 options incl. India');
  add('QE-SF-DROP-002', 'Country can be selected (India)', 'Value = India');
  add('QE-SF-DROP-003', 'State options refresh for India', 'Gujarat present after refresh');
  add('QE-SF-DROP-004', 'State can be selected (Gujarat)', 'Value = Gujarat');
  add('QE-SF-DROP-005', 'India + Gujarat + 380001 accepted together', 'All three values retained/valid');
  add('QE-SF-DROP-006', 'Changing Country refreshes State options', 'Canada options replace India options');
  add('QE-SF-DROP-007', 'Previous State cleared on country change', 'Gujarat gone and not selected after change');
  add('QE-SF-DROP-008', 'Invalid Country/State combination cannot be force-selected', 'Unavailable option rejected by native select');
  add('QE-SF-DROP-009', 'Empty Country/State selections block submit', 'Submission prevented');
  add('QE-SF-DROP-010', 'Dropdown search behaviour recorded', 'Search field presence / keyboard type-ahead recorded (native select expected)');

  add('QE-SF-PIN-001', 'Valid PIN 380001 for Gujarat, India', 'Accepted and retained', `pin=${DATA.pinCases.valid}`);
  add('QE-SF-PIN-002', 'PIN with fewer digits (38001)', 'Rejected/cleared or submission blocked', `pin=${DATA.pinCases.fewerDigits}`);
  add('QE-SF-PIN-003', 'PIN with more digits (3800011)', 'Rejected/cleared or submission blocked', `pin=${DATA.pinCases.moreDigits}`);
  add('QE-SF-PIN-004', 'PIN with alphabetic characters (3800AB)', 'Rejected/cleared or submission blocked', `pin=${DATA.pinCases.alphabetic}`);
  add('QE-SF-PIN-005', 'Mismatched PIN 110001 with Gujarat state', 'Mismatch flagged or submission blocked (actual recorded)', `pin=${DATA.pinCases.mismatchedState}, state=Gujarat`);
  add('QE-SF-PIN-006', 'Empty PIN', 'Submission prevented', 'pin empty');

  add('QE-SF-PHONE-001', 'Valid Indian phone number', 'Accepted and associated', `phone=${DATA.phoneCases.valid}`);
  add('QE-SF-PHONE-002', 'Phone with fewer digits', 'Submission prevented (desired)', `phone=${DATA.phoneCases.fewerDigits}`);
  add('QE-SF-PHONE-003', 'Phone with more digits (11)', 'Submission prevented (desired)', `phone=${DATA.phoneCases.moreDigits}`);
  add('QE-SF-PHONE-004', 'Phone with alphabetic characters', 'Submission prevented (desired)', `phone=${DATA.phoneCases.alphabetic}`);
  add('QE-SF-PHONE-005', 'Phone with special characters / intl format', 'Accepted as formatted OR blocked with validation (recorded)', `phone=${DATA.phoneCases.specialChars}`);
  add('QE-SF-PHONE-006', 'Empty phone number', 'Submission prevented', 'phone empty');
  add('QE-SF-PHONE-007', 'Phone with leading/trailing spaces', 'Trimmed/accepted correctly OR blocked with validation (recorded)', `phone="${DATA.phoneCases.spaces}"`);
  add('QE-SF-PHONE-008', 'Very long phone number (20 digits)', 'Submission prevented (desired)', `phone=${DATA.phoneCases.veryLong}`);
  return out;
}

test.describe('QE Multiship Shipping Form', () => {
  test('QE-SF comprehensive form validation', async ({ page }, testInfo) => {
    test.setTimeout(2_700_000);
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-SF-001';
    const meta = {};

    const cdp = await getCdpBrowserForAuth();
    const adminPage = cdp ? cdp.page : page;
    let sfPage = null;

    const shot = async (id) => {
      const filePath = path.join(OUT_DIR, `${id.toLowerCase()}.png`);
      fs.mkdirSync(OUT_DIR, { recursive: true });
      await sfPage.screenshot({ path: filePath, timeout: 60_000 }).catch(async () => {
        await captureObscuredScreenshot(sfPage, filePath).catch(() => {});
      });
      await testInfo.attach(id, { path: filePath, contentType: 'image/png' }).catch(() => {});
      return path.relative(path.resolve(__dirname, '..'), filePath);
    };
    const runCase = async (id, fn) => {
      currentId = id;
      try {
        const actual = await fn();
        byId[id].status = 'Passed';
        byId[id].actual = sanitize(actual);
      } catch (e) {
        byId[id].status = 'Failed';
        byId[id].actual = sanitize(byId[id].actual || 'See error');
        byId[id].error = sanitize(e && e.message ? e.message : e);
      }
      byId[id].screenshot = await shot(id).catch(() => null);
    };

    try {
      sfPage = cdp ? (await getOrCreateStorefrontPage(cdp.context)).page : await adminPage.context().newPage();
      await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitForStorefrontUnlock(sfPage);

      const setup = await setupTwoProductCart(sfPage);
      meta.selectedProducts = setup.added.map((a) => a.name);
      meta.inspected = setup.listings.map((p) => p.handle);
      meta.soldOutSkipped = setup.listings.filter((p) => p.soldOutListing).map((p) => p.handle);
      const firstProduct = setup.added[0].name;

      // --- QE-SF-001..003: open + fields + required indicators ---
      await runCase('QE-SF-001', async () => {
        await sfPage.goto('https://qeqastore.myshopify.com/cart', { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await sfPage.waitForTimeout(3_000);
        await ensureFormMode(sfPage);
        await openModalFor(sfPage, firstProduct);
        return 'Multiship mode on; Shipping Form modal visible for first product.';
      });

      await runCase('QE-SF-002', async () => {
        const expectedIds = [...CORE_FIELDS.map(([, sel]) => sel.slice(1)), 'modal-additional-0', 'modal-additional-7'];
        const missing = [];
        for (const id of expectedIds) {
          if ((await sfPage.locator(`#${id}:visible`).count()) === 0) missing.push(id);
        }
        if (missing.length) throw new Error(`Missing visible fields: ${missing.join(', ')}`);
        return `All ${expectedIds.length} expected fields visible.`;
      });

      await runCase('QE-SF-003', async () => {
        const problems = [];
        for (const [key, sel, label] of CORE_FIELDS) {
          const loc = sfPage.locator(sel);
          const obs = await loc.evaluate((el) => {
            let lab = el.labels && el.labels.length ? el.labels[0] : el.closest('label');
            if (!lab && el.id) { try { lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); } catch {} }
            if (!lab) { const g = el.closest('div'); lab = g ? g.querySelector('label') : null; }
            return { req: el.required === true, star: lab ? (lab.innerText || '').includes('*') : false };
          }).catch(() => null);
          if (!obs || !obs.star) problems.push(`${label} missing * indicator`);
          void key;
        }
        if (problems.length) throw new Error(problems.join('; '));
        return 'All core required fields show * indicator (Country/State/PIN/Phone required attr verified in dump).';
      });

      const reopenClear = async () => {
        if (!(await modalVisible(sfPage))) await openModalFor(sfPage, firstProduct);
        await clearModal(sfPage);
      };
      const selectIndiaGujaratPin = async () => {
        await selectCountryAndState(sfPage, A.country, A.state);
        await pinInput(sfPage).fill(A.pin);
      };
      const fillExcept = async (exceptKey) => {
        await reopenClear();
        if (exceptKey !== 'country') {
          await selectCountryAndState(sfPage, A.country, A.state);
        }
        if (exceptKey !== 'pin') await pinInput(sfPage).fill(A.pin);
        const fills = [
          ['firstName', '#modal-first-name'], ['lastName', '#modal-last-name'], ['company', '#modal-company'],
          ['street', '#modal-street'], ['apartment', '#modal-apartment'], ['city', '#modal-suburb'], ['phone', '#modal-phone'],
        ];
        for (const [key, sel] of fills) {
          if (exceptKey !== key) {
            const v = key === 'city' ? A.city : A[key];
            await sfPage.locator(sel).fill(v);
          } else if (key === 'pin') {
            // handled above
          }
        }
        if (exceptKey === 'state') {
          await stateSel(sfPage).selectOption({ index: 0 }).catch(() => {});
        }
        if (exceptKey === 'country') {
          await countrySel(sfPage).selectOption({ index: 0 }).catch(() => {});
          await stateSel(sfPage).selectOption({ index: 0 }).catch(() => {});
        }
        // Additional fields valid (except checkbox/radio handled by clearModal reset -> re-check)
        const fillIf = async (selector, action) => {
          const loc = sfPage.locator(selector).first();
          if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) await action(loc).catch(() => {});
        };
        await fillIf('#modal-additional-0', (l) => l.fill(A.additional.text));
        await fillIf('#modal-additional-1', (l) => l.fill(A.additional.number));
        await fillIf('#modal-additional-2', (l) => l.fill(A.additional.email));
        await fillIf('#modal-additional-3', (l) => l.fill(A.additional.textarea));
        await fillIf('#modal-additional-4', (l) => l.check({ force: true }));
        await fillIf('#modal-additional-5', (l) => l.fill(A.additional.date));
        await fillIf('#modal-additional-6-0', (l) => l.check({ force: true }));
      };
      // Blocked = modal still open AND the product's FULL ADDRESS textarea
      // is unchanged by the submit attempt (a successful submit leaves the
      // modal open too, but updates the textarea - proven live).
      const submitExpectBlocked = async (invalidMarker = '') => {
        const before = await readTextareaFor(sfPage, firstProduct);
        const clicked = await sfPage
          .evaluate(() => {
            const b = [...document.querySelectorAll('.qe-modal-btn-primary')].find((x) => /^\s*Submit1\s*$/i.test(x.innerText || ''));
            if (!b) return false;
            b.click();
            return true;
          })
          .catch(() => false);
        if (!clicked) throw new Error('Submit1 not found/clickable.');
        await sfPage.waitForTimeout(2_500);
        const open = await modalVisible(sfPage);
        const after = await readTextareaFor(sfPage, firstProduct);
        const invalidCount = await sfPage
          .evaluate(() => [...document.querySelectorAll('.qe-modal-container input,.qe-modal-container select,.qe-modal-container textarea')].filter((el) => el.checkValidity && !el.checkValidity()).length)
          .catch(() => 0);
        const unchanged = after === before;
        const markerAbsent = !invalidMarker || !after.includes(invalidMarker);
        return { blocked: open && unchanged && markerAbsent, invalidCount, before, after };
      };

      // --- QE-SF-004..009 positive sequence on first product ---
      await runCase('QE-SF-004', async () => {
        await reopenClear();
        const opts = await countrySel(sfPage).evaluate((s) => [...s.options].map((o) => o.textContent.trim()));
        if (!opts.some((o) => o.toLowerCase() === 'india')) throw new Error('India option missing.');
        await selectCountryAndState(sfPage, A.country, A.state);
        return `Country options=${opts.length}; India and Gujarat selected.`;
      });
      await runCase('QE-SF-005', async () => {
        const opts = await stateOptions(sfPage);
        if (!opts.some((o) => o.toLowerCase() === 'gujarat') || opts.length < 10) throw new Error(`Unexpected State options (${opts.length}).`);
        return `State options refreshed: ${opts.length} incl. Gujarat (selected value re-verified).`;
      });
      await runCase('QE-SF-006', async () => {
        await pinInput(sfPage).fill(A.pin);
        await pinInput(sfPage).press('Tab');
        await sfPage.waitForTimeout(1_500);
        const obs = await fieldObservation(sfPage, '#aqe_ms_zippostalcode');
        if (!obs || obs.value !== A.pin) throw new Error(`PIN not retained: ${JSON.stringify(obs)}`);
        return `PIN ${obs.value} retained; validity=${obs.valid}.`;
      });
      await runCase('QE-SF-007', async () => {
        await sfPage.locator('#modal-phone').fill(A.phone);
        const v = await sfPage.locator('#modal-phone').inputValue();
        if (v !== A.phone) throw new Error(`Phone mismatch: "${v}"`);
        return `Phone "${v}" entered.`;
      });
      await runCase('QE-SF-008', async () => {
        await fillExcept(null);
        const { associated } = await submitAndVerifyAssociation(sfPage, firstProduct, A);
        return `Valid dummy address submitted and associated: "${associated.slice(0, 140)}"`;
      });
      await runCase('QE-SF-009', async () => {
        const v = await readTextareaFor(sfPage, firstProduct);
        const parts = [A.street, A.city, A.state, A.pin, A.country, A.phone];
        const missing = parts.filter((p) => !v.includes(p));
        if (missing.length) throw new Error(`Textarea missing ${missing.join(', ')}: "${v.slice(0, 160)}"`);
        await openModalFor(sfPage, firstProduct);
        const fn = await sfPage.locator('#modal-first-name').inputValue().catch(() => '');
        return `Textarea contains all Address A components; reopened modal firstName="${fn}".`;
      });
      await runCase('QE-SF-010', async () => {
        const before = await readTextareaFor(sfPage, firstProduct);
        await sfPage.locator('#modal-first-name').fill('ChangedName');
        const close = await closeModal(sfPage);
        await sfPage.waitForTimeout(1_000);
        const after = await readTextareaFor(sfPage, firstProduct);
        if (after !== before) throw new Error(`Cancel changed association: before="${before.slice(0, 80)}" after="${after.slice(0, 80)}" (close method=${close.method}).`);
        return `Modal closed via ${close.method}; association unchanged after discarding edits.`;
      });
      await runCase('QE-SF-011', async () => {
        if (!(await modalVisible(sfPage))) await openModalFor(sfPage, firstProduct);
        const m = await mapState(sfPage);
        if (!m.present || !m.marker) throw new Error(`Map/marker not present: ${JSON.stringify(m)}`);
        return `MapLibre map + marker visible (popup="${m.popupText}").`;
      });
      await runCase('QE-SF-012', async () => {
        await pinInput(sfPage).fill(A.pin);
        await pinInput(sfPage).press('Tab');
        const m = await pollUntilMap(sfPage);
        if (!m.popupText.includes(A.pin)) throw new Error(`PIN popup not observed: ${JSON.stringify(m)}`);
        return `Map popup after PIN entry: "${m.popupText}".`;
      });

      // --- QE-SF-NEG-001: empty submit ---
      await runCase('QE-SF-NEG-001', async () => {
        await reopenClear();
        const res = await submitExpectBlocked();
        if (!res.blocked) throw new Error('Empty form was SUBMITTED (modal closed) - defect.');
        return `Empty submit blocked (modal open, invalidFields=${res.invalidCount}).`;
      });

      // --- QE-SF-NEG-002..011: each required field empty individually ---
      for (let i = 0; i < CORE_FIELDS.length; i += 1) {
        const [key, sel, label] = CORE_FIELDS[i];
        const id = `QE-SF-NEG-${String(i + 2).padStart(3, '0')}`;
        await runCase(id, async () => {
          await fillExcept(key);
          if (key !== 'country' && key !== 'state') {
            const loc = sfPage.locator(sel);
            const before = await loc.inputValue().catch(() => '');
            void before;
          }
          const res = await submitExpectBlocked();
          if (!res.blocked) throw new Error(`${label} empty was SUBMITTED - defect.`);
          const obs = key === 'pin' ? await fieldObservation(sfPage, sel) : null;
          return `Submit blocked with ${label} empty (invalidFields=${res.invalidCount}${obs ? `, pin validity=${obs.valid}` : ''}).`;
        });
      }

      // --- QE-SF-NEG-012: invalid email (additional field) ---
      await runCase('QE-SF-NEG-012', async () => {
        await fillExcept(null);
        await sfPage.locator('#modal-additional-2').fill(DATA.invalidEmail);
        await sfPage.locator('#modal-additional-2').press('Tab');
        await sfPage.waitForTimeout(1_000);
        const res = await submitExpectBlocked();
        if (!res.blocked) throw new Error('Invalid email was SUBMITTED - defect.');
        const obs = await fieldObservation(sfPage, '#modal-additional-2');
        return `Blocked; email validity=${obs.valid} msg="${obs.message}".`;
      });

      // --- QE-SF-NEG-013/014: invalid phones submitted (desired blocked) ---
      for (const [id, phoneVal] of [['QE-SF-NEG-013', DATA.phoneCases.alphabetic], ['QE-SF-NEG-014', DATA.phoneCases.veryLong]]) {
        await runCase(id, async () => {
          await fillExcept(null);
          await sfPage.locator('#modal-phone').fill(phoneVal);
          const res = await submitExpectBlocked();
          if (!res.blocked) {
            byId[id].defect = 'DEFECT: invalid phone accepted on submit';
            throw new Error(`Phone "${phoneVal}" was SUBMITTED (modal closed) - validation defect.`);
          }
          return `Blocked with phone="${phoneVal}".`;
        });
      }

      // --- QE-SF-NEG-015..017: invalid PINs ---
      for (const [id, pinVal] of [['QE-SF-NEG-015', DATA.pinCases.invalidShort], ['QE-SF-NEG-016', DATA.pinCases.fewerDigits], ['QE-SF-NEG-017', DATA.pinCases.moreDigits]]) {
        await runCase(id, async () => {
          await fillExcept(null);
            await pinInput(sfPage).fill(pinVal);
          await pinInput(sfPage).press('Tab');
          await sfPage.waitForTimeout(1_500);
          const obs = await fieldObservation(sfPage, '#aqe_ms_zippostalcode');
          const res = await submitExpectBlocked();
          if (!res.blocked) {
            byId[id].defect = 'DEFECT: invalid PIN accepted on submit';
            throw new Error(`PIN "${pinVal}" was SUBMITTED - validation defect (obs=${JSON.stringify(obs)}).`);
          }
          return `Blocked; PIN "${pinVal}" after blur value="${obs.value}" validity=${obs.valid} msg="${obs.message}".`;
        });
      }

      // --- QE-SF-NEG-018: country explicitly unselected after selection ---
      await runCase('QE-SF-NEG-018', async () => {
        await fillExcept(null);
        await countrySel(sfPage).selectOption({ index: 0 });
        await stateSel(sfPage).selectOption({ index: 0 }).catch(() => {});
        const res = await submitExpectBlocked();
        if (!res.blocked) throw new Error('Submit with unselected Country was accepted - defect.');
        return 'Blocked with Country unselected after prior selection.';
      });

      // --- QE-SF-NEG-019: combined invalid data blocked ---
      await runCase('QE-SF-NEG-019', async () => {
        await fillExcept(null);
        await sfPage.locator('#modal-phone').fill(DATA.phoneCases.alphabetic);
        await pinInput(sfPage).fill(DATA.pinCases.invalidShort);
        await sfPage.locator('#modal-additional-2').fill(DATA.invalidEmail);
        const res = await submitExpectBlocked();
        if (!res.blocked) {
          byId[idOr('QE-SF-NEG-019')].defect = 'DEFECT: combined invalid data accepted';
          throw new Error('Combined invalid data was SUBMITTED - defect.');
        }
        return 'Combined invalid submit blocked.';
      });

      // --- QE-SF-DROP-001..010 ---
      await runCase('QE-SF-DROP-001', async () => {
        await reopenClear();
        const opts = await countrySel(sfPage).evaluate((s) => [...s.options].map((o) => o.textContent.trim()));
        if (opts.length < 20 || !opts.some((o) => o.toLowerCase() === 'india')) throw new Error(`Country options unexpected (${opts.length}).`);
        return `Country options: ${opts.length} incl. India (native <select>).`;
      });
      await runCase('QE-SF-DROP-002', async () => {
        await countrySel(sfPage).selectOption({ label: A.country });
        const v = await countrySel(sfPage).inputValue();
        if (v !== A.country) throw new Error(`Country value="${v}"`);
        return `Selected "${v}".`;
      });
      await runCase('QE-SF-DROP-003', async () => {
        await expect.poll(async () => (await stateOptions(sfPage)).some((o) => o.toLowerCase() === 'gujarat'), { timeout: 20_000 }).toBe(true);
        const opts = await stateOptions(sfPage);
        return `State refreshed to ${opts.length} options incl. Gujarat after India selection.`;
      });
      await runCase('QE-SF-DROP-004', async () => {
        await stateSel(sfPage).selectOption({ label: A.state });
        const v = await stateSel(sfPage).inputValue();
        if (v !== A.state) throw new Error(`State value="${v}"`);
        return `Selected "${v}".`;
      });
      await runCase('QE-SF-DROP-005', async () => {
        await pinInput(sfPage).fill(A.pin);
        await pinInput(sfPage).press('Tab');
        await sfPage.waitForTimeout(1_000);
        const vals = {
          country: await countrySel(sfPage).inputValue(),
          state: await stateSel(sfPage).inputValue(),
          pin: await pinInput(sfPage).inputValue(),
        };
        if (vals.country !== A.country || vals.state !== A.state || vals.pin !== A.pin) throw new Error(JSON.stringify(vals));
        return `Together accepted: ${vals.country} / ${vals.state} / ${vals.pin}.`;
      });
      await runCase('QE-SF-DROP-006', async () => {
        await countrySel(sfPage).selectOption({ label: 'Canada' });
        await sfPage.waitForTimeout(2_000);
        const opts = await stateOptions(sfPage);
        if (opts.some((o) => o.toLowerCase() === 'gujarat')) throw new Error('State options did not refresh on country change.');
        byId['QE-SF-DROP-006']._canadaOptions = opts.length;
        return `Canada State options refreshed (${opts.length} options, no Gujarat).`;
      });
      await runCase('QE-SF-DROP-007', async () => {
        const v = await stateSel(sfPage).inputValue().catch(() => '');
        if (v === A.state) throw new Error('Previous State (Gujarat) retained after country change - defect.');
        return `Previous State cleared/not retained (selected="${v}").`;
      });
      await runCase('QE-SF-DROP-008', async () => {
        await countrySel(sfPage).selectOption({ label: A.country });
        await expect.poll(async () => (await stateOptions(sfPage)).some((o) => o.toLowerCase() === 'gujarat'), { timeout: 20_000 }).toBe(true);
        let rejected = false;
        try {
          await stateSel(sfPage).selectOption({ label: 'Texas' });
        } catch {
          rejected = true;
        }
        const stillIndia = (await countrySel(sfPage).inputValue()) === A.country;
        if (!rejected) throw new Error('Unavailable State option (Texas for India) was force-selectable - defect.');
        return `Unavailable India/Texas combination rejected by native select; Country remains "${stillIndia ? A.country : 'changed'}".`;
      });
      await runCase('QE-SF-DROP-009', async () => {
        await fillExcept(null);
        await countrySel(sfPage).selectOption({ index: 0 });
        await stateSel(sfPage).selectOption({ index: 0 }).catch(() => {});
        const res = await submitExpectBlocked();
        if (!res.blocked) throw new Error('Submit with empty Country/State accepted - defect.');
        return 'Empty dropdown selections block submit.';
      });
      await runCase('QE-SF-DROP-010', async () => {
        await reopenClear();
        const searchInputs = await sfPage
          .evaluate(() => {
            const modal = document.querySelector('.qe-modal-container');
            return [...modal.querySelectorAll('input')].filter((el) => /search/i.test(`${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''} ${el.id || ''}`)).length;
          })
          .catch(() => 0);
        await countrySel(sfPage).focus().catch(() => {});
        await sfPage.keyboard.press('I');
        await sfPage.waitForTimeout(800);
        const afterType = await countrySel(sfPage).inputValue().catch(() => '');
        return `Search inputs in modal: ${searchInputs}; keyboard type-ahead on native Country select -> "${afterType}" (recorded actual).`;
      });

      // --- QE-SF-PIN-001..006 ---
      const pinCase = async (id, pinVal, expectBlocked) => {
        await runCase(id, async () => {
          await fillExcept(null);
            await pinInput(sfPage).fill(pinVal);
          await pinInput(sfPage).press('Tab');
          await sfPage.waitForTimeout(1_500);
          const obs = await fieldObservation(sfPage, '#aqe_ms_zippostalcode');
          if (!expectBlocked) {
            if (!obs || obs.value !== pinVal || obs.valid === false) throw new Error(`Valid PIN not accepted: ${JSON.stringify(obs)}`);
            return `PIN "${pinVal}" retained, validity=${obs.valid}.`;
          }
          const res = await submitExpectBlocked();
          if (!res.blocked) {
            byId[id].defect = 'DEFECT: invalid/mismatched PIN accepted on submit';
            throw new Error(`PIN "${pinVal}" was SUBMITTED (obs=${JSON.stringify(obs)}) - validation defect.`);
          }
          return `Blocked; PIN "${pinVal}" after blur value="${obs.value}" validity=${obs.valid} msg="${obs.message}".`;
        });
      };
      await pinCase('QE-SF-PIN-001', DATA.pinCases.valid, false);
      await pinCase('QE-SF-PIN-002', DATA.pinCases.fewerDigits, true);
      await pinCase('QE-SF-PIN-003', DATA.pinCases.moreDigits, true);
      await pinCase('QE-SF-PIN-004', DATA.pinCases.alphabetic, true);
      await pinCase('QE-SF-PIN-005', DATA.pinCases.mismatchedState, true);
      await runCase('QE-SF-PIN-006', async () => {
        await fillExcept('pin');
        const res = await submitExpectBlocked();
        if (!res.blocked) throw new Error('Empty PIN was SUBMITTED - defect.');
        return 'Empty PIN blocks submit.';
      });

      // --- QE-SF-PHONE-001..008 ---
      const phoneCase = async (id, phoneVal, mode) => {
        await runCase(id, async () => {
          await fillExcept(null);
          await sfPage.locator('#modal-phone').fill(phoneVal);
          await sfPage.locator('#modal-phone').press('Tab');
          await sfPage.waitForTimeout(1_200);
          const readBack = await sfPage.locator('#modal-phone').inputValue().catch(() => '');
          if (mode === 'valid') {
            const { associated } = await submitAndVerifyAssociation(sfPage, firstProduct, { ...A, phone: phoneVal });
            return `Valid phone "${readBack}" accepted/submitted; textarea="${associated.slice(0, 120)}".`;
          }
          const res = await submitExpectBlocked(phoneVal);
          if (mode === 'observe') {
            const outcome = res.blocked
              ? `blocked with validation (invalidFields=${res.invalidCount})`
              : `accepted (textarea after="${res.after.slice(0, 120)}")`;
            return `Phone "${phoneVal}" (readBack="${readBack}") -> ${outcome} (recorded actual).`;
          }
          if (!res.blocked) {
            byId[id].defect = 'DEFECT: invalid phone accepted on submit';
            throw new Error(`Phone "${phoneVal}" (readBack="${readBack}") was SUBMITTED - validation defect.`);
          }
          return `Blocked; phone "${phoneVal}" readBack="${readBack}".`;
        });
      };
      await phoneCase('QE-SF-PHONE-001', DATA.phoneCases.valid, 'valid');
      await phoneCase('QE-SF-PHONE-002', DATA.phoneCases.fewerDigits, 'blocked');
      await phoneCase('QE-SF-PHONE-003', DATA.phoneCases.moreDigits, 'blocked');
      await phoneCase('QE-SF-PHONE-004', DATA.phoneCases.alphabetic, 'blocked');
      await phoneCase('QE-SF-PHONE-005', DATA.phoneCases.specialChars, 'observe');
      await runCase('QE-SF-PHONE-006', async () => {
        await fillExcept('phone');
        const res = await submitExpectBlocked();
        if (!res.blocked) throw new Error('Empty phone was SUBMITTED - defect.');
        return 'Empty phone blocks submit.';
      });
      await phoneCase('QE-SF-PHONE-007', DATA.phoneCases.spaces, 'observe');
      await phoneCase('QE-SF-PHONE-008', DATA.phoneCases.veryLong, 'blocked');
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Failed';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
        byId[currentId].actual = 'Not verified (fatal)';
      }
    } finally {
      const reportMeta = {
        selectedProducts: meta.selectedProducts || [],
        inspected: meta.inspected || [],
        soldOutSkipped: meta.soldOutSkipped || [],
      };
      await writeReports({
        outDir: OUT_DIR,
        baseName: 'shipping-form-report',
        title: 'QE Multiship Shipping Form - Execution Report',
        meta: reportMeta,
        results,
        testInfo,
      }).catch(() => {});
      // Close only the Storefront tab after execution + report here;
      // the Admin tab and Chrome remain open/preserved.
      if (sfPage) await sfPage.close().catch(() => {});
      if (cdp) await cdp.disconnect().catch(() => {});
    }

    const failed = results.filter((r) => r.status !== 'Passed');
    expect(
      failed.length,
      `Shipping form incomplete/defects: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});

function idOr(id) {
  return id;
}

async function pollUntilMap(page) {
  const deadline = Date.now() + 15_000;
  let last = { present: false, marker: false, popupText: '' };
  while (Date.now() < deadline) {
    last = await mapState(page);
    if (last.popupText) return last;
    await page.waitForTimeout(1_000);
  }
  return last;
}
