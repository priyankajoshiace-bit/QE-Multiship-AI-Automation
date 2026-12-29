'use strict';

/**
 * Dynamic storefront product selection (no hardcoded product names):
 *  - Collect distinct products from the homepage + /collections/all.
 *  - Listing availability signal: "Sold out" badge text on the card.
 *  - Shuffle the listing-available products (Math.random; the selected
 *    product names are recorded in the report - no seed is recorded).
 *  - Re-verify availability on each detail page (Sold Out text and/or
 *    a missing/disabled Add to cart button means unavailable - skip).
 *  - Select an available variant when variant controls are present.
 *  - Add to cart and verify via /cart.js. Sold-out products are never
 *    attempted.
 *
 * All operations run in the dedicated Storefront tab (see
 * helpers/cdpBrowser.js#getOrCreateStorefrontPage); the Admin tab is
 * never touched. No checkout/order/payment is performed.
 */

const { sleep } = require('./locators');

const log = (message) => console.log(`[SFProducts] ${message}`);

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

/** Current cart contents via Shopify's /cart.js (same-tab fetch). */
async function getCartItems(page) {
  return page
    .evaluate(async () => {
      const r = await fetch('/cart.js');
      const j = await r.json();
      return {
        count: j.item_count || 0,
        items: (j.items || []).map((i) => ({
          title: i.title,
          variant: i.variant_title || '',
          quantity: i.quantity,
          handle: i.handle || '',
        })),
      };
    })
    .catch(() => ({ count: 0, items: [] }));
}

/** Empties the cart (dummy test cart in the storefront profile). */
async function clearCart(page) {
  const before = await getCartItems(page);
  if (before.count > 0) {
    await page.evaluate(async () => {
      await fetch('/cart/clear.js', { method: 'POST' });
    });
    await pollUntil(async () => ((await getCartItems(page)).count === 0 ? true : null), 15_000);
  }
  const after = await getCartItems(page);
  log(`Cart cleared (was ${before.count} item(s), now ${after.count}).`);
  return after;
}

/**
 * Collects distinct products from the homepage and /collections/all.
 * Returns [{ handle, url, cardText, soldOutListing, name }].
 */
async function collectListings(page) {
  const collectFrom = async (url) => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(3_000);
    return page
      .evaluate(() => {
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const byHandle = new Map();
        for (const a of document.querySelectorAll('a[href*="/products/"]')) {
          if (!visible(a)) continue;
          const href = a.getAttribute('href');
          const handle = href.split('/products/')[1].split('/')[0].split('?')[0];
          let card = a;
          for (let i = 0; i < 5 && card; i += 1) {
            card = card.parentElement;
            if (card && /sold out/i.test(card.innerText || '') && (card.innerText || '').length < 300) break;
          }
          const cardText = card ? (card.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
          const prev = byHandle.get(handle);
          if (!prev || cardText.length > prev.cardText.length) {
            byHandle.set(handle, {
              handle,
              url: new URL(href, location.origin).href,
              cardText,
              soldOutListing: /sold out/i.test(cardText),
            });
          }
        }
        return [...byHandle.values()];
      })
      .catch(() => []);
  };

  const fromHome = await collectFrom('https://qeqastore.myshopify.com/');
  const fromAll = await collectFrom('https://qeqastore.myshopify.com/collections/all');
  const merged = new Map();
  for (const p of [...fromHome, ...fromAll]) {
    const prev = merged.get(p.handle);
    // Sold-out evidence from either listing wins: never trust one listing alone.
    merged.set(p.handle, {
      ...p,
      soldOutListing: (prev ? prev.soldOutListing : false) || p.soldOutListing,
      cardText: p.cardText && p.cardText.length >= (prev?.cardText.length || 0) ? p.cardText : prev?.cardText || p.cardText,
    });
  }
  const all = [...merged.values()];
  log(
    `Inspected ${all.length} distinct products: ` +
      `${all.filter((p) => p.soldOutListing).length} sold out (skipped), ` +
      `${all.filter((p) => !p.soldOutListing).length} available on listing.`
  );
  return all;
}

