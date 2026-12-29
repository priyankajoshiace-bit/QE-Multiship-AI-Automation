'use strict';

/**
 * QE Multiship Additional Other Fields (Admin):
 *  QE-AOF-001  Capture existing fields (originals) + before screenshot
 *  QE-AOF-002  Add Text field (Required, Line Item Properties)
 *  QE-AOF-003  Add Number field (Optional)
 *  QE-AOF-004  Add Textarea field (Optional)
 *  QE-AOF-005  Add Checkbox field (Required)
 *  QE-AOF-006  Add Date field (Optional)
 *  QE-AOF-007  Add Radio field (Required, 3 options)
 *  QE-AOF-008  Add Dropdown field (Optional, 3 options) + save checkpoint
 *  QE-AOF-009  Add Email field (Optional) - last (duplicate-type risk isolated)
 *  QE-AOF-010  Final save + reload: all 8 new fields persist, existing unchanged
 *
 * Existing fields are read-only for automation (never modified/deleted).
 * Idempotent: a demo field already present with the exact desired
 * config is reported as already-present instead of being re-added.
 * Reports: test-results/qe-additional-other-fields/
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { getCdpBrowserForAuth } = require('../helpers/cdpBrowser');
const { loginToShopifyAdmin } = require('../helpers/shopifyAuth');
const { openQeMultiship } = require('../helpers/qeMultiship');
const { waitForAppFrameReady } = require('../helpers/qePersonalInformation');
const {
  expandAdditionalSettings,
  readAdditionalFields,
  addField,
  findField,
  matchesConfig,
  verifyPreviewShowsField,
  removeLastGroup,
  submitFormSettings,
  captureObscuredScreenshot,
} = require('../helpers/qeAdditionalFields');
const { writeReports } = require('../helpers/testReport');
const DATA = require('../test-data/qe-additional-other-fields.data');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-additional-other-fields');
const FIELDS = DATA.fields; // [Text, Number, Textarea, Checkbox, Date, Radio, Dropdown, Email]

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 500);
  const email = process.env.SHOPIFY_ADMIN_EMAIL;
  if (email) out = out.split(email).join('[redacted]').split(email.toLowerCase()).join('[redacted]');
  return out;
}

function initialResults() {
  const results = [
    {
      id: 'QE-AOF-001', module: 'Additional Other Fields (Admin)',
      scenario: 'Capture existing Additional Other Fields (originals) + before screenshot',
      preconditions: 'Authenticated Admin qeqastore; Settings > Form > Additional Other Fields expanded',
      testData: 'read-only capture', expected: 'Existing fields recorded; no existing field modified',
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    },
  ];
  FIELDS.forEach((f, i) => {
    results.push({
      id: `QE-AOF-${String(i + 2).padStart(3, '0')}`, module: 'Additional Other Fields (Admin)',
      scenario: `Add ${f.type} field "${f.name}" (${f.validation === 'yes' ? 'Required' : 'Optional'}, ${f.placement}${f.options ? `, options ${f.options.join('/')}` : ''})`,
      preconditions: 'Additional Other Fields section expanded; existing fields untouched',
      testData: JSON.stringify(f),
      expected: `New field "${f.name}" configured in Admin and shown in Preview`,
      actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
    });
  });
  results.push({
    id: 'QE-AOF-010', module: 'Additional Other Fields (Admin)',
    scenario: 'Final save + reload: all successfully added fields persist, existing fields unchanged',
    preconditions: 'Demo fields added and verified in Admin + Preview (Email may be blocked by app duplicate-type restriction)',
    testData: JSON.stringify(FIELDS.map((f) => f.name)),
    expected: 'After reload all successfully added fields persist with correct config; existing fields unchanged',
    actual: '', status: 'Not executed', screenshot: null, error: null, defect: '',
  });
  return results;
}

test.describe('QE Multiship Additional Other Fields', () => {
  test('QE-AOF-001..010 add demo fields, save, verify persistence', async ({ page }, testInfo) => {
    test.setTimeout(900_000);
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-AOF-001';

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

    let originalExisting = [];
    const reloadAndRead = async () => {
      await workPage.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
      await loginToShopifyAdmin(workPage);
      await openQeMultiship(workPage);
      await waitForAppFrameReady(workPage);
      await expandAdditionalSettings(workPage);
      return readAdditionalFields(workPage);
    };

    try {
      await loginToShopifyAdmin(workPage);
      await openQeMultiship(workPage);
      await waitForAppFrameReady(workPage);
      await expandAdditionalSettings(workPage);

      await runCase('QE-AOF-001', async () => {
        originalExisting = await readAdditionalFields(workPage);
        const s = await shot('before-additional-fields.png', 'QE-AOF-001 before');
        byId['QE-AOF-001'].screenshot = s;
        const names = originalExisting.map((g) => `${g.name}(${g.type}/${g.validation})`).join(', ');
        return `Existing fields (${originalExisting.length}): ${names}.`;
      });

      for (let i = 0; i < FIELDS.length; i += 1) {
        const cfg = FIELDS[i];
        const id = `QE-AOF-${String(i + 2).padStart(3, '0')}`;
        await runCase(id, async () => {
          const before = await readAdditionalFields(workPage);
          const already = findField(before, cfg.name);
          if (already) {
            if (!matchesConfig(already, cfg)) {
              throw new Error(`"${cfg.name}" already exists with different config ${JSON.stringify(already)} - not modifying it.`);
            }
            return `Already present with correct config (idempotent rerun): ${cfg.name} (${cfg.type}/${cfg.validation}/${cfg.placement}${cfg.options ? `, options ${cfg.options.join('/')}` : ''}).`;
          }
          let readBack;
          try {
            readBack = await addField(workPage, cfg);
          } catch (e) {
            if (cfg.type === 'email' && /disabled/.test(e.message)) {
              // Draft group (name filled, type unselectable) must be removed
              // so it cannot block the final save of the other fields.
              await removeLastGroup(workPage).catch(() => {});
              byId[id].defect =
                'Confirmed application restriction: Email type option is disabled because an email field (TEmail) already exists; a second Email field cannot be added.';
            }
            throw e;
          }
          if (!matchesConfig(readBack, cfg)) {
            throw new Error(`Admin group mismatch for "${cfg.name}": ${JSON.stringify(readBack)}`);
          }
          const preview = await verifyPreviewShowsField(workPage, cfg);
          let extra = '';
          if (cfg.type === 'dropdown') {
            // Save checkpoint before the Email field (duplicate-type risk last).
            const beforeSaveShot = await shot('after-edit-additional-fields.png', 'QE-AOF-008 after edit (unsaved)');
            byId[id].screenshot = beforeSaveShot;
            await submitFormSettings(workPage, { alreadyInDesiredState: false });
            const afterReload = await reloadAndRead();
            const persisted = findField(afterReload, cfg.name);
            if (!matchesConfig(persisted, cfg)) throw new Error(`Dropdown field not persisted after save: ${JSON.stringify(persisted)}`);
            extra = ' Saved checkpoint passed (persisted after reload).';
          }
          return `Added "${cfg.name}" (${cfg.type}/${cfg.validation}/${cfg.placement}${cfg.options ? `, options ${cfg.options.join('/')}` : ''}); Admin group verified; ${preview}.${extra}`;
        });
      }

      await runCase('QE-AOF-010', async () => {
        const beforeSave = await readAdditionalFields(workPage);
        const alreadyAll = FIELDS.every((cfg) => matchesConfig(findField(beforeSave, cfg.name), cfg));
        await submitFormSettings(workPage, { alreadyInDesiredState: alreadyAll });
        const finalGroups = await reloadAndRead();
        const problems = [];
        for (const cfg of FIELDS) {
          const g = findField(finalGroups, cfg.name);
          if (!matchesConfig(g, cfg)) problems.push(`new field "${cfg.name}" missing/mismatched after reload: ${JSON.stringify(g)}`);
        }
        for (const orig of originalExisting) {
          const now = findField(finalGroups, orig.name);
          const expectCfg = {
            ...orig,
            options: orig.type === 'radio' || orig.type === 'dropdown' ? orig.options : undefined,
          };
          if (!matchesConfig(now, expectCfg)) {
            problems.push(`existing field "${orig.name}" changed: ${JSON.stringify(orig)} -> ${JSON.stringify(now)}`);
          }
        }
        if (problems.length) throw new Error(problems.join('; '));
        const s = await shot('after-save-additional-fields.png', 'QE-AOF-010 after save + reload');
        byId['QE-AOF-010'].screenshot = s;
        return `Persisted after reload: 8 new fields present with correct config; ${originalExisting.length} pre-existing fields unchanged (total groups=${finalGroups.length}).`;
      });
    } catch (error) {
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        byId[currentId].status = 'Failed';
        byId[currentId].error = sanitize(error && error.message ? error.message : error);
        byId[currentId].actual = 'Not verified (fatal)';
      }
    } finally {
      const meta = { demoFields: FIELDS, originalExisting };
      await writeReports({
        outDir: OUT_DIR,
        baseName: 'additional-fields-report',
        title: 'QE Multiship Additional Other Fields - Execution Report',
        meta,
        results,
        testInfo,
      }).catch(() => {});
      try {
        const bugs = results
          .filter((r) => r.status === 'Failed')
          .map((r, i) => ({
            bugId: `BUG-AOF-${String(i + 1).padStart(3, '0')}`,
            relatedTestCaseId: r.id,
            module: r.module,
            title: r.scenario,
            description: r.error || r.actual,
            stepsToReproduce: 'Open Settings > Form > Additional Other Fields; apply the scenario configuration; observe the failure recorded in Actual/Error.',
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
          path.join(OUT_DIR, 'additional-fields-bug-report.json'),
          JSON.stringify({ generatedAt: new Date().toISOString(), bugs }, null, 2)
        );
        fs.writeFileSync(
          path.join(OUT_DIR, 'additional-fields-bug-report.md'),
          ['# QE Multiship Additional Other Fields - Bug Report', '',
           bugs.length ? bugs.map((b) => `## ${b.bugId} [${b.relatedTestCaseId}] ${b.title}\n\n- Severity: ${b.severity} | Priority: ${b.priority} | Status: ${b.status}\n- Expected: ${b.expected}\n- Actual: ${b.actual}\n- Evidence: ${b.screenshot}`).join('\n\n') : 'No bugs found in this run.',
           ''].join('\n')
        );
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
      `Additional Other Fields incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
