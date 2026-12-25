'use strict';

/** Small shared locator/wait utilities for the Shopify helpers. */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** First visible element across all candidates, waiting up to timeoutMs. */
async function firstVisibleLocator(candidates, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const locator of candidates) {
      try {
        const count = await locator.count();
        for (let i = 0; i < count; i += 1) {
          const item = locator.nth(i);
          if (await item.isVisible()) return item;
        }
      } catch {
        // Element detached mid-poll (page transition) - keep polling.
      }
    }
    await sleep(250);
  }
  return null;
}

module.exports = { sleep, firstVisibleLocator };
