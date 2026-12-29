'use strict';

/**
 * QE Multiship Settings -> Form -> Company Information.
 * Reuses the proven Personal Information primitives (read/apply/preview/
 * save) from helpers/qePersonalInformation.js - the Company section
 * follows the same control pattern with prefix "company"
 * (#company_label, #company_placeholder, #company_color,
 * #company_font_size, company_is_required, company_is_display).
 *
 * Live-DOM note (Dec 2026): clicking the section title text navigates
 * the app iframe to the Welcome page in this build, so expansion tries
 * (in order) a mouse click on the header chevron, keyboard Enter on the
 * focused header, and a DOM click on the header container - reopening
 * Settings between attempts and stopping as soon as the Company
 * controls are visible.
 */

const { findSettingsFrame, captureObscuredScreenshot } = require('./qeSettings');
const {
  waitForAppFrameReady,
  openSettingsFrame,
  readFieldConfig,
  applyFieldConfig,
  verifyPreview,
  submitFormSettings,
} = require('./qePersonalInformation');
const { sleep } = require('./locators');

const log = (message) => console.log(`[QECompanyInfo] ${message}`);

async function companyControlsVisible(frame) {
  const input = frame.locator('#company_label');
  return (await input.count()) > 0 && (await input.isVisible().catch(() => false));
}

async function expandCompanySection(page) {
  const methods = [
    async (frame) => {
      const pt = await frame
        .evaluate(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const h = [...document.querySelectorAll('h3')].find(
            (el) => vis(el) && (el.innerText || '').trim() === 'Company Information'
          );
          if (!h) return null;
          const header = h.closest('.form-accordion-header') || h.parentElement;
          // Rightmost svg = the chevron (first svg is the left section icon;
          // clicking the title/icon navigates the iframe to Welcome).
          const svgs = [...header.querySelectorAll('svg')];
          const icon =
            svgs.sort((a, b) => b.getBoundingClientRect().x - a.getBoundingClientRect().x)[0] ||
            header.querySelector('button,input,[role="button"]') ||
            header;
          const r = icon.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })
        .catch(() => null);
      if (pt) await page.mouse.click(pt.x, pt.y);
    },
    async (frame) => {
      await frame
        .evaluate(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const h = [...document.querySelectorAll('h3')].find(
            (el) => vis(el) && (el.innerText || '').trim() === 'Company Information'
          );
          const header = h ? h.closest('.form-accordion-header') || h : null;
          if (header) {
            header.setAttribute('tabindex', '0');
            header.focus();
          }
        })
        .catch(() => {});
      await page.keyboard.press('Enter').catch(() => {});
    },
    async (frame) => {
      await frame
        .evaluate(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const h = [...document.querySelectorAll('h3')].find(
            (el) => vis(el) && (el.innerText || '').trim() === 'Company Information'
          );
          const header = h ? h.closest('.form-accordion-header') || h.parentElement : null;
          if (header) header.click();
        })
        .catch(() => {});
    },
  ];

  for (let i = 0; i < methods.length; i += 1) {
    let frame = await findSettingsFrame(page, { timeoutMs: 20_000 }).catch(() => null);
    if (!frame) {
      await openSettingsFrame(page).catch(() => {});
      frame = await findSettingsFrame(page, { timeoutMs: 20_000 }).catch(() => null);
    }
    if (!frame) continue;
    if (await companyControlsVisible(frame)) return frame;
    await methods[i](frame).catch(() => {});
    await sleep(2_000);
    const fresh = await findSettingsFrame(page, { timeoutMs: 15_000 }).catch(() => null);
    if (fresh && (await companyControlsVisible(fresh))) {
      log(`Company Information expanded (method ${i + 1}).`);
      return fresh;
    }
    // Title clicks can navigate the iframe away (observed live) - reopen.
    await openSettingsFrame(page).catch(() => {});
  }
  throw new Error(
    'Company Information section did not expand (#company_label not visible after chevron/keyboard/header attempts).'
  );
}

module.exports = {
  expandCompanySection,
  readFieldConfig,
  applyFieldConfig,
  verifyPreview,
  submitFormSettings,
  openSettingsFrame,
  waitForAppFrameReady,
  captureObscuredScreenshot,
};
