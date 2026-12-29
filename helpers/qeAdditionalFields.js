'use strict';

/**
 * QE Multiship Settings -> Form -> Additional Other Fields.
 * Live DOM facts (verified Dec 2026):
 *  - Section sits under the "Additional Settings" accordion; expanding
 *    it via a DOM click on its .form-accordion-header works (title-text
 *    Playwright clicks can navigate the iframe away - avoided).
 *  - Each field group: input[name="additional_field_name[]"],
 *    select[name="additional_field_validation[]"] (yes/no),
 *    select[name="additional_field_type[]"]
 *    (text/number/email/textarea/checkbox/date/radio/dropdown),
 *    select[name="additional_field_placement[]"]
 *    (properties = Line Item Properties / note_attributes).
 *  - Radio/Dropdown groups add .radio-option-input option fields.
 *  - "Add Other Field" appends a blank group at the end.
 *  - Save uses the proven flow: Submit1 + Unsaved-changes Save bar
 *    (helpers/qePersonalInformation#submitFormSettings).
 * Existing fields are only READ here - never modified or removed.
 */

const { findSettingsFrame, captureObscuredScreenshot } = require('./qeSettings');
const {
  openSettingsFrame,
  submitFormSettings,
} = require('./qePersonalInformation');
const { sleep } = require('./locators');

const log = (message) => console.log(`[QEAdditionalFields] ${message}`);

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

const NAME_SEL = 'input[name="additional_field_name[]"]';

/** Reads every additional-field group in DOM order. */
async function readAdditionalFields(page) {
  const frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
  if (!frame) throw new Error('Settings frame not found while reading Additional Other Fields.');
  return frame.evaluate(() => {
    const nameSel = 'input[name="additional_field_name[]"]';
    const scopeOf = (nameInput) => {
      let n = nameInput;
      while (n && n.parentElement && n.parentElement.querySelectorAll(nameSel).length === 1) {
        n = n.parentElement;
      }
      return n;
    };
    return [...document.querySelectorAll(nameSel)].map((nameInput) => {
      const scope = scopeOf(nameInput);
      const sel = (name) => scope.querySelector(`select[name="${name}"]`)?.value ?? null;
      return {
        name: nameInput.value || '',
        validation: sel('additional_field_validation[]'),
        type: sel('additional_field_type[]'),
        placement: sel('additional_field_placement[]'),
        options: [...scope.querySelectorAll('.radio-option-input')].map((o) => o.value || ''),
      };
    });
  });
}

/**
 * Expands Additional Settings (DOM header click, reopening Settings
 * between attempts) until the "Add Other Field" button is visible.
 */
async function expandAdditionalSettings(page) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const frame = await findSettingsFrame(page, { timeoutMs: 15_000 }).catch(() => null);
    if (frame) {
      const clicked = await frame
        .evaluate(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const h = [...document.querySelectorAll('h3')].find(
            (el) => vis(el) && (el.innerText || '').trim() === 'Additional Settings'
          );
          const header = h ? h.closest('.form-accordion-header') || h.parentElement : null;
          if (!header) return false;
          header.click();
          return true;
        })
        .catch(() => false);
      void clicked;
      await sleep(2_000);
      const fresh = await findSettingsFrame(page, { timeoutMs: 15_000 }).catch(() => null);
      if (fresh) {
        const hasAdd = await fresh
          .evaluate(() => [...document.querySelectorAll('button')].some((b) => /add other field/i.test(b.innerText || '')))
          .catch(() => false);
        if (hasAdd) {
          log('Additional Settings expanded (Add Other Field visible).');
          return fresh;
        }
      }
    }
    await openSettingsFrame(page).catch(() => {});
  }
  throw new Error('Additional Settings section did not expand (Add Other Field button not visible).');
}

/** Marks the last (newest) field group with a data attribute for scoped locators. */
async function markLastGroup(page) {
  const frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
  const marked = await frame.evaluate(() => {
    const nameSel = 'input[name="additional_field_name[]"]';
    const inputs = [...document.querySelectorAll(nameSel)];
    if (!inputs.length) return false;
    let n = inputs[inputs.length - 1];
    while (n.parentElement && n.parentElement.querySelectorAll(nameSel).length === 1) {
      n = n.parentElement;
    }
    n.setAttribute('data-qe-aof-group', '1');
    return true;
  });
  if (!marked) throw new Error('Could not mark the new field group.');
  return frame.locator('[data-qe-aof-group="1"]');
}