/** Fisher-Yates shuffle of a copy (Math.random; no seed recorded by design). */
function shuffled(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Opens a product detail page and verifies availability there:
 * no "Sold out" text in main content AND an enabled Add to cart button.
 * Selects an available variant first when variant controls exist.
 * Returns { available, name, reason }.
 */
async function verifyDetailAvailability(page, product) {
  await page.goto(product.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(2_500);

  const name = await page
    .locator('h1')
    .first()
    .innerText({ timeout: 5_000 })
    .then((t) => t.trim())
    .catch(() => product.handle);

  // Variant selection (only when controls exist): first enabled option /
  // first radio of each group.
  const variantSelects = page.locator('select:visible');
  const selectCount = await variantSelects.count().catch(() => 0);
  for (let i = 0; i < selectCount; i += 1) {
    const sel = variantSelects.nth(i);
    const opts = await sel
      .evaluate((s) => [...s.options].map((o) => ({ value: o.value, text: o.textContent.trim(), disabled: o.disabled })))
      .catch(() => []);
    const choice = opts.find((o) => o.value && !o.disabled && !/select|choose/i.test(o.text));
    if (choice) await sel.selectOption(choice.value).catch(() => {});
  }
  const radioNames = await page
    .evaluate(() => [...new Set([...document.querySelectorAll('input[type="radio"]:visible')].map((r) => r.getAttribute('name')).filter(Boolean))])
    .catch(() => []);
  for (const group of radioNames) {
    const radios = page.locator(`input[type="radio"][name="${group}"]:visible`);
    const anyChecked = await radios
      .evaluateAll((els) => els.some((el) => el.checked))
      .catch(() => false);
    if (!anyChecked && (await radios.count()) > 0) {
      await radios.first().check({ force: true }).catch(() => {});
    }
  }
  await page.waitForTimeout(800);

  const state = await page
    .evaluate(() => {
      const mainText = (document.querySelector('main') || document.body).innerText || '';
      const btn = [...document.querySelectorAll('button')].find((b) => /add to cart/i.test(b.innerText || ''));
      return {
        soldOutText: /sold out/i.test(mainText),
        addFound: !!btn,
        addDisabled: btn ? btn.disabled === true || btn.getAttribute('aria-disabled') === 'true' : null,
      };
    })
    .catch(() => ({ soldOutText: true, addFound: false, addDisabled: null }));

  const available = !state.soldOutText && state.addFound && state.addDisabled === false;
  const reason = state.soldOutText
    ? 'Sold Out on detail page'
    : !state.addFound
      ? 'No Add to cart button on detail page'
      : state.addDisabled
        ? 'Add to cart button disabled'
        : 'Available (enabled Add to cart, no Sold Out)';
  log(`Detail check "${name}": ${available ? 'AVAILABLE' : 'UNAVAILABLE'} - ${reason}.`);
  return { available, name, reason, handle: product.handle, url: product.url };
}

/**
 * Closes the multiship Product Catalog popup if it is open (it can be
 * opened by a stray click on a row's "Change Item" button and then
 * intercept every subsequent table click). Returns true if it was open.
 */
async function closeProductCatalogIfOpen(page) {
  const marked = await page
    .evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const heading = [...document.querySelectorAll('h1,h2,h3,div,span')].find(
        (el) => vis(el) && el.children.length <= 2 && /product catalog/i.test(el.innerText || '')
      );
      if (!heading) return false;
      let container = heading;
      for (let d = 0; d < 6 && container; d += 1) {
        const btn = [...container.querySelectorAll('button')].find(
          (b) => vis(b) && (/^\s*×\s*$/.test(b.innerText || '') || /close/i.test(b.getAttribute('aria-label') || ''))
        );
        if (btn) {
          btn.setAttribute('data-qe-catalog-close', '1');
          return true;
        }
        container = container.parentElement;
      }
      return false;
    })
    .catch(() => false);
  if (!marked) {
    // Heading visible but no close button found in its ancestors:
    // try Escape, then report whether the popup is actually gone.
    await page.keyboard.press('Escape').catch(() => {});
    const stillOpen = await page
      .evaluate(() => {
        const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        return [...document.querySelectorAll('h1,h2,h3,div,span')].some(
          (el) => vis(el) && el.children.length <= 2 && /product catalog/i.test(el.innerText || '')
        );
      })
      .catch(() => false);
    return !stillOpen;
  }
  await page.locator('[data-qe-catalog-close="1"]').click({ timeout: 5_000 }).catch(() => {});
  await page.evaluate(() => document.querySelector('[data-qe-catalog-close="1"]')?.removeAttribute('data-qe-catalog-close')).catch(() => {});
  const gone = await pollUntil(
    async () =>
      page
        .evaluate(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          return [...document.querySelectorAll('h1,h2,h3,div,span')].some(
            (el) => vis(el) && el.children.length <= 2 && /product catalog/i.test(el.innerText || '')
          ) ? null : true;
        })
        .catch(() => null),
    10_000
  );
  if (!gone) await page.keyboard.press('Escape').catch(() => {});
  log('Product Catalog popup closed.');
  return true;
}

