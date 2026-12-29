'use strict';

/**
 * QE Multiship Settings -> Form -> Personal Information, all sub-tabs.
 * 18 configuration checks (3 sub-tabs x 6 properties) + save/persistence.
 *
 * Scope is driven by test-data/personal-information.data.js: only
 * non-null values are applied (currently only First Name Field Label =
 * "FIRSTNAME QA"); unspecified properties are verified unchanged.
 * Each property is its own scenario (QE-PI-FN/LN/PN-01..06) with
 * Original / Expected / Actual / Save&persistence status, collected
 * individually so one failure does not mask others. A property is
 * Pass only if its Admin input, its Preview reflection AND its
 * post-reload persisted value all match the expected (effective) value.
 *
 * Reuses the existing CDP/auth/QE helpers - no new login flow.
 * Reports: test-results/qe-personal-information/personal-information-report.{md,json}
 * plus before/after-edit/after-save screenshots attached to the HTML report.
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { getCdpBrowserForAuth } = require('../helpers/cdpBrowser');
const { loginToShopifyAdmin } = require('../helpers/shopifyAuth');
const { openQeMultiship } = require('../helpers/qeMultiship');
const { captureObscuredScreenshot } = require('../helpers/qeSettings');
const {
  waitForAppFrameReady,
  openSettingsFrame,
  expandPersonalInformation,
  switchFieldTab,
  readFieldConfig,
  applyFieldConfig,
  verifyPreview,
  submitFormSettings,
} = require('../helpers/qePersonalInformation');
const TEST_DATA = require('../test-data/personal-information.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-personal-information');

const FIELDS = [
  { ...TEST_DATA.firstName, idPrefix: 'FN' },
  { ...TEST_DATA.lastName, idPrefix: 'LN' },
  { ...TEST_DATA.phoneNumber, idPrefix: 'PN' },
];
const PROPERTIES = [
  { key: 'fieldLabel', label: 'Field Label' },
  { key: 'placeholderText', label: 'Placeholder Text' },
  { key: 'labelTextColor', label: 'Label Text Color' },
  { key: 'fontSize', label: 'Font Size (px)' },
  { key: 'required', label: 'Required Field?' },
  { key: 'display', label: 'Display Field?' },
];

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 400);
  const email = process.env.SHOPIFY_ADMIN_EMAIL;
  if (email) out = out.split(email).join('[redacted]').split(email.toLowerCase()).join('[redacted]');
  return out;
}
const sameValue = (a, b) => String(a) === String(b);

function sliceFor(field, key, value) {
  const slice = {
    prefix: field.prefix, tabLabel: field.tabLabel,
    fieldLabel: null, placeholderText: null, labelTextColor: null,
    fontSize: null, required: null, display: null,
  };
  slice[key] = value;
  return slice;
}

function initialResults() {
  const results = [];
  for (const field of FIELDS) {
    PROPERTIES.forEach((prop, i) => {
      results.push({
        id: `QE-PI-${field.idPrefix}-${String(i + 1).padStart(2, '0')}`,
        subTab: field.tabLabel,
        property: prop.label,
        key: prop.key,
        prefix: field.prefix,
        original: '',
        expected: '',
        actual: '',
        status: 'Not executed',
        savePersistence: 'Not executed',
        screenshot: null,
        error: null,
      });
    });
  }
  results.push({
    id: 'QE-PI-SAVE-01', subTab: '(all)', property: 'Save + persistence',
    key: '_save', prefix: null, original: '', expected: '', actual: '',
    status: 'Not executed', savePersistence: 'Not executed', screenshot: null, error: null,
  });
  return results;
}

function renderReport(results, generatedAt) {
  const lines = [
    '# QE Multiship Personal Information (all sub-tabs) - Test Report',
    '',
    `Generated: ${generatedAt}`,
    'Store: qeqastore',
    '',
    '| Test Case ID | Sub-tab | Property | Original | Expected | Actual | Status | Save & persistence | Screenshot | Error |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    const c = (v) => String(v ?? '').replace(/\|/g, '\\|');
    lines.push(`| ${r.id} | ${c(r.subTab)} | ${c(r.property)} | ${c(r.original)} | ${c(r.expected)} | ${c(r.actual)} | **${r.status}** | ${c(r.savePersistence)} | ${c(r.screenshot || '-')} | ${c(r.error || '')} |`);
  }
  lines.push('', `Summary: ${results.filter((r) => r.status === 'Pass').length}/${results.length} passed.`);
  return lines.join('\n') + '\n';
}

test.describe('QE Multiship Personal Information sub-tabs', () => {
  test('QE-PI-FN/LN/PN 18 settings + save persistence', async ({ page }, testInfo) => {
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    const saveEntry = byId['QE-PI-SAVE-01'];

    const cdp = await getCdpBrowserForAuth();
    const workPage = cdp ? cdp.page : page;
    const startUrl = workPage.url();

    const screenshot = async (fileName, attachName) => {
      const filePath = path.join(OUT_DIR, fileName);
      await captureObscuredScreenshot(workPage, filePath);
      await testInfo.attach(attachName, { path: filePath, contentType: 'image/png' }).catch(() => {});
      return path.relative(path.resolve(__dirname, '..'), filePath);
    };

    const originals = {};
    const effective = {}; // effective[key] per prefix after considering test data
    let savedOk = false;

    try {
      await loginToShopifyAdmin(workPage);
      await openQeMultiship(workPage);
      await waitForAppFrameReady(workPage);
      let frame = await openSettingsFrame(workPage);
      await expandPersonalInformation(workPage);

      // Originals for all 18 settings.
      for (const field of FIELDS) {
        originals[field.prefix] = await readFieldConfig(workPage, field.prefix);
        effective[field.prefix] = {};
        for (const { key } of PROPERTIES) {
          effective[field.prefix][key] = field[key] != null ? field[key] : originals[field.prefix][key];
        }
      }
      for (const r of results.filter((x) => x.prefix)) {
        r.original = sanitize(String(originals[r.prefix][r.key] ?? ''));
        r.expected = sanitize(String(effective[r.prefix][r.key] ?? ''));
      }

      // Per sub-tab: before shot, apply+verify each property, after-edit shot.
      for (const field of FIELDS) {
        await switchFieldTab(workPage, field.tabLabel);
        await screenshot(`before-pi-${field.idPrefix.toLowerCase()}.png`, `QE-PI-${field.idPrefix} before`);

        for (const { key, label } of PROPERTIES) {
          const entry = byId[`QE-PI-${field.idPrefix}-${String(PROPERTIES.findIndex((p) => p.key === key) + 1).padStart(2, '0')}`];
          const expected = effective[field.prefix][key];
          try {
            if (field[key] != null) {
              await applyFieldConfig(workPage, sliceFor(field, key, field[key]));
            }
            const readBack = await readFieldConfig(workPage, field.prefix);
            if (!sameValue(readBack[key], expected)) {
              throw new Error(`Admin input mismatch: expected "${expected}", got "${readBack[key]}".`);
            }
            const previewChecks = await verifyPreview(
              workPage,
              sliceFor(field, key, expected),
              String(effective[field.prefix].fieldLabel)
            );
            entry.actual = sanitize(`Admin="${readBack[key]}"; ${previewChecks.join('; ')}`);
            entry.status = 'Pass'; // provisional until persistence check
            entry.savePersistence = 'Pending save';
          } catch (error) {
            entry.status = 'Fail';
            entry.actual = sanitize(entry.actual || `expected "${expected}"`);
            entry.error = sanitize(error && error.message ? error.message : error);
            entry.savePersistence = 'Pending save';
          }
        }
        await screenshot(`after-edit-pi-${field.idPrefix.toLowerCase()}.png`, `QE-PI-${field.idPrefix} after edit (unsaved)`);
      }

      // Save once (approved): Submit1 + Unsaved-changes Save bar.
      const fieldsWithData = FIELDS.filter((f) => PROPERTIES.some(({ key }) => f[key] != null));
      const alreadyInDesiredState = fieldsWithData.every((field) =>
        PROPERTIES.every(({ key }) => field[key] == null || sameValue(originals[field.prefix][key], field[key]))
      );
      await submitFormSettings(workPage, { alreadyInDesiredState });
      savedOk = true;
      saveEntry.status = 'Pass';
      saveEntry.actual = sanitize('Save bar cleared (or already persisted).');
      saveEntry.savePersistence = 'Saved';

      // Reload and verify persistence for every property.
      await workPage.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
      await loginToShopifyAdmin(workPage);
      await openQeMultiship(workPage);
      await waitForAppFrameReady(workPage);
      frame = await openSettingsFrame(workPage);
      await expandPersonalInformation(workPage);

      for (const field of FIELDS) {
        await switchFieldTab(workPage, field.tabLabel);
        const persisted = await readFieldConfig(workPage, field.prefix);
        const shot = await screenshot(`after-save-pi-${field.idPrefix.toLowerCase()}.png`, `QE-PI-${field.idPrefix} after save`);
        for (const { key } of PROPERTIES) {
          const entry = results.find((r) => r.prefix === field.prefix && r.key === key);
          entry.screenshot = shot;
          const expected = effective[field.prefix][key];
          if (sameValue(persisted[key], expected)) {
            entry.savePersistence = 'Persisted';
            if (entry.status === 'Pass') {
              entry.actual = sanitize(`${entry.actual} After reload "${persisted[key]}" persisted.`);
            }
          } else {
            entry.savePersistence = 'Failed';
            if (entry.status === 'Pass') entry.status = 'Fail';
            entry.error = sanitize(
              `${entry.error ? entry.error + ' ' : ''}After reload "${persisted[key]}" != expected "${expected}".`
            );
          }
        }
      }
      saveEntry.actual = sanitize('Reloaded Settings; all 18 values re-read for persistence check.');
    } catch (error) {
      // Fatal phase failure: entries not yet verified stay Not executed;
      // the save entry records the failure if save never completed.
      if (!savedOk) {
        saveEntry.status = 'Fail';
        saveEntry.error = sanitize(error && error.message ? error.message : error);
        saveEntry.savePersistence = 'Not executed';
      }
      for (const r of results) {
        if (r.status === 'Pass' && r.savePersistence === 'Pending save') {
          r.savePersistence = 'Not executed';
          r.status = 'Fail';
          r.error = sanitize(`${r.error || ''} Save/persistence not verified (fatal: ${error.message.split('\n')[0]}).`.trim());
        }
      }
      if (!saveEntry.error) saveEntry.error = sanitize(error && error.message ? error.message : error);
      if (!saveEntry.actual) saveEntry.actual = 'Not completed';
    } finally {
      const generatedAt = new Date().toISOString();
      const report = { generatedAt, store: 'qeqastore', testData: TEST_DATA, originals, effective, results };
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const jsonPath = path.join(OUT_DIR, 'personal-information-report.json');
      const mdPath = path.join(OUT_DIR, 'personal-information-report.md');
      fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
      fs.writeFileSync(mdPath, renderReport(results, generatedAt));
      await testInfo.attach('QE Personal Information report (Markdown)', { path: mdPath, contentType: 'text/markdown' }).catch(() => {});
      await testInfo.attach('QE Personal Information report (JSON)', { path: jsonPath, contentType: 'application/json' }).catch(() => {});

      if (cdp) {
        if (startUrl && workPage.url() !== startUrl) {
          await workPage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
        }
        await cdp.disconnect();
      }
    }

    const failed = results.filter((r) => r.status !== 'Pass');
    expect(
      failed.length,
      `QE Personal Information incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