async function unmarkGroup(page) {
  const frame = await findSettingsFrame(page, { timeoutMs: 10_000 }).catch(() => null);
  if (frame) {
    await frame.evaluate(() => document.querySelector('[data-qe-aof-group="1"]')?.removeAttribute('data-qe-aof-group')).catch(() => {});
  }
}

/**
 * Adds one new field via "Add Other Field" and fills its config.
 * Assumes the section is expanded. Returns the read-back group.
 */
async function addField(page, config) {
  let frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
  const before = (await readAdditionalFields(page)).length;
  const addBtn = frame.getByRole('button', { name: /add other field/i }).first();
  await addBtn.scrollIntoViewIfNeeded().catch(() => {});
  await addBtn.click();
  await pollUntil(async () => {
    const groups = await readAdditionalFields(page).catch(() => []);
    return groups.length === before + 1 ? groups : null;
  }, 15_000);

  frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
  const group = await markLastGroup(page);
  try {
    await group.locator('input[name="additional_field_name[]"]').fill(config.name);
    await group.locator('select[name="additional_field_validation[]"]').selectOption(config.validation);
    // Fail fast (no 15s timeout) when the type option is disabled
    // (verified live: "Email (Already added)" option is disabled).
    const typeDisabled = await group
      .locator('select[name="additional_field_type[]"]')
      .evaluate((s, type) => [...s.options].find((o) => o.value === type)?.disabled === true, config.type)
      .catch(() => false);
    if (typeDisabled) {
      throw new Error(`Field type "${config.type}" option is disabled (already added) - cannot select it.`);
    }
    await group.locator('select[name="additional_field_type[]"]').selectOption(config.type);
    await group.locator('select[name="additional_field_placement[]"]').selectOption(config.placement);
    if (config.options) {
      const optionInputs = group.locator('.radio-option-input');
      // New radio/dropdown groups start with 2 option inputs; "+ Add Option"
      // appends more (verified live).
      for (let clicks = 0; clicks < 3; clicks += 1) {
        const count = await optionInputs.count().catch(() => 0);
        if (count >= config.options.length) break;
        await group.locator('button.add-radio-option-btn').first().click({ timeout: 5_000 }).catch(() => {});
        await sleep(800);
      }
      await pollUntil(async () => ((await optionInputs.count()) >= config.options.length ? true : null), 15_000);
      for (let i = 0; i < config.options.length; i += 1) {
        await optionInputs.nth(i).fill(config.options[i]);
      }
    }
  } finally {
    await unmarkGroup(page);
  }
  const groups = await readAdditionalFields(page);
  return groups[groups.length - 1];
}

/** Finds a field by name in the current list (exact match). */
function findField(groups, name) {
  return groups.find((g) => g.name === name) || null;
}

/** Verifies a configured group matches the expected config exactly. */
function matchesConfig(group, config) {
  if (!group) return false;
  if (group.validation !== config.validation) return false;
  if (group.type !== config.type) return false;
  if (group.placement !== config.placement) return false;
  if (config.options) {
    return config.options.every((o, i) => group.options[i] === o);
  }
  return true;
}

/** Polls the Admin Preview pane for the new field's label. */
async function verifyPreviewShowsField(page, config) {
  const frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
  const found = await pollUntil(
    async () =>
      frame
        .evaluate((name) => {
          // Preview pane (.form_stng_right_preview_bg) renders additional
          // fields with plain <label> elements (verified live).
          const pane = document.querySelector('.form_stng_right_preview_bg');
          if (!pane) return false;
          return [...pane.querySelectorAll('label,div,span')].some((l) =>
            (l.innerText || '').trim().toLowerCase().includes(name.toLowerCase())
          );
        }, config.name)
        .catch(() => false) || null,
    15_000
  );
  if (!found) throw new Error(`Preview does not show new field "${config.name}".`);
  return `Preview shows "${config.name}"`;
}

/** Removes the last (draft) field group via its remove button. */
async function removeLastGroup(page) {
  const group = await markLastGroup(page);
  await group.locator('button.remove-input-group').first().click({ timeout: 10_000 }).catch(() => {});
  await unmarkGroup(page);
}

module.exports = {
  expandAdditionalSettings,
  readAdditionalFields,
  addField,
  findField,
  matchesConfig,
  verifyPreviewShowsField,
  removeLastGroup,
  submitFormSettings,
  captureObscuredScreenshot,
  openSettingsFrame,
};
