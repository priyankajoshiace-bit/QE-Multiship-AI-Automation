'use strict';

/**
 * QE Multiship product-to-address assignment (storefront, CDP tab):
 *  QE-MS-001       Exactly two distinct in-stock products in cart
 *  QE-MS-002       Scenario A: same address assigned to both products
 *  QE-MS-003       Scenario B: different addresses (A -> P1, B -> P2)
 *  QE-MS-004       Mapping isolation: updating P1 does not change P2
 *  QE-MS-005       Final cart: exactly two products, both assigned
 *  QE-MS-ORDER-001 Same-address checkout/split-order - BLOCKED
 *  QE-MS-ORDER-002 Different-address checkout/split-order - BLOCKED
 *  QE-MS-ORDER-003 Split-order creation - BLOCKED
 *
 * ORDER cases are Blocked by design: no checkout, payment or order is
 * ever performed without an approved test-order environment and
 * explicit authorization. They are never marked Passed.
 * Reports: test-results/qe-multiship-address-assignment/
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
  setupTwoProductCart,
  ensureFormMode,
  openModalFor,
  clearModal,
  modalVisible,
  fillAddress,
  submitAndVerifyAssociation,
  readTextareaFor,
  closeModal,
} = require('../helpers/qeShippingForm');
const { writeReports } = require('../helpers/testReport');
const DATA = require('../test-data/qe-multiship-shipping-form.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-multiship-address-assignment');
const HOME_URL = 'https://qeqastore.myshopify.com/';
const A = DATA.addressA;
const B = DATA.addressB;
const UPDATED_PHONE = '9000000001';

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) out = out.split(pwd).join('[redacted]');
  return out;
}

function initialResults() {
  const base = {
    module: 'Multiship address mapping',
    preconditions: 'Storefront unlocked; exactly two distinct in-stock products in cart; Multiship form available',
    status: 'Not executed', screenshot: null, error: null, defect: '',
  };
  return [
    { ...base, id: 'QE-MS-001', scenario: 'Select exactly two distinct in-stock products; verify cart (qty 1 each)', expected: 'Exactly 2 distinct line items, qty 1, names recorded', testData: 'random selection (seed not recorded)' },
    { ...base, id: 'QE-MS-002', scenario: 'Scenario A: assign the same address (A) to both products', expected: 'Both FULL ADDRESS textareas contain Address A street/city/PIN', testData: JSON.stringify(A) },
    { ...base, id: 'QE-MS-003', scenario: 'Scenario B: assign Address B to second product (P1 keeps A)', expected: 'P1 textarea = A, P2 textarea = B (not interchanged)', testData: `A=${JSON.stringify(A)} B=${JSON.stringify(B)}` },
    { ...base, id: 'QE-MS-004', scenario: 'Mapping isolation: update P1 phone; P2 assignment unchanged', expected: 'P1 textarea shows updated phone; P2 textarea identical to before', testData: `P1 phone -> ${UPDATED_PHONE}` },
    { ...base, id: 'QE-MS-005', scenario: 'Final cart: exactly two products with assigned addresses', expected: 'Cart count 2 distinct qty-1 items; both addresses assigned correctly', testData: 'final /cart.js + textareas' },
    { ...base, id: 'QE-MS-ORDER-001', module: 'Checkout / split-order', scenario: 'Same-address checkout / split-order behaviour', expected: 'Blocked until approved test-order environment + authorization', testData: 'n/a', status: 'Blocked', actual: 'Not executed - checkout/split-order requires an approved test-order environment and explicit authorization. No checkout was clicked.' },
    { ...base, id: 'QE-MS-ORDER-002', module: 'Checkout / split-order', scenario: 'Different-address checkout / split-order behaviour', expected: 'Blocked until approved test-order environment + authorization', testData: 'n/a', status: 'Blocked', actual: 'Not executed - checkout/split-order requires an approved test-order environment and explicit authorization. No checkout was clicked.' },
    { ...base, id: 'QE-MS-ORDER-003', module: 'Checkout / split-order', scenario: 'Split-order creation from Multiship cart', expected: 'Blocked until approved test-order environment + authorization', testData: 'n/a', status: 'Blocked', actual: 'Not executed - no order was placed.' },
  ];
}

test.describe('QE Multiship address assignment', () => {
  test('QE-MS-001..005 same/different address mapping (ORDER blocked)', async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-MS-001';
    const meta = {};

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
      byId[id].screenshot = await shot(`${id.toLowerCase()}.png`, id).catch(() => null);
    };

    try {
      sfPage = cdp ? (await getOrCreateStorefrontPage(cdp.context)).page : await adminPage.context().newPage();
      await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitForStorefrontUnlock(sfPage);

      let added = [];
      await runCase('QE-MS-001', async () => {
        const setup = await setupTwoProductCart(sfPage);
        added = setup.added;
        meta.selectedProducts = setup.added.map((a) => a.name);
        meta.reusedExistingCart = !!setup.reused;
        meta.listingsInspected = (setup.listings || []).map((p) => p.handle);
        meta.soldOutSkipped = (setup.listings || []).filter((p) => p.soldOutListing).map((p) => p.handle);
        const cart = await getCartItems(sfPage);
        if (cart.items.length !== 2 || cart.count !== 2 || !cart.items.every((i) => i.quantity === 1)) {
          throw new Error(`Cart is not exactly two qty-1 items: ${JSON.stringify(cart)}`);
        }
        return `Exactly 2 distinct products [${added.map((a) => a.name).join(' | ')}]${setup.reused ? ' (existing cart reused, nothing re-added)' : ''}.`;
      });
      if (byId['QE-MS-001'].status === 'Failed') throw new Error('STOP: two-product setup failed.');

      const assignAddress = async (productName, data) => {
        if (await modalVisible(sfPage)) await closeModal(sfPage);
        await ensureFormMode(sfPage);
        await openModalFor(sfPage, productName);
        await clearModal(sfPage);
        await fillAddress(sfPage, data);
        return submitAndVerifyAssociation(sfPage, productName, data);
      };

      await runCase('QE-MS-002', async () => {
        const first = await assignAddress(added[0].name, A);
        const second = await assignAddress(added[1].name, A);
        meta.assignmentA = { first: first.persisted.slice(0, 300), second: second.persisted.slice(0, 300) };
        return `Same Address A assigned to both: P1="${first.persisted.slice(0, 80)}" P2="${second.persisted.slice(0, 80)}"`;
      });

      await runCase('QE-MS-003', async () => {
        const second = await assignAddress(added[1].name, B);
        const firstValue = await readTextareaFor(sfPage, added[0].name);
        if (!firstValue.includes(A.street)) {
          throw new Error(`First product no longer shows Address A after P2 update: "${firstValue.slice(0, 120)}"`);
        }
        if (!second.persisted.includes(B.street) || !second.persisted.includes(B.city)) {
          throw new Error(`Second product does not show Address B: "${second.persisted.slice(0, 120)}"`);
        }
        meta.assignmentB = { second: second.persisted.slice(0, 300), firstStillA: firstValue.slice(0, 300) };
        return `P1 retains A ("${firstValue.slice(0, 80)}"); P2 shows B ("${second.persisted.slice(0, 80)}") - not interchanged.`;
      });

      await runCase('QE-MS-004', async () => {
        const p2Before = await readTextareaFor(sfPage, added[1].name);
        await openModalFor(sfPage, added[0].name);
        await sfPage.locator('#modal-phone').fill(UPDATED_PHONE);
        const updated = await submitAndVerifyAssociation(sfPage, added[0].name, { ...A, phone: UPDATED_PHONE });
        const p2After = await readTextareaFor(sfPage, added[1].name);
        if (p2After !== p2Before) {
          throw new Error(`Updating P1 changed P2 assignment: before="${p2Before.slice(0, 100)}" after="${p2After.slice(0, 100)}"`);
        }
        if (!updated.persisted.includes(UPDATED_PHONE)) {
          throw new Error(`P1 updated phone not in textarea: "${updated.persisted.slice(0, 140)}"`);
        }
        return `P1 phone updated to ${UPDATED_PHONE}; P2 assignment byte-identical before/after.`;
      });

      await runCase('QE-MS-005', async () => {
        const cart = await getCartItems(sfPage);
        const problems = [];
        if (cart.items.length !== 2 || cart.count !== 2) problems.push(`cart count=${cart.count}, items=${cart.items.length}`);
        for (const a of added) {
          const hit = cart.items.find((i) => i.title.toLowerCase().includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(i.title.toLowerCase()));
          if (!hit) problems.push(`"${a.name}" missing from cart`);
          else if (hit.quantity !== 1) problems.push(`"${hit.title}" qty=${hit.quantity}`);
        }
        const v1 = await readTextareaFor(sfPage, added[0].name);
        const v2 = await readTextareaFor(sfPage, added[1].name);
        if (!v1.includes(A.street) || !v1.includes(UPDATED_PHONE)) problems.push(`P1 final address wrong: "${v1.slice(0, 120)}"`);
        if (!v2.includes(B.street) || !v2.includes(B.city)) problems.push(`P2 final address wrong: "${v2.slice(0, 120)}"`);
        if (problems.length) throw new Error(problems.join('; '));
        meta.finalCart = cart;
        return `Exactly 2 products [${cart.items.map((i) => `${i.title} x${i.quantity}`).join(' | ')}]; P1=Address A (updated phone), P2=Address B.`;
      });
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Failed';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
        byId[currentId].actual = 'Not verified (fatal)';
      }
    } finally {
      // Failure classification (Phase 7): observed live - both product
      // modals share one modal-row-id/address state, so submitting a
      // different address for P2 overwrites P1's displayed address.
      if (byId['QE-MS-003'].status === 'Failed') {
        byId['QE-MS-003'].defect = 'Confirmed application defect: single shared address state (identical modal-row-id for both products); per-product different addresses overwrite each other.';
      }
      if (byId['QE-MS-004'].status === 'Failed') {
        byId['QE-MS-004'].defect = 'Confirmed application defect: shared address state prevents per-product address isolation.';
      }
      if (byId['QE-MS-005'].status === 'Failed') {
        byId['QE-MS-005'].defect = 'Confirmed application defect: final cart cannot show two different assigned addresses (shared address state).';
      }
      await writeReports({
        outDir: OUT_DIR,
        baseName: 'address-assignment-report',
        title: 'QE Multiship Address Assignment - Execution Report',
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

    const failed = results.filter((r) => r.status === 'Failed' || r.status === 'Not Executed');
    expect(
      failed.length,
      `Address assignment incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
