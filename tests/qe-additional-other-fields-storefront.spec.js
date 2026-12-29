'use strict';

/**
 * QE Multiship Additional Other Fields - STORE FRONT only (existing fields).
 *  QE-AOF-FE-001  Positive: fill TText/TNumber/TEmail/TTextarea/TCheckbox/
 *                  TDate/Tradio with random valid runtime data, verify,
 *                  submit via Submit1, verify association.
 *  QE-AOF-FE-002  Negative: invalid email only (rest valid), verify
 *                  validation blocks submission.
 *
 * Scope guard: the seven listed fields only. No "Add Other Field" /
 * "+ Add Option" clicks, no Admin configuration changes, no checkout.
 * Other (QA demo) additional fields also present in the modal are
 * filled generically by type only so their required state cannot block
 * the T* scenarios; assertions target the T* fields by their known ids.
 * Reports: test-results/qe-additional-other-fields/storefront/
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const {
  getCdpBrowserForAuth,
  getOrCreateStorefrontPage,
  waitForStorefrontUnlock,
} = require('../helpers/cdpBrowser');
const { getCartItems } = require('../helpers/storefrontProducts');
const {
  ensureFormMode,
  openModalFor,
  clearModal,
  modalVisible,
  fillAddress,
  clickModalSubmit,
  closeModal,
  fieldObservation,
  readTextareaFor,
} = require('../helpers/qeShippingForm');
const { writeReports } = require('../helpers/testReport');
const DATA = require('../test-data/qe-multiship-shipping-form.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-additional-other-fields', 'storefront');
const HOME_URL = 'https://qeqastore.myshopify.com/';
const CART_URL = 'https://qeqastore.myshopify.com/cart';
const A = DATA.addressA;

const rand = (n) => Math.floor(Math.random() * n);
const futureDate = () => new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) out = out.split(pwd).join('[redacted]');
  return out;
}

function initialResults() {
  return [
    {
      id: 'QE-AOF-FE-001', module: 'Additional Other Fields (Storefront)',
      scenario: 'Positive: fill all seven existing fields with random valid data and submit',
      preconditions: 'Storefront unlocked in separate tab; cart has products; Multiship Shipping Form opened',
      testData: '', expected: 'All seven fields verified with entered values; submission succeeds and address association updates',
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    },
    {
      id: 'QE-AOF-FE-002', module: 'Additional Other Fields (Storefront)',
      scenario: 'Negative: invalid email (only) is rejected',
      preconditions: 'Clean form state (reloaded); all other fields valid',
      testData: `TEmail=${DATA.invalidEmail} (only negative variable)`,
      expected: 'Submission prevented with email validation (native or app message recorded)',
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    },
    {
      id: 'QE-AOF-FE-003', module: 'Additional Other Fields (Storefront)',
      scenario: 'Required-field validation: TCheckbox left unchecked',
      preconditions: 'Clean form state; all other fields valid; TCheckbox is a Required field',
      testData: 'TCheckbox unchecked (only negative variable)',
      expected: 'Submission prevented with required validation for TCheckbox',
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    },
    {
      id: 'QE-AOF-FE-004', module: 'Additional Other Fields (Storefront)',
      scenario: 'Required-field validation: Tradio left unselected',
      preconditions: 'Clean form state; all other fields valid; Tradio is a Required field',
      testData: 'Tradio unselected (only negative variable)',
      expected: 'Submission prevented with required validation for Tradio options',
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    },
  ];
}

test.describe('QE Multiship Additional Other Fields (Storefront)', () => {
  test('QE-AOF-FE-001..002 positive + invalid-email negative', async ({ page }, testInfo) => {
    test.setTimeout(600_000);
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-AOF-FE-001';
    const meta = { generatedData: {} };

    const cdp = await getCdpBrowserForAuth();
    const adminPage = cdp ? cdp.page : page;
    const startUrl = adminPage.url();
    let sfPage = null;

    const shot = async (fileName, attachName) => {
      const filePath = path.join(OUT_DIR, fileName);
      fs.mkdirSync(OUT_DIR, { recursive: true });
      await sfPage.screenshot({ path: filePath, timeout: 60_000 }).catch(() => {});
      await testInfo.attach(attachName, { path: filePath, contentType: 'image/png' }).catch(() => {});
      return path.relative(path.resolve(__dirname, '..'), filePath);
    };

    // Fill any additional fields beyond the seven in scope (QA demo fields
    // added earlier) generically by type so their required state cannot
    // block the T* scenarios. Read-only discovery, no Admin changes.
    const fillRemainingAdditional = async (skippedIds) => {
      const extra = await sfPage
        .evaluate(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          return [...document.querySelectorAll('.qe-modal-container input,.qe-modal-container select,.qe-modal-container textarea')]
            .filter(vis)
            .filter((el) => /^modal-additional-/.test(el.id || ''))
            .map((el) => ({ id: el.id, tag: el.tagName, type: el.getAttribute('type') }));
        })
        .catch(() => []);
      const uniq = `qa${Date.now()}@example.com`;
      const dateVal = futureDate();
      const randText = `QA Extra ${1000 + rand(9000)}`;
      for (const f of extra) {
        if (skippedIds.has(f.id)) {
          // Radio groups: ensure a selection on the first radio of remaining groups is handled below by id pattern.
          continue;
        }
        const loc = sfPage.locator(`#${f.id}`);
        if (f.tag === 'SELECT') {
          const firstReal = await loc.evaluate((s) => [...s.options].find((o) => o.value)?.value).catch(() => null);
          if (firstReal) await loc.selectOption(firstReal).catch(() => {});
        } else if (f.type === 'checkbox' || f.type === 'radio') {
          await loc.check({ force: true }).catch(() => {});
        } else if (f.type === 'date') {
          await loc.fill(dateVal).catch(() => {});
        } else if (f.type === 'email') {
          await loc.fill(uniq).catch(() => {});
        } else if (f.type === 'number') {
          await loc.fill(String(100 + rand(9000))).catch(() => {});
        } else {
          await loc.fill(randText).catch(() => {});
        }
      }
    };

    try {
      sfPage = cdp ? (await getOrCreateStorefrontPage(cdp.context)).page : await adminPage.context().newPage();
      await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitForStorefrontUnlock(sfPage);

      const cart = await getCartItems(sfPage);
      if (!cart.count) throw new Error('Cart is empty; seed two products first (random-products spec).');
      const firstProduct = cart.items[0].title;
      meta.firstProduct = firstProduct;

      const openFreshModal = async () => {
        await sfPage.goto(CART_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await sfPage.waitForTimeout(3_000);
        await ensureFormMode(sfPage);
        await openModalFor(sfPage, firstProduct);
        await clearModal(sfPage);
      };

      // ---------- QE-AOF-FE-001: positive ----------
      currentId = 'QE-AOF-FE-001';
      try {
        await openFreshModal();
        // Core fields valid (Address A) - also fills additional with fixed data first.
        await fillAddress(sfPage, A);

        const stamp = Date.now();
        const gen = {
          TText: `Gift Message QA ${1000 + rand(9000)}`,
          TNumber: String(100 + rand(9900)),
          TEmail: `qa.${stamp}@example.com`,
          TTextarea: `Random QA message ${1000 + rand(9000)}`,
          TCheckbox: true,
          TDate: futureDate(),
          Tradio: 'R1',
        };
        meta.generatedData = gen;
        byId['QE-AOF-FE-001'].testData = JSON.stringify(gen);

        await sfPage.locator('#modal-additional-0').fill(gen.TText);
        await sfPage.locator('#modal-additional-1').fill(gen.TNumber);
        await sfPage.locator('#modal-additional-2').fill(gen.TEmail);
        await sfPage.locator('#modal-additional-3').fill(gen.TTextarea);
        await sfPage.locator('#modal-additional-4').check({ force: true });
        await sfPage.locator('#modal-additional-5').fill(gen.TDate);
        await sfPage.locator('#modal-additional-6-0').check({ force: true });
        // Fill any other required additional fields (QA demo fields) generically.
        await fillRemainingAdditional(new Set(['modal-additional-0', 'modal-additional-1', 'modal-additional-2', 'modal-additional-3', 'modal-additional-4', 'modal-additional-5', 'modal-additional-6-0', 'modal-additional-6-1', 'modal-additional-6-2']));

        const readBack = {
          TText: await sfPage.locator('#modal-additional-0').inputValue(),
          TNumber: await sfPage.locator('#modal-additional-1').inputValue(),
          TEmail: await sfPage.locator('#modal-additional-2').inputValue(),
          TTextarea: await sfPage.locator('#modal-additional-3').inputValue(),
          TCheckbox: await sfPage.locator('#modal-additional-4').isChecked(),
          TDate: await sfPage.locator('#modal-additional-5').inputValue(),
          Tradio: await sfPage.locator('#modal-additional-6-0').isChecked(),
        };
        const mismatches = [];
        if (readBack.TText !== gen.TText) mismatches.push(`TText="${readBack.TText}"`);
        if (readBack.TNumber !== gen.TNumber) mismatches.push(`TNumber="${readBack.TNumber}"`);
        if (readBack.TEmail !== gen.TEmail) mismatches.push(`TEmail="${readBack.TEmail}"`);
        if (readBack.TTextarea !== gen.TTextarea) mismatches.push(`TTextarea="${readBack.TTextarea}"`);
        if (readBack.TCheckbox !== true) mismatches.push('TCheckbox not checked');
        if (readBack.TDate !== gen.TDate) mismatches.push(`TDate="${readBack.TDate}"`);
        if (readBack.Tradio !== true) mismatches.push('Tradio R1 not checked');
        if (mismatches.length) throw new Error(`Entered values not verified: ${mismatches.join('; ')}`);

        const beforeSubmitTextarea = await readTextareaFor(sfPage, firstProduct);
        const completedShot = await shot('positive-completed-form.png', 'QE-AOF-FE-001 completed form');
        byId['QE-AOF-FE-001'].screenshot = completedShot;

        const clicked = await clickModalSubmit(sfPage);
        if (!clicked) throw new Error('Submit1 button not found/clickable.');
        // Actual response: association updates the FULL ADDRESS textarea (may stay in modal).
        const submitted = await sfPage
          .waitForFunction(
            (marker) => document.querySelector('textarea[placeholder="Click here to add an address"]')?.value?.includes(marker),
            gen.TText,
            { timeout: 30_000 }
          )
          .then(() => true)
          .catch(() => false);
        const afterTextarea = await readTextareaFor(sfPage, firstProduct);
        meta.positiveTextareaAfterSubmit = afterTextarea.slice(0, 300);
        if (!submitted) {
          byId['QE-AOF-FE-001'].defect = 'Application defect: valid submission did not associate/update the address textarea.';
          throw new Error(`Submission did not associate (textarea="${afterTextarea.slice(0, 160)}", before="${beforeSubmitTextarea.slice(0, 80)}").`);
        }
        byId['QE-AOF-FE-001'].status = 'Passed';
        byId['QE-AOF-FE-001'].actual = sanitize(
          `All 7 fields verified (${gen.TText} / ${gen.TNumber} / ${gen.TEmail} / ${gen.TDate} / R1); Submit1 accepted; textarea now contains generated TText/TEmail data.`
        );
      } catch (e) {
        if (byId['QE-AOF-FE-001'].status === 'Not executed') {
          byId['QE-AOF-FE-001'].status = 'Failed';
          byId['QE-AOF-FE-001'].error = sanitize(e && e.message ? e.message : e);
          byId['QE-AOF-FE-001'].actual = sanitize(byId['QE-AOF-FE-001'].actual || 'See error');
        }
        byId['QE-AOF-FE-001'].screenshot = await shot('positive-failure.png', 'QE-AOF-FE-001 failure evidence').catch(() => byId['QE-AOF-FE-001'].screenshot);
      }

      // ---------- QE-AOF-FE-002: negative invalid email only ----------
      currentId = 'QE-AOF-FE-002';
      try {
        await openFreshModal();
        await fillAddress(sfPage, A);
        await sfPage.locator('#modal-additional-2').fill(DATA_INVALID_EMAIL);
        await fillRemainingAdditional(new Set(['modal-additional-0', 'modal-additional-1', 'modal-additional-2', 'modal-additional-3', 'modal-additional-4', 'modal-additional-5', 'modal-additional-6-0', 'modal-additional-6-1', 'modal-additional-6-2']));
        const emailObsBefore = await fieldObservation(sfPage, '#modal-additional-2');
        const textareaBefore = await readTextareaFor(sfPage, firstProduct);
        const clicked = await clickModalSubmit(sfPage);
        if (!clicked) throw new Error('Submit1 button not found/clickable.');
        await sfPage.waitForTimeout(2_500);
        const modalOpen = await modalVisible(sfPage);
        const obs = await fieldObservation(sfPage, '#modal-additional-2');
        const textareaAfter = await readTextareaFor(sfPage, firstProduct);
        const unchanged = textareaAfter === textareaBefore;
        const negShot = await shot('negative-invalid-email.png', 'QE-AOF-FE-002 invalid email validation');
        byId['QE-AOF-FE-002'].screenshot = negShot;
        const validationSignal =
          (obs && (obs.valid === false || obs.message || obs.ariaInvalid === 'true')) ||
          /invalid|valid email|enter a valid/i.test(`${obs?.containerText || ''} ${obs?.message || ''}`);
        if (!modalOpen || !unchanged) {
          byId['QE-AOF-FE-002'].defect = 'Application defect: invalid email was submitted/associated instead of being rejected.';
          throw new Error(
            `Invalid email was accepted (modalOpen=${modalOpen}, textareaChanged=${!unchanged}, textarea="${textareaAfter.slice(0, 140)}").`
          );
        }
        byId['QE-AOF-FE-002'].status = 'Passed';
        byId['QE-AOF-FE-002'].actual = sanitize(
          `Blocked: modal stayed open, association unchanged; email validity=${obs.valid} msg="${obs.message}" ariaInvalid=${obs.ariaInvalid} (beforeSubmit validity=${emailObsBefore.valid}).`
        );
      } catch (e) {
        if (byId['QE-AOF-FE-002'].status === 'Not executed') {
          byId['QE-AOF-FE-002'].status = 'Failed';
          byId['QE-AOF-FE-002'].error = sanitize(e && e.message ? e.message : e);
          byId['QE-AOF-FE-002'].actual = sanitize(byId['QE-AOF-FE-002'].actual || 'See error');
        }
        byId['QE-AOF-FE-002'].screenshot = byId['QE-AOF-FE-002'].screenshot || (await shot('negative-failure.png', 'QE-AOF-FE-002 failure evidence').catch(() => null));
      }

      // ---------- QE-AOF-FE-003: required TCheckbox unchecked ----------
      currentId = 'QE-AOF-FE-003';
      try {
        await openFreshModal();
        await fillAddress(sfPage, A);
        await fillRemainingAdditional(new Set(['modal-additional-0', 'modal-additional-1', 'modal-additional-2', 'modal-additional-3', 'modal-additional-4', 'modal-additional-5', 'modal-additional-6-0', 'modal-additional-6-1', 'modal-additional-6-2']));
        await sfPage.locator('#modal-additional-4').uncheck({ force: true }).catch(() => {});
        const textareaBefore = await readTextareaFor(sfPage, firstProduct);
        const clicked = await clickModalSubmit(sfPage);
        if (!clicked) throw new Error('Submit1 button not found/clickable.');
        await sfPage.waitForTimeout(2_500);
        const stillOpen = await modalVisible(sfPage);
        const textareaAfter = await readTextareaFor(sfPage, firstProduct);
        const obs = await fieldObservation(sfPage, '#modal-additional-4');
        const negShot = await shot('negative-required-checkbox.png', 'QE-AOF-FE-003 required checkbox validation');
        byId['QE-AOF-FE-003'].screenshot = negShot;
        if (!stillOpen || textareaAfter !== textareaBefore) {
          byId['QE-AOF-FE-003'].defect = 'Application defect: required unchecked TCheckbox did not block submission.';
          throw new Error(`Unchecked required TCheckbox was submitted (modalOpen=${stillOpen}, textareaChanged=${textareaAfter !== textareaBefore}).`);
        }
        byId['QE-AOF-FE-003'].status = 'Passed';
        byId['QE-AOF-FE-003'].actual = sanitize(
          `Blocked: modal stayed open, association unchanged; checkbox validity=${obs.valid} msg="${obs.message}".`
        );
      } catch (e) {
        if (byId['QE-AOF-FE-003'].status === 'Not executed') {
          byId['QE-AOF-FE-003'].status = 'Failed';
          byId['QE-AOF-FE-003'].error = sanitize(e && e.message ? e.message : e);
          byId['QE-AOF-FE-003'].actual = sanitize(byId['QE-AOF-FE-003'].actual || 'See error');
        }
        byId['QE-AOF-FE-003'].screenshot = byId['QE-AOF-FE-003'].screenshot || (await shot('negative-required-checkbox-failure.png', 'QE-AOF-FE-003 failure evidence').catch(() => null));
      }

      // ---------- QE-AOF-FE-004: required Tradio unselected ----------
      currentId = 'QE-AOF-FE-004';
      try {
        await openFreshModal();
        await fillAddress(sfPage, A);
        await fillRemainingAdditional(new Set(['modal-additional-0', 'modal-additional-1', 'modal-additional-2', 'modal-additional-3', 'modal-additional-4', 'modal-additional-5', 'modal-additional-6-0', 'modal-additional-6-1', 'modal-additional-6-2']));
        // Radios cannot be unselected by clicking another option; reset via
        // the same clear the app does on reopen (checked=false + change event).
        await sfPage.evaluate(() => {
          document.querySelectorAll('#modal-additional-6-0,#modal-additional-6-1,#modal-additional-6-2').forEach((el) => {
            el.checked = false;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          });
        });
        const textareaBefore = await readTextareaFor(sfPage, firstProduct);
        const clicked = await clickModalSubmit(sfPage);
        if (!clicked) throw new Error('Submit1 button not found/clickable.');
        await sfPage.waitForTimeout(2_500);
        const stillOpen = await modalVisible(sfPage);
        const textareaAfter = await readTextareaFor(sfPage, firstProduct);
        const obs = await fieldObservation(sfPage, '#modal-additional-6-0');
        const negShot = await shot('negative-required-radio.png', 'QE-AOF-FE-004 required radio validation');
        byId['QE-AOF-FE-004'].screenshot = negShot;
        if (!stillOpen || textareaAfter !== textareaBefore) {
          byId['QE-AOF-FE-004'].defect = 'Application defect: unselected required Tradio did not block submission.';
          throw new Error(`Unselected required Tradio was submitted (modalOpen=${stillOpen}, textareaChanged=${textareaAfter !== textareaBefore}).`);
        }
        byId['QE-AOF-FE-004'].status = 'Passed';
        byId['QE-AOF-FE-004'].actual = sanitize(
          `Blocked: modal stayed open, association unchanged; radio validity=${obs.valid} msg="${obs.message}".`
        );
      } catch (e) {
        if (byId['QE-AOF-FE-004'].status === 'Not executed') {
          byId['QE-AOF-FE-004'].status = 'Failed';
          byId['QE-AOF-FE-004'].error = sanitize(e && e.message ? e.message : e);
          byId['QE-AOF-FE-004'].actual = sanitize(byId['QE-AOF-FE-004'].actual || 'See error');
        }
        byId['QE-AOF-FE-004'].screenshot = byId['QE-AOF-FE-004'].screenshot || (await shot('negative-required-radio-failure.png', 'QE-AOF-FE-004 failure evidence').catch(() => null));
      }
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Failed';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
        byId[currentId].actual = 'Not verified (fatal)';
      }
    } finally {
      await writeReports({
        outDir: OUT_DIR,
        baseName: 'additional-fields-storefront-report',
        title: 'QE Multiship Additional Other Fields (Storefront) - Execution Report',
        meta,
        results,
        testInfo,
      }).catch(() => {});
      // Close only the Storefront tab after report completion; Admin preserved.
      if (sfPage) await sfPage.close().catch(() => {});
      if (cdp) {
        if (adminPage.url() !== startUrl) {
          await adminPage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
        }
        await cdp.disconnect().catch(() => {});
      }
    }

    const failed = results.filter((r) => r.status === 'Failed' || r.status === 'Not executed');
    expect(
      failed.length,
      `Additional Other Fields storefront incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});

const DATA_INVALID_EMAIL = 'invalid-email';
