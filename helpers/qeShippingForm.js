'use strict';

/**
 * QE Multiship storefront Shipping Form interactions (modal in cart).
 * Verified live DOM (Dec 2026):
 *  - Cart must contain items; multiship toggle (.qe-ms-cf-toggle)
 *    switches to "Add Recipient Details" mode.
 *  - Each product row has a FULL ADDRESS textarea
 *    (placeholder "Click here to add an address"); clicking it opens
 *    the Shipping Form modal (#modal-first-name etc.).
 *  - Country (#aqe_ms_country) and State (#aqe_ms_state) are NATIVE
 *    <select>s; State options refresh after Country selection.
 *  - PIN is #aqe_ms_zippostalcode; phone is #modal-phone (tel).
 *  - Modal buttons: X, TestCancel1, Submit1 (type=button, outside the
 *    <form>); Submit1's real-mouse click point is intercepted by the
 *    map canvas, so submission uses a DOM click (proven live).
 *  - Successful submit associates the composed address into that
 *    product's FULL ADDRESS textarea value (modal may stay open).
 *  - Map: MapLibre canvas + marker + PIN popup in the modal.
 *
 * No checkout/order/payment is ever performed by this helper.
 */

const {
  clearCart,
  collectListings,
  shuffled,
  verifyDetailAvailability,
  addCurrentProductToCart,
  getCartItems,
  closeProductCatalogIfOpen,
  multishipRows,
} = require('./storefrontProducts');
const fs = require('node:fs');
const path = require('node:path');
const { sleep } = require('./locators');

const log = (message) => console.log(`[QEShippingForm] ${message}`);

async function pollUntil(find, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await find();
    if (last) return last;
    await sleep(intervalMs);
  }
  return last;
}

const CART_URL = 'https://qeqastore.myshopify.com/cart';
const MAX_DETAIL_ATTEMPTS = 8;

async function screenshotRows(page, label) {
  try {
    const dir = path.resolve(__dirname, '..', 'test-results', 'qe-multiship-random-products');
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, `multiship-rows-${label}.png`), timeout: 60_000 });
  } catch {
    // Screenshot is evidence only; never fail selection because of it.
  }
}

/**
 * Ensures the cart holds exactly two distinct products (qty 1 each).
 * - If exactly two distinct products are already in the cart, they are
 *   reused as-is (no clear, no re-adding, no repeated clicks).
 * - Otherwise the cart is cleared and exactly two distinct,
 *   detail-verified available products are added (one Add click each,
 *   random order), verifying the multiship row after each add.
 * - Retry limit: at most MAX_DETAIL_ATTEMPTS detail checks; on failure
 *   it stops and reports instead of clicking indefinitely.
 * Never adds sold-out products.
 */
