'use strict';

const path = require('node:path');
const dotenv = require('dotenv');

// Load the repo-root .env explicitly so the workflow works from any cwd.
// Values are never logged anywhere in this project.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const DEFAULT_ADMIN_URL = 'https://admin.shopify.com/store/qeqastore/';
const DEFAULT_MANUAL_AUTH_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes for manual OTP

function getRequiredEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(
      `${name} is missing or empty. Set it in the local .env file (see .env.example).`
    );
  }
  return value.trim();
}

/**
 * Reads credentials lazily - only call this when a login step actually
 * needs them, so an already-authenticated session never touches them.
 * The returned values must never be logged, screenshotted or persisted.
 */
function getShopifyCredentials() {
  const email = getRequiredEnv('SHOPIFY_ADMIN_EMAIL');
  const password = getRequiredEnv('SHOPIFY_ADMIN_PASSWORD');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('SHOPIFY_ADMIN_EMAIL does not look like an email address.');
  }
  return { email, password };
}

function getAdminUrl() {
  return (process.env.ADMIN_URL || DEFAULT_ADMIN_URL).trim();
}

/** Expected store handle, derived from ADMIN_URL (.../store/<handle>/). */
function getExpectedStoreHandle(adminUrl = getAdminUrl()) {
  const match = new URL(adminUrl).pathname.match(/\/store\/([^/]+)\/?/);
  return match ? match[1] : 'qeqastore';
}

function getManualAuthTimeoutMs() {
  const raw = process.env.SHOPIFY_MANUAL_AUTH_TIMEOUT_MS;
  if (!raw) return DEFAULT_MANUAL_AUTH_TIMEOUT_MS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 60_000 || parsed > 15 * 60_000) {
    throw new Error(
      'SHOPIFY_MANUAL_AUTH_TIMEOUT_MS must be a number between 60000 and 900000 (milliseconds).'
    );
  }
  return parsed;
}

const DEFAULT_CDP_ENDPOINT = 'http://localhost:9222';

/** CDP endpoint of an already-running Chrome (--remote-debugging-port). */
function getCdpEndpoint() {
  return (
    process.env.CDP_ENDPOINT_URL ||
    process.env.PW_CDP_ENDPOINT ||
    DEFAULT_CDP_ENDPOINT
  ).trim();
}

/**
 * CDP mode for the auth setup:
 *  - 'required' : PW_USE_CDP=true, or an endpoint env var is set -> fail
 *                 loudly if Chrome is not reachable on the endpoint.
 *  - 'disabled' : PW_USE_CDP=false, or CI without explicit config.
 *  - 'auto'     : (default) use Chrome on 9222 when it is reachable,
 *                 otherwise fall back to a Playwright-launched browser.
 */
function getCdpMode() {
  if (process.env.PW_USE_CDP === 'false') return 'disabled';
  if (
    process.env.PW_USE_CDP === 'true' ||
    process.env.CDP_ENDPOINT_URL ||
    process.env.PW_CDP_ENDPOINT
  ) {
    return 'required';
  }
  return process.env.CI ? 'disabled' : 'auto';
}

/** Headed unless PW_HEADLESS=true, or CI without explicit config. */
function shouldRunHeadless() {
  if (process.env.PW_HEADLESS) return process.env.PW_HEADLESS === 'true';
  return !!process.env.CI;
}

module.exports = {
  DEFAULT_ADMIN_URL,
  DEFAULT_MANUAL_AUTH_TIMEOUT_MS,
  DEFAULT_CDP_ENDPOINT,
  getCdpEndpoint,
  getCdpMode,
  shouldRunHeadless,
  getRequiredEnv,
  getShopifyCredentials,
  getAdminUrl,
  getExpectedStoreHandle,
  getManualAuthTimeoutMs,
};
