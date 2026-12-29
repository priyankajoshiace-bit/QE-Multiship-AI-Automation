'use strict';

/**
 * QE Multiship Company Information (Admin) configuration:
 *  QE-CI-001  Capture original values + before screenshot
 *  QE-CI-002  Field Label      -> COMPANY QA
 *  QE-CI-003  Placeholder Text -> Enter Company Name QA
 *  QE-CI-004  Label Text Color -> #0B5FFF
 *  QE-CI-005  Font Size        -> 18px
 *  QE-CI-006  Required Field?  -> Yes (Required)
 *  QE-CI-007  Display Field?   -> Yes (Visible)
 *  QE-CI-008  Save (Submit1 + Unsaved-changes bar) + reload persistence
 *
 * Reuses the Personal Information primitives (read/apply/preview/save)
 * via helpers/qeCompanyInformation.js. No other Admin section is touched.
 * Reports: test-results/qe-company-information/
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { getCdpBrowserForAuth } = require('../helpers/cdpBrowser');
const { loginToShopifyAdmin, saveAuthState, AUTH_STATE_FILE } = require('../helpers/shopifyAuth');
const { openQeMultiship } = require('../helpers/qeMultiship');
const {
  waitForAppFrameReady,
  openSettingsFrame,
  expandCompanySection,
  readFieldConfig,
  applyFieldConfig,
  verifyPreview,
  submitFormSettings,
  captureObscuredScreenshot,
} = require('../helpers/qeCompanyInformation');
const { writeReports } = require('../helpers/testReport');
const DATA = require('../test-data/qe-company-information.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-company-information');
const COMPANY = DATA.company;

const PROPS = [
  ['fieldLabel', 'Field Label'],
  ['placeholderText', 'Placeholder Text'],
  ['labelTextColor', 'Label Text Color'],
  ['fontSize', 'Font Size (px)'],
  ['required', 'Required Field?'],
  ['display', 'Display Field?'],
];

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const email = process.env.SHOPIFY_ADMIN_EMAIL;
  if (email) out = out.split(email).join('[redacted]').split(email.toLowerCase()).join('[redacted]');
  return out;
}

function initialResults() {
  const results = [
    {
      id: 'QE-CI-001', module: 'Company Information (Admin)', scenario: 'Capture original Company values + before screenshot',
      preconditions: 'Authenticated Admin qeqastore; Settings > Form > Company Information expanded',
      testData: 'read-only capture', expected: 'Original values recorded for all six properties',
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    },
  ];
  PROPS.forEach(([key, label], i) => {
    results.push({
      id: `QE-CI-${String(i + 2).padStart(3, '0')}`, module: 'Company Information (Admin)',
      scenario: `Configure ${label} = ${COMPANY[key]}`,
      preconditions: 'Company Information section expanded; originals captured (QE-CI-001)',
      testData: `${key}=${COMPANY[key]}`, expected: `Admin input and Preview show ${label} = ${COMPANY[key]}`,
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    });
  });
  results.push({
    id: 'QE-CI-008', module: 'Company Information (Admin)', scenario: 'Save via Unsaved-changes bar and verify persistence after reload',
    preconditions: 'All six properties updated and verified in Admin + Preview',
    testData: JSON.stringify(COMPANY), expected: 'After reload all six values persist',
    actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
  });
  return results;
}

test.describe('QE Multiship Company Information (Admin)', () => {
  test('QE-CI-001..008 configure and persist Company Information', async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-CI-001';

    const cdp = await getCdpBrowserForAuth();
    const workPage = cdp ? cdp.page : page;
    const startUrl = workPage.url();

    const shot = async (fileName, attachName) => {
      const filePath = path.join(OUT_DIR, fileName);
      await captureObscuredScreenshot(workPage, filePath);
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
    };

    let originals = null;
    try {
      await loginToShopifyAdmin(workPage);
      if (!cdp) await saveAuthState(workPage, AUTH_STATE_FILE).catch(() => {});
      await openQeMultiship(workPage);
      await waitForAppFrameReady(workPage);
      await openSettingsFrame(workPage);
      const frame = await expandCompanySection(workPage);
      void frame;

      await runCase('QE-CI-001', async () => {
        originals = await readFieldConfig(workPage, COMPANY.prefix);
        const s = await shot('before-company.png', 'QE-CI-001 before');
        byId['QE-CI-001'].screenshot = s;
        return `Originals: label="${originals.fieldLabel}" placeholder="${originals.placeholderText}" color=${originals.labelTextColor} font=${originals.fontSize} required=${originals.required} display=${originals.display}.`;
      });
      if (!originals) throw new Error('Originals were not captured (QE-CI-001 failed).');

      const sliceFor = (key) => {
        const s = {
          prefix: COMPANY.prefix, tabLabel: COMPANY.sectionHeading,
          fieldLabel: null, placeholderText: null, labelTextColor: null,
          fontSize: null, required: null, display: null,
        };
        s[key] = COMPANY[key];
        return s;
      };

      for (let i = 0; i < PROPS.length; i += 1) {
        const [key, label] = PROPS[i];
        const id = `QE-CI-${String(i + 2).padStart(3, '0')}`;
        await runCase(id, async () => {
          await applyFieldConfig(workPage, sliceFor(key));
          const now = await readFieldConfig(workPage, COMPANY.prefix);
          const expected = key === 'fontSize' ? String(COMPANY[key]) : COMPANY[key];
          const norm = (v) => (key === 'labelTextColor' ? String(v).toLowerCase() : String(v));
          if (norm(now[key]) !== norm(expected)) {
            throw new Error(`Admin input mismatch for ${label}: expected "${expected}", got "${now[key]}".`);
          }
          const checks = await verifyPreview(workPage, sliceFor(key), COMPANY.fieldLabel);
          return `Admin ${label}="${now[key]}"; ${checks.join('; ')}.`;
        });
      }

      await runCase('QE-CI-008', async () => {
        const afterEditShot = await shot('after-edit-company.png', 'QE-CI-008 after edit (unsaved)');
        byId['QE-CI-008'].screenshot = afterEditShot;
        const normVal = (key, v) => (key === 'labelTextColor' ? String(v).toLowerCase() : String(v));
        const alreadyInDesiredState = PROPS.every(([key]) => normVal(key, originals[key]) === normVal(key, COMPANY[key]));
        await submitFormSettings(workPage, { alreadyInDesiredState });
        await workPage.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
        await loginToShopifyAdmin(workPage);
        await openQeMultiship(workPage);
        await waitForAppFrameReady(workPage);
        await openSettingsFrame(workPage);
        await expandCompanySection(workPage);
        const persisted = await readFieldConfig(workPage, COMPANY.prefix);
        const mismatches = PROPS.filter(([key]) => {
          const norm = (v) => (key === 'labelTextColor' ? String(v).toLowerCase() : String(v));
          return norm(persisted[key]) !== norm(COMPANY[key]);
        }).map(
          ([key, label]) => `${label}: expected "${COMPANY[key]}", got "${persisted[key]}"`
        );
        if (mismatches.length) throw new Error(`Persistence mismatch: ${mismatches.join('; ')}`);
        const afterSaveShot = await shot('after-save-company.png', 'QE-CI-008 after save + reload');
        byId['QE-CI-008'].screenshot = afterSaveShot;
        return `Saved and persisted after reload: label="${persisted.fieldLabel}" placeholder="${persisted.placeholderText}" color=${persisted.labelTextColor} font=${persisted.fontSize} required=${persisted.required} display=${persisted.display}.`;
      });
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Failed';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
        byId[currentId].actual = 'Not verified (fatal)';
      }
    } finally {
      const meta = { companyTestData: COMPANY, originals };
      const counts = await writeReports({
        outDir: OUT_DIR,
        baseName: 'company-information-admin-report',
        title: 'QE Multiship Company Information (Admin) - Execution Report',
        meta,
        results,
        testInfo,
      }).catch(() => null);
      void counts;
      // Bug report artifact (empty when nothing failed).
      try {
        const bugs = results
          .filter((r) => r.status === 'Failed')
          .map((r, i) => ({
            bugId: `BUG-CI-${String(i + 1).padStart(3, '0')}`,
            relatedTestCaseId: r.id,
            module: r.module,
            title: r.scenario,
            description: r.error || r.actual,
            stepsToReproduce: 'Open Settings > Form > Company Information; apply the scenario configuration; observe the failure recorded in Actual/Error.',
            testData: r.testData,
            expected: r.expected,
            actual: r.actual,
            severity: 'Major',
            priority: 'High',
            status: 'Open / To Be Confirmed by Developer',
            screenshot: r.screenshot || '',
          }));
        fs.mkdirSync(OUT_DIR, { recursive: true });
        fs.writeFileSync(
          path.join(OUT_DIR, 'company-information-bug-report.json'),
          JSON.stringify({ generatedAt: new Date().toISOString(), bugs }, null, 2)
        );
        const md = [
          '# QE Multiship Company Information - Bug Report',
          '',
          bugs.length ? bugs.map((b) => `## ${b.bugId} [${b.relatedTestCaseId}] ${b.title}\n\n- Severity: ${b.severity} | Priority: ${b.priority} | Status: ${b.status}\n- Expected: ${b.expected}\n- Actual: ${b.actual}\n- Evidence: ${b.screenshot}`).join('\n\n') : 'No bugs found in this run.',
          '',
        ].join('\n');
        fs.writeFileSync(path.join(OUT_DIR, 'company-information-bug-report.md'), md);
      } catch {}
      if (cdp) {
        if (startUrl && workPage.url() !== startUrl) {
          await workPage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
        }
        await cdp.disconnect().catch(() => {});
      }
    }

    const failed = results.filter((r) => r.status !== 'Passed');
    expect(
      failed.length,
      `Company Information incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
