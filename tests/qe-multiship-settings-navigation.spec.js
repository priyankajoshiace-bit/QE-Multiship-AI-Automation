'use strict';

/**
 * QE Multiship Settings navigation (read-only):
 *  Admin (qeqastore) -> Apps -> QE Multiship -> optional Update gate ->
 *  Dashboard -> Settings -> Form / General / Media Message /
 *  Translations / Advanced tabs, each verified + screenshotted.
 *
 * Reuses the existing CDP/auth/QE helpers - no new login flow.
 * The browser comes from Chrome over CDP when reachable
 * (helpers/cdpBrowser.js; your Chrome is never closed and its tab is
 * restored afterwards), otherwise the setup project's saved session in
 * a launched browser. No settings value is entered, changed or saved.
 *
 * Reporting: results are collected per scenario ID and written to
 * test-results/qe-multiship-settings/settings-navigation-report.{json,md}
 * and attached (with per-tab screenshots) to the Playwright HTML report.
 * A scenario is marked "Pass" only after it was actually executed and
 * verified; anything not reached stays "Not executed".
 */

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { getCdpBrowserForAuth } = require('../helpers/cdpBrowser');
const { loginToShopifyAdmin } = require('../helpers/shopifyAuth');
const { openQeMultiship } = require('../helpers/qeMultiship');
const {
  SETTINGS_TABS,
  handleAppUpdateGate,
  openQeSettings,
  verifySettingsTab,
  captureObscuredScreenshot,
  urlWithoutQuery,
} = require('../helpers/qeSettings');

const OUT_DIR = path.resolve(__dirname, '..', 'test-results', 'qe-multiship-settings');
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

function sanitize(text) {
  let out = String(text || '').split('\n')[0].slice(0, 300);
  const email = process.env.SHOPIFY_ADMIN_EMAIL;
  if (email) out = out.split(email).join('[redacted]').split(email.toLowerCase()).join('[redacted]');
  return out;
}

function initialResults() {
  const results = [
    {
      id: 'QE-SET-001',
      scenario: 'Open QE Multiship from Apps; handle Update gate if present; verify Dashboard on qeqastore',
      expected: 'QE Multiship dashboard displayed for store qeqastore (Update clicked only if shown)',
      actual: '',
      status: 'Not executed',
      screenshot: null,
      error: null,
    },
    {
      id: 'QE-SET-002',
      scenario: 'Open QE Multiship Settings from the app left navigation',
      expected: 'Settings page displayed with settings tabs',
      actual: '',
      status: 'Not executed',
      screenshot: null,
      error: null,
    },
  ];
  SETTINGS_TABS.forEach((tab, i) => {
    results.push({
      id: `QE-SET-00${i + 3}`,
      scenario: `Verify "${tab}" settings tab`,
      expected: `Tab "${tab}" visible and enabled; clicking it shows it selected with its content loaded`,
      actual: '',
      status: 'Not executed',
      screenshot: null,
      error: null,
    });
  });
  return results;
}

function renderMarkdownReport(results, generatedAt) {
  const lines = [
    '# QE Multiship Settings Navigation - Test Report',
    '',
    `Generated: ${generatedAt}`,
    `Store: qeqastore`,
    '',
    '| Test case ID | Scenario | Expected result | Actual result | Status | Screenshot evidence | Error details |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    const cell = (v) => String(v ?? '').replace(/\|/g, '\\|');
    lines.push(
      `| ${r.id} | ${cell(r.scenario)} | ${cell(r.expected)} | ${cell(r.actual)} | **${r.status}** | ${cell(r.screenshot || '-') } | ${cell(r.error || '')} |`
    );
  }
  const passed = results.filter((r) => r.status === 'Pass').length;
  lines.push('', `Summary: ${passed}/${results.length} passed.`);
  return lines.join('\n') + '\n';
}