async function setupTwoProductCart(page) {
  const existing = await getCartItems(page);
  const distinctTitles = new Set(existing.items.map((i) => i.title));
  if (
    existing.count === 2 &&
    existing.items.length === 2 &&
    distinctTitles.size === 2 &&
    existing.items.every((i) => i.quantity === 1)
  ) {
    await page.goto(CART_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(2_000);
    await ensureFormMode(page);
    await closeProductCatalogIfOpen(page);
    const rows = await pollUntil(async () => {
      const r = await multishipRows(page);
      return r.length === 2 ? r : null;
    }, 30_000);
    if (rows) {
      const added = existing.items.map((i) => ({ name: i.title, handle: i.handle || '', cartItem: i }));
      log(`Reusing existing exactly-two cart [${added.map((a) => a.name).join(' | ')}] - no products re-added (rows=${rows.length}).`);
      await screenshotRows(page, 'reused-existing');
      return { listings: [], added, cart: existing, reused: true };
    }
    log('Existing two-item cart found but multiship rows did not verify; falling through to fresh selection.');
  }

  await clearCart(page);
  const listings = await collectListings(page);
  const available = listings.filter((p) => !p.soldOutListing);
  if (available.length < 2) {
    throw new Error(`Only ${available.length} available product(s) on listings; cannot select two.`);
  }
  const added = [];
  const skipped = [];
  let detailAttempts = 0;
  for (const candidate of shuffled(available)) {
    if (added.length >= 2) break;
    if (detailAttempts >= MAX_DETAIL_ATTEMPTS) break;
    detailAttempts += 1;
    const detail = await verifyDetailAvailability(page, candidate);
    if (!detail.available) {
      skipped.push(`${detail.handle} (${detail.reason})`);
      continue;
    }
    // Detail-page evidence screenshot (before the single Add click).
    let screenshotDetail = null;
    try {
      const dir = path.resolve(__dirname, '..', 'test-results', 'qe-multiship-random-products');
      fs.mkdirSync(dir, { recursive: true });
      screenshotDetail = path.join(dir, `product-${detail.handle}.png`);
      await page.screenshot({ path: screenshotDetail, timeout: 60_000 });
    } catch {
      screenshotDetail = null;
    }
    const cartItem = await addCurrentProductToCart(page, detail.name);
    added.push({ ...detail, cartItem, screenshotDetail });

    // Verify the multiship row for this product before any further action.
    await page.goto(CART_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(2_000);
    await ensureFormMode(page);
    await closeProductCatalogIfOpen(page);
    const rowOk = await pollUntil(async () => {
      const rows = await multishipRows(page);
      const hit = rows.some(
        (r) => r.rowText.toLowerCase().includes(detail.name.toLowerCase()) && r.quantity === '1'
      );
      return hit ? rows : null;
    }, 30_000);
    if (!rowOk) {
      throw new Error(
        `Product "${detail.name}" was added but its multiship row (qty 1) did not appear. ` +
          `Stopping without further clicks. Attempts=${detailAttempts}, added=[${added.map((a) => a.name).join(' | ')}].`
      );
    }
    log(
      `After add: selected=[${added.map((a) => a.name).join(' | ')}], ` +
        `multiship rows=${rowOk.length} (product "${detail.name}" row qty=1 verified).`
    );
    await screenshotRows(page, `after-add-${added.length}`);
  }
  if (added.length !== 2) {
    throw new Error(
      `STOP after ${detailAttempts} detail attempt(s) (limit ${MAX_DETAIL_ATTEMPTS}): ` +
        `added ${added.length} product(s) [${added.map((a) => a.name).join(' | ')}], skipped=[${skipped.join(', ')}].`
    );
  }
  const cart = await getCartItems(page);
  if (cart.items.length !== 2 || cart.count !== 2) {
    throw new Error(`Cart is not exactly two line items after setup: ${JSON.stringify(cart)}`);
  }
  return { listings, added, cart, reused: false, skippedDetail: skipped, attempts: detailAttempts };
}

async function inFormMode(page) {
  return page
    .evaluate(() => /Add Recipient Details/.test(document.body.innerText || ''))
    .catch(() => false);
}

/** Enables the multiship toggle if not already in form mode. */
async function ensureFormMode(page) {
  await closeProductCatalogIfOpen(page);
  if (await inFormMode(page)) return;
  await page.locator('.qe-ms-cf-toggle:visible').first().click();
  await pollUntil(() => inFormMode(page), 30_000);
  await closeProductCatalogIfOpen(page);
}

/**
 * Index of the FULL ADDRESS textarea belonging to a product row.
 * Row scope = ancestors containing exactly ONE such textarea, so a
 * table-level ancestor (which mentions both products) can never match.
 */
async function textareaIndexFor(page, productName) {
  return page
    .evaluate((name) => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const sel = 'textarea[placeholder="Click here to add an address"]';
      const tas = [...document.querySelectorAll(sel)].filter(vis);
      for (let i = 0; i < tas.length; i += 1) {
        let n = tas[i];
        while (n && n.parentElement && n.parentElement.querySelectorAll(sel).length === 1) {
          n = n.parentElement;
          if ((n.innerText || '').includes(name)) return i;
        }
      }
      return -1;
    }, productName)
    .catch(() => -1);
}

async function readTextareaFor(page, productName) {
  const idx = await textareaIndexFor(page, productName);
  return page
    .locator('textarea[placeholder="Click here to add an address"]')
    .nth(idx < 0 ? 0 : idx)
    .inputValue()
    .catch(() => '');
}

/**
 * Marks the exact recipient checkbox of a product row with a data
 * attribute and clicks THAT element (never an index into a differently
 * filtered locator list, and never force-clicked while the Product
 * Catalog popup is open - that was the repeated-selection bug).
 */
async function checkRowFor(page, productName) {
  await closeProductCatalogIfOpen(page);
  // DOM-click the exact row checkbox (row-scoped ancestor match only).
  // Coordinate/force clicks are unsafe here: with any overlay open they
  // land on whatever element is on top (e.g. Change Item / catalog cards).
  const clicked = await page
    .evaluate((name) => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const taSel = 'textarea[placeholder="Click here to add an address"]';
      const cbs = [...document.querySelectorAll('input[type="checkbox"]')].filter(vis);
      for (const cb of cbs) {
        let n = cb;
        let matched = false;
        while (n && n.parentElement && n.parentElement.querySelectorAll(taSel).length <= 1) {
          n = n.parentElement;
          if ((n.innerText || '').includes(name)) { matched = true; break; }
          if (n.querySelectorAll(taSel).length === 1 && (n.innerText || '').length > 400) break;
        }
        if (matched) {
          if (!cb.checked) cb.click();
          return true;
        }
      }
      return false;
    }, productName)
    .catch(() => false);
  if (clicked) await page.waitForTimeout(800);
}