/** Rows of the multiship table (one per FULL ADDRESS textarea). */
async function multishipRows(page) {
  return page
    .evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const tas = [...document.querySelectorAll('textarea[placeholder="Click here to add an address"]')].filter(vis);
      return tas.map((ta) => {
        // Row scope = highest ancestor containing exactly ONE address
        // textarea (the row), never the whole table.
        let scope = ta;
        for (let d = 0; d < 8 && scope.parentElement; d += 1) {
          const parent = scope.parentElement;
          if (parent.querySelectorAll('textarea[placeholder="Click here to add an address"]').length !== 1) break;
          scope = parent;
        }
        const rowText = scope.innerText || '';
        const qty = scope ? scope.querySelector('input[type="number"]') : null;
        const cb = scope ? scope.querySelector('input[type="checkbox"]') : null;
        return {
          addressValue: ta.value || '',
          quantity: qty ? qty.value : null,
          checked: cb ? cb.checked === true : null,
          rowText: (rowText || '').replace(/\s+/g, ' ').slice(0, 160),
        };
      });
    })
    .catch(() => []);
}

/**
 * Adds the (already open, verified-available) product to cart and
 * verifies via /cart.js that its title is present with quantity >= 1.
 * Guard: if the product is already in the cart, it is NOT clicked again.
 */
async function addCurrentProductToCart(page, expectedName) {
  const before = await getCartItems(page);
  const existing = before.items.find(
    (i) => i.title.toLowerCase().includes(expectedName.toLowerCase()) || expectedName.toLowerCase().includes(i.title.toLowerCase())
  );
  if (existing) {
    log(`"${existing.title}" already in cart (x${existing.quantity}); not clicking Add again.`);
    return existing;
  }
  await page.getByRole('button', { name: /add to cart/i }).first().click();
  const added = await pollUntil(async () => {
    const cart = await getCartItems(page);
    const hit = cart.items.find(
      (i) => i.title.toLowerCase().includes(expectedName.toLowerCase()) || expectedName.toLowerCase().includes(i.title.toLowerCase())
    );
    return hit && cart.count > before.count ? hit : null;
  }, 30_000);
  if (!added) {
    throw new Error(`Add to cart not verified for "${expectedName}" (cart before=${before.count}).`);
  }
  log(`Added "${added.title}" x${added.quantity} (cart count now ${(await getCartItems(page)).count}).`);
  return added;
}

module.exports = {
  getCartItems,
  clearCart,
  collectListings,
  shuffled,
  verifyDetailAvailability,
  addCurrentProductToCart,
  closeProductCatalogIfOpen,
  multishipRows,
};