test.describe('QE Multiship Settings navigation', () => {
  test('QE-SET-001..007 dashboard, settings page and all five tabs', async ({ page }, testInfo) => {
    const results = initialResults();
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    let currentId = 'QE-SET-001';

    // Existing CDP helper: drive the already-authenticated Chrome when
    // reachable (never closed; tab restored below), else the launched
    // browser page from the setup project's saved session.
    const cdp = await getCdpBrowserForAuth();
    const workPage = cdp ? cdp.page : page;
    const startUrl = workPage.url();

    const markPass = (id, actual, screenshot = null) => {
      byId[id].status = 'Pass';
      byId[id].actual = sanitize(actual);
      byId[id].screenshot = screenshot;
      byId[id].error = null;
    };
    const markFail = (id, error) => {
      byId[id].status = 'Fail';
      if (!byId[id].actual) byId[id].actual = 'Not verified';
      byId[id].error = sanitize(error && error.message ? error.message : error);
    };

    try {
      // Step 1: authenticated qeqastore Admin -> Apps -> QE Multiship.
      await loginToShopifyAdmin(workPage);
      const dashboard = await openQeMultiship(workPage);

      // Step 1.5/6: Update gate (click only if present), then dashboard.
      const gate = await handleAppUpdateGate(workPage);
      const gateNote = gate.updateClicked
        ? 'Update button was present, clicked, and the app finished updating'
        : 'No Update button present; continued without clicking anything';
      markPass(
        'QE-SET-001',
        `${gateNote}. Dashboard verified at ${urlWithoutQuery(gate.dashboard.url)} ` +
          `(heading: "${dashboard.heading}").`
      );

      // Step 2: Settings page.
      currentId = 'QE-SET-002';
      const settings = await openQeSettings(workPage);
      markPass(
        'QE-SET-002',
        `Settings page displayed (heading: "${settings.heading || 'Settings'}", ` +
          `frame: ${urlWithoutQuery(settings.frameUrl)}).`
      );

      // Step 3: each tab - verify, click, verify content, screenshot.
      for (let i = 0; i < SETTINGS_TABS.length; i += 1) {
        const tabName = SETTINGS_TABS[i];
        const id = `QE-SET-00${i + 3}`;
        currentId = id;
        try {
          const tabResult = await verifySettingsTab(workPage, tabName);
          const screenshotPath = path.join(OUT_DIR, `${id.toLowerCase()}-${slug(tabName)}.png`);
          await captureObscuredScreenshot(workPage, screenshotPath);
          const rel = path.relative(path.resolve(__dirname, '..'), screenshotPath);
          await testInfo.attach(`${id} ${tabName}`, {
            path: screenshotPath,
            contentType: 'image/png',
          });
          const markers = [
            tabResult.selected ? 'tab selected' : null,
            tabResult.contentChanged ? 'content changed/loaded' : null,
          ].filter(Boolean).join(', ');
          markPass(
            id,
            `"${tabName}" visible+enabled, clicked; ${markers}; heading: "${tabResult.heading || tabName}".`,
            rel
          );
        } catch (error) {
          markFail(id, error);
        }
      }
    } catch (error) {
      // Fatal phase failure: mark only the phase in progress as Fail;
      // scenarios never reached remain "Not executed" (never Pass).
      if (byId[currentId] && byId[currentId].status === 'Not executed') {
        markFail(currentId, error);
      }
    } finally {
      // Step 4: structured report (JSON + Markdown) + HTML attachments.
      const generatedAt = new Date().toISOString();
      const report = { generatedAt, store: 'qeqastore', results };
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const jsonPath = path.join(OUT_DIR, 'settings-navigation-report.json');
      const mdPath = path.join(OUT_DIR, 'settings-navigation-report.md');
      fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
      fs.writeFileSync(mdPath, renderMarkdownReport(results, generatedAt));
      await testInfo
        .attach('QE settings navigation report (Markdown)', { path: mdPath, contentType: 'text/markdown' })
        .catch(() => {});
      await testInfo
        .attach('QE settings navigation report (JSON)', { path: jsonPath, contentType: 'application/json' })
        .catch(() => {});

      // Restore the user's Chrome tab exactly as found; never close it.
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
      `QE settings navigation incomplete: ${failed.map((r) => `${r.id} [${r.status}] ${r.error || ''}`).join('; ')}`
    ).toBe(0);
  });
});