async function modalVisible(page) {
  return (await page.locator('#modal-first-name:visible').count().catch(() => 0)) > 0;
}

/** Opens the Shipping Form modal for a product (checkbox + textarea). */
async function openModalFor(page, productName) {
  await ensureFormMode(page);
  await closeProductCatalogIfOpen(page);
  // Hard stop: never click anything while the Product Catalog popup is
  // open - coordinate clicks would land on popup cards / Change Item.
  const catalogStillOpen = await page
    .evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      return [...document.querySelectorAll('h1,h2,h3,div,span')].some(
        (el) => vis(el) && el.children.length <= 2 && /product catalog/i.test(el.innerText || '')
      );
    })
    .catch(() => false);
  if (catalogStillOpen) {
    throw new Error(
      `Product Catalog popup is still open before opening the address form for "${productName}". ` +
        'Stopping without clicking (close the popup manually or fix closeProductCatalogIfOpen).'
    );
  }
  await checkRowFor(page, productName);
  // DOM-click the exact row-scoped textarea (no coordinate click, no
  // nth-index mapping): row scope = ancestors containing exactly one
  // address textarea.
  const clicked = await page
    .evaluate((name) => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const sel = 'textarea[placeholder="Click here to add an address"]';
      const tas = [...document.querySelectorAll(sel)].filter(vis);
      for (const ta of tas) {
        let n = ta;
        while (n && n.parentElement && n.parentElement.querySelectorAll(sel).length === 1) {
          n = n.parentElement;
          if ((n.innerText || '').includes(name)) {
            ta.click();
            return true;
          }
        }
      }
      return false;
    }, productName)
    .catch(() => false);
  if (!clicked) throw new Error(`FULL ADDRESS textarea not found/clickable for "${productName}".`);
  const opened = await pollUntil(async () => (await modalVisible(page)) || null, 30_000);
  if (!opened) throw new Error(`Shipping Form modal did not open for "${productName}".`);
}

