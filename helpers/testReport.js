'use strict';

/**
 * Shared structured test reporting for the newer specs:
 * writes Markdown + JSON reports and attaches both to the
 * Playwright HTML report. Result entries are expected to carry:
 * id, module, scenario, preconditions, testData, expected, actual,
 * status (Passed/Failed/Skipped/Blocked/Not Executed), screenshot,
 * error, defect (optional; auto-classification may be set by caller).
 * Status is normalised to the capitalised forms above.
 */

const fs = require('node:fs');
const path = require('node:path');

function normalizeStatus(status) {
  const s = String(status || 'Not Executed');
  const map = {
    pass: 'Passed', passed: 'Passed',
    fail: 'Failed', failed: 'Failed',
    skipped: 'Skipped', skip: 'Skipped',
    blocked: 'Blocked',
    'not executed': 'Not Executed', notexecuted: 'Not Executed', pending: 'Not Executed',
  };
  return map[s.toLowerCase()] || s;
}

function renderMarkdown({ title, generatedAt, meta, results }) {
  const lines = [
    `# ${title}`,
    '',
    `Generated: ${generatedAt}`,
    '',
  ];
  if (meta && Object.keys(meta).length) {
    lines.push('## Summary data', '', '```json', JSON.stringify(meta, null, 2), '```', '');
  }
  lines.push(
    '| Test Case ID | Module | Scenario | Preconditions | Test data | Expected | Actual | Status | Screenshot | Error | Defect |',
    '|---|---|---|---|---|---|---|---|---|---|---|'
  );
  for (const r of results) {
    const c = (v) => String(v ?? '').replace(/\|/g, '\\|');
    lines.push(
      `| ${r.id} | ${c(r.module)} | ${c(r.scenario)} | ${c(r.preconditions)} | ${c(r.testData)} | ${c(r.expected)} | ${c(r.actual)} | **${normalizeStatus(r.status)}** | ${c(r.screenshot || '-')} | ${c(r.error || '')} | ${c(r.defect || '')} |`
    );
  }
  const counts = {};
  for (const r of results) {
    const s = normalizeStatus(r.status);
    counts[s] = (counts[s] || 0) + 1;
  }
  lines.push(
    '',
    `Summary: ${results.length} total | Passed: ${counts.Passed || 0} | Failed: ${counts.Failed || 0} | Skipped: ${counts.Skipped || 0} | Blocked: ${counts.Blocked || 0} | Not Executed: ${counts['Not Executed'] || 0}`
  );
  return lines.join('\n') + '\n';
}

/**
 * Writes <baseName>.md/.json into outDir and attaches both to testInfo.
 * Returns { jsonPath, mdPath }.
 */
async function writeReports({ outDir, baseName, title, meta, results, testInfo }) {
  const generatedAt = new Date().toISOString();
  for (const r of results) r.status = normalizeStatus(r.status);
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, `${baseName}.json`);
  const mdPath = path.join(outDir, `${baseName}.md`);
  const counts = {};
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  fs.writeFileSync(jsonPath, JSON.stringify({ title, generatedAt, meta, counts, results }, null, 2));
  fs.writeFileSync(mdPath, renderMarkdown({ title, generatedAt, meta, results }));
  if (testInfo) {
    await testInfo.attach(`${baseName} (Markdown)`, { path: mdPath, contentType: 'text/markdown' }).catch(() => {});
    await testInfo.attach(`${baseName} (JSON)`, { path: jsonPath, contentType: 'application/json' }).catch(() => {});
  }
  return { jsonPath, mdPath, counts };
}

module.exports = { writeReports, renderMarkdown, normalizeStatus };
