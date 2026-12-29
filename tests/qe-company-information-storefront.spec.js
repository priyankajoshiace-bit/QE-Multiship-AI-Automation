'use strict';

/**
 * QE Multiship Company Information - Storefront verification:
 *  QE-CI-FE-001  Shipping Form opens; Company field visible
 *  QE-CI-FE-002  Field label matches saved Admin value
 *  QE-CI-FE-003  Placeholder matches saved Admin value
 *  QE-CI-FE-004  Label color + font size match saved Admin values
 *  QE-CI-FE-005  Required indicator + visibility match Admin
 *  QE-CI-FE-006  Valid dummy Company data accepted
 *  QE-CI-FE-007  Empty Company blocks submit (required validation)
 *
 * Expected values are read back from the saved Admin configuration
 * (read-only) in this test. Admin work stays on the Admin tab; all
 * storefront work uses the separate CDP Storefront tab, which is
 * left open by this spec (the random-products spec closes its tab).
 * No checkout/order/payment. Reports in
 * test-results/qe-company-information/storefront/.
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
  openSettingsFrame,
  expandCompanySection,
  readFieldConfig,
} = require('../helpers/qeCompanyInformation');
const { openModalFor, modalVisible, clearModal, closeModal, clickModalSubmit, fieldObservation } = require('../helpers/qeShippingForm');
const { getCartItems } = require('../helpers/storefrontProducts');
const { writeReports } = require('../helpers/testReport');
const DATA = require('../test-data/qe-company-information.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-company-information', 'storefront');
const HOME_URL = 'https://qeqastore.myshopify.com/';
const COMPANY = DATA.company;

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const pwd = process.env.STOREFRONT_PASSWORD;
  if (pwd) out = out.split(pwd).join('[redacted]');
  return out;
}

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

function initialResults() {
  const defs = [
    ['QE-CI-FE-001', 'Shipping Form opens; Company field visible', 'Modal opens; #modal-company visible'],
    ['QE-CI-FE-002', 'Company field label matches saved Admin value', `Label = "${COMPANY.fieldLabel}" (case-insensitive, * stripped)`],
    ['QE-CI-FE-003', 'Company placeholder matches saved Admin value', `Placeholder = "${COMPANY.placeholderText}"`],
    ['QE-CI-FE-004', 'Company label color and font size match Admin', `Color ${COMPANY.labelTextColor}, Font ${COMPANY.fontSize}px`],
    ['QE-CI-FE-005', 'Company required indicator and visibility match Admin', 'Required * shown; field visible (Display=Yes)'],
    ['QE-CI-FE-006', 'Valid dummy Company data accepted', `Value "${COMPANY.dummyEntry}" retained without validation error`],
    ['QE-CI-FE-007', 'Empty Company blocks submit', 'Submission prevented with Company required validation'],
  ];
  return defs.map(([id, scenario, expected]) => ({
    id, module: 'Company Information (Storefront)', scenario,
    preconditions: 'Storefront unlocked; saved Admin Company configuration present; cart has products; Multiship form opened',
    testData: id === 'QE-CI-FE-006' ? COMPANY.dummyEntry : 'saved Admin Company values',
    expected, actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
  }));
}

test.describe('QE Multiship Company Information (Storefront)', () => {
  test('QE-CI-FE-001..007 storefront Company field matches Admin', async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-CI-FE-001';
    const meta = {};

    const cdp = await getCdpBrowserForAuth();
    const adminPage = cdp ? cdp.page : page;
    const startUrl = adminPage.url();
    let sfPage = null;

    const shot = async (fileName, attachName) => {
      const filePath = path.join(OUT_DIR, fileName);
      fs.mkdirSync(OUT_DIR, { recursive: true });
      await sfPage.screenshot({ path: filePath, timeout: 60_000 }).catch(async () => {
        await captureObscuredScreenshot(sfPage, filePath).catch(() => {});
      });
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
      byId[id].screenshot = await shot(`${id.toLowerCase()}-company.png`, id).catch(() => null);
    };

    let expectedAdmin = null;
    try {
      // Expected values: read back saved Admin Company config (read-only).
      await loginToShopifyAdmin(adminPage);
      await openQeMultiship(adminPage);
      await openSettingsFrame(adminPage);
      await expandCompanySection(adminPage);
      expectedAdmin = await readFieldConfig(adminPage, COMPANY.prefix);
      meta.adminSavedCompany = expectedAdmin;

      sfPage = cdp ? (await getOrCreateStorefrontPage(cdp.context)).page : await adminPage.context().newPage();
      await sfPage.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitForStorefrontUnlock(sfPage);

      const cart = await getCartItems(sfPage);
      if (!cart.count) throw new Error('Cart is empty; run the random-products or PI admin spec first to seed two products.');
      const firstProduct = cart.items[0].title;

      await runCase('QE-CI-FE-001', async () => {
        await sfPage.goto('https://qeqastore.myshopify.com/pages/multi-address-shipping', { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await waitForStorefrontUnlock(sfPage);
        await sfPage.goto('https://qeqastore.myshopify.com/cart', { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await sfPage.waitForTimeout(3_000);
        await openModalFor(sfPage, firstProduct);
        const visible = await sfPage.locator('#modal-company:visible').count();
        if (!visible) throw new Error('Company field (#modal-company) not visible in Shipping Form.');
        return `Shipping Form modal open for "${firstProduct}"; Company field visible.`;
      });

      const companyField = () =>
        sfPage.locator('#modal-company').evaluate((el) => {
          let lab = el.labels && el.labels.length ? el.labels[0] : el.closest('label');
          if (!lab && el.id) { try { lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); } catch {} }
          if (!lab) { const g = el.closest('div'); lab = g ? g.querySelector('label') : null; }
          const target = lab ? lab.querySelector('span') || lab : null;
          const cs = target ? getComputedStyle(target) : null;
          return {
            labelRaw: lab ? (lab.innerText || '').trim() : '',
            label: lab ? (lab.innerText || '').trim().replace(/\s+/g, ' ').replace(/\s*\*$/, '') : '',
            hasStar: lab ? (lab.innerText || '').includes('*') : false,
            placeholder: el.getAttribute('placeholder') || '',
            required: el.required === true,
            color: cs ? cs.color : null,
            font: cs ? cs.fontSize : null,
            value: el.value || '',
          };
        });

      await runCase('QE-CI-FE-002', async () => {
        const f = await companyField();
        if (f.label.toLowerCase() !== String(expectedAdmin.fieldLabel).toLowerCase()) {
          throw new Error(`Label "${f.label}" != Admin "${expectedAdmin.fieldLabel}".`);
        }
        return `Label "${f.label}" matches Admin "${expectedAdmin.fieldLabel}".`;
      });

      await runCase('QE-CI-FE-003', async () => {
        const f = await companyField();
        if (f.placeholder !== String(expectedAdmin.placeholderText || '')) {
          throw new Error(`Placeholder "${f.placeholder}" != Admin "${expectedAdmin.placeholderText}".`);
        }
        return `Placeholder "${f.placeholder}" matches Admin.`;
      });

      await runCase('QE-CI-FE-004', async () => {
        const f = await companyField();
        const problems = [];
        const expectedRgb = hexToRgb(expectedAdmin.labelTextColor);
        if (expectedRgb && f.color !== expectedRgb) problems.push(`color ${f.color} != ${expectedRgb} (${expectedAdmin.labelTextColor})`);
        if (f.font !== `${expectedAdmin.fontSize}px`) problems.push(`font ${f.font} != ${expectedAdmin.fontSize}px`);
        if (problems.length) throw new Error(problems.join('; '));
        return `Label color ${f.color}, font ${f.font} match Admin (${expectedAdmin.labelTextColor}, ${expectedAdmin.fontSize}px).`;
      });

      await runCase('QE-CI-FE-005', async () => {
        const f = await companyField();
        const problems = [];
        if (Boolean(expectedAdmin.required) !== (f.hasStar || f.required)) problems.push(`required mismatch (admin=${expectedAdmin.required}, star=${f.hasStar}, attr=${f.required})`);
        if (!expectedAdmin.display) problems.push('field should be hidden per Admin Display=No');
        if (problems.length) throw new Error(problems.join('; '));
        return `Required indicator present (star=${f.hasStar}, attr=${f.required}); field visible per Display=${expectedAdmin.display}.`;
      });

      await runCase('QE-CI-FE-006', async () => {
        await sfPage.locator('#modal-company').fill(COMPANY.dummyEntry);
        await sfPage.locator('#modal-company').press('Tab');
        await sfPage.waitForTimeout(1_200);
        const v = await sfPage.locator('#modal-company').inputValue();
        const obs = await fieldObservation(sfPage, '#modal-company');
        if (v !== COMPANY.dummyEntry) throw new Error(`Company value not retained: "${v}"`);
        if (obs && obs.valid === false) throw new Error(`Company value flagged invalid: ${JSON.stringify(obs)}`);
        return `Dummy Company "${v}" accepted (validity=${obs ? obs.valid : 'n/a'}).`;
      });

      await runCase('QE-CI-FE-007', async () => {
        await sfPage.locator('#modal-company').fill('');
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
        const stillOpen = await modalVisible(sfPage);
        const obs = await fieldObservation(sfPage, '#modal-company');
        if (!stillOpen) throw new Error('Form submitted/closed with empty Company - validation defect.');
        return `Empty Company blocked submit (modal open; field validity=${obs.valid}, msg="${obs.message}").`;
      });

      await closeModal(sfPage).catch(() => {});
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Failed';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
        byId[currentId].actual = 'Not verified (fatal)';
      }
    } finally {
      await writeReports({
        outDir: OUT_DIR,
        baseName: 'company-information-storefront-report',
        title: 'QE Multiship Company Information (Storefront) - Execution Report',
        meta,
        results,
        testInfo,
      }).catch(() => {});
      if (cdp) {
        if (adminPage.url() !== startUrl) {
          await adminPage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
        }
        await cdp.disconnect().catch(() => {});
      }
    }

    const failed = results.filter((r) => r.status !== 'Passed');
    expect(
      failed.length,
      `Company storefront incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