/** Clears every modal field (used between scenarios; nothing submitted). */
async function clearModal(page) {
  await page.evaluate(() => {
    const modal = document.querySelector('.qe-modal-container');
    if (!modal) return;
    modal.querySelectorAll('input,textarea').forEach((el) => {
      if (el.type === 'hidden' || el.id === 'modal-row-id') return;
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = false;
      else el.value = '';
    });
    modal.querySelectorAll('select').forEach((s) => { s.selectedIndex = 0; });
  });
  await page.waitForTimeout(500);
}

const countrySel = (page) => page.locator('#aqe_ms_country');
const stateSel = (page) => page.locator('#aqe_ms_state');
const pinInput = (page) => page.locator('#aqe_ms_zippostalcode');

async function stateOptions(page) {
  return stateSel(page)
    .evaluate((s) => [...s.options].map((o) => o.textContent.trim()))
    .catch(() => []);
}

/** Country first, then State (poll for refresh), never the reverse. */
async function selectCountryAndState(page, country, state) {
  await countrySel(page).selectOption({ label: country });
  await pollUntil(async () => countrySel(page).inputValue().then((v) => v === country).catch(() => false), 10_000);
  const refreshed = await pollUntil(
    async () => {
      const opts = await stateOptions(page);
      return opts.some((o) => o.toLowerCase() === String(state).toLowerCase()) ? opts : null;
    },
    20_000
  );
  if (!refreshed) throw new Error(`State "${state}" not available after selecting ${country}.`);
  await stateSel(page).selectOption({ label: state });
  await pollUntil(async () => stateSel(page).inputValue().then((v) => v === state).catch(() => false), 10_000);
  return refreshed;
}

/**
 * Fills the whole modal from dummy data in dependency order
 * (Country -> State -> PIN -> core -> additional) and verifies the
 * key read-backs. Caller ensures the modal is open.
 */
async function fillAddress(page, data) {
  await selectCountryAndState(page, data.country, data.state);
  await pinInput(page).click();
  await pinInput(page).fill(data.pin);
  await page.locator('#modal-first-name').fill(data.firstName);
  await page.locator('#modal-last-name').fill(data.lastName);
  await page.locator('#modal-company').fill(data.company);
  await page.locator('#modal-street').fill(data.street);
  await page.locator('#modal-apartment').fill(data.apartment);
  await page.locator('#modal-suburb').fill(data.city);
  await page.locator('#modal-phone').fill(data.phone);

  const fillIf = async (selector, action) => {
    const loc = page.locator(selector).first();
    if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) await action(loc).catch(() => {});
  };
  if (data.additional) {
    await fillIf('#modal-additional-0', (l) => l.fill(data.additional.text));
    await fillIf('#modal-additional-1', (l) => l.fill(data.additional.number));
    await fillIf('#modal-additional-2', (l) => l.fill(data.additional.email));
    await fillIf('#modal-additional-3', (l) => l.fill(data.additional.textarea));
    await fillIf('#modal-additional-4', (l) => l.check({ force: true }));
    await fillIf('#modal-additional-5', (l) => l.fill(data.additional.date));
    await fillIf('#modal-additional-6-0', (l) => l.check({ force: true }));
    await fillIf('#modal-additional-7', async (l) => {
      const firstReal = await l.evaluate((s) => [...s.options].find((o) => o.value)?.value).catch(() => null);
      if (firstReal) await l.selectOption(firstReal);
    });
  }

  const verify = {
    country: await countrySel(page).inputValue(),
    state: await stateSel(page).inputValue(),
    pin: await pinInput(page).inputValue(),
    firstName: await page.locator('#modal-first-name').inputValue(),
    lastName: await page.locator('#modal-last-name').inputValue(),
    phone: await page.locator('#modal-phone').inputValue(),
  };
  const ok =
    verify.country === data.country &&
    verify.state === data.state &&
    verify.pin === data.pin &&
    verify.firstName === data.firstName &&
    verify.lastName === data.lastName &&
    verify.phone === data.phone;
  if (!ok) throw new Error(`Filled-form verification mismatch: ${JSON.stringify(verify)}`);
  return verify;
}

/** Native validity + nearby app validation text for one modal field. */
async function fieldObservation(page, selector) {
  const loc = page.locator(selector).first();
  const obs = await loc
    .evaluate((el) => {
      let container = el.closest('div');
      let text = '';
      for (let i = 0; i < 3 && container; i += 1) {
        text = (container.innerText || '').replace(/\s+/g, ' ').slice(0, 220);
        container = container.parentElement;
      }
      return {
        value: el.value || '',
        valid: el.checkValidity ? el.checkValidity() : null,
        message: el.validationMessage || '',
        containerText: text,
      };
    })
    .catch(() => null);
  return obs;
}

/** DOM-clicks the modal Submit1; returns true when found/clicked. */
async function clickModalSubmit(page) {
  return page
    .evaluate(() => {
      const b = [...document.querySelectorAll('.qe-modal-btn-primary')].find((x) =>
        /^\s*Submit1\s*$/i.test(x.innerText || '')
      );
      if (!b) return false;
      b.click();
      return true;
    })
    .catch(() => false);
}

/** Closes the modal without submitting: X button first, then TestCancel1. */
async function closeModal(page) {
  const before = await modalVisible(page);
  if (!before) return { closed: true, method: 'already-closed' };
  const xBtn = page.locator('.qe-modal-container button:visible').filter({ hasText: /^\s*×\s*$/ }).first();
  if ((await xBtn.count()) > 0) {
    await xBtn.click({ force: true }).catch(() => {});
    await page.waitForTimeout(1_500);
    if (!(await modalVisible(page))) return { closed: true, method: 'x-button' };
  }
  await page
    .evaluate(() => {
      const b = [...document.querySelectorAll('.qe-modal-btn-secondary')].find((x) => /testcancel/i.test(x.innerText || ''));
      if (b) b.click();
    })
    .catch(() => {});
  await page.waitForTimeout(1_500);
  return { closed: !(await modalVisible(page)), method: 'testcancel1-dom-click' };
}

/**
 * Submits the modal for a product and verifies the association lands
 * in that product's FULL ADDRESS textarea (street+city+PIN), retained
 * after closing the modal. Returns the textarea values.
 */
async function submitAndVerifyAssociation(page, productName, data) {
  if (!(await clickModalSubmit(page))) {
    throw new Error('Modal Submit1 button (.qe-modal-btn-primary) not found/clickable.');
  }
  const read = () => readTextareaFor(page, productName);
  const associated = await pollUntil(async () => {
    const v = await read();
    return v.includes(data.street) && v.includes(data.city) && v.includes(data.pin) ? v : null;
  }, 30_000);
  if (!associated) throw new Error(`Address not associated for "${productName}" after submit.`);
  await closeModal(page);
  const persisted = await read();
  if (!persisted.includes(data.street)) {
    throw new Error(`Address association lost after closing modal for "${productName}": "${persisted.slice(0, 120)}"`);
  }
  return { associated, persisted };
}

/** Map presence + PIN popup text (if shown). */
async function mapState(page) {
  return page
    .evaluate(() => {
      const mapEl = document.querySelector('.qe-address-map-layout');
      const vis = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const popup = document.querySelector('.maplibregl-popup-content');
      return {
        present: vis(mapEl),
        marker: !!document.querySelector('.maplibregl-marker'),
        popupText: popup ? (popup.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '',
      };
    })
    .catch(() => ({ present: false, marker: false, popupText: '' }));
}

module.exports = {
  pollUntil,
  setupTwoProductCart,
  ensureFormMode,
  textareaIndexFor,
  readTextareaFor,
  checkRowFor,
  modalVisible,
  openModalFor,
  clearModal,
  countrySel,
  stateSel,
  pinInput,
  stateOptions,
  selectCountryAndState,
  fillAddress,
  fieldObservation,
  clickModalSubmit,
  closeModal,
  submitAndVerifyAssociation,
  mapState,
};
