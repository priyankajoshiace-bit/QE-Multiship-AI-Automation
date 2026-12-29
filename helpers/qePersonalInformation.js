'use strict';

/**
 * QE Multiship Settings -> Form -> Personal Information (write-capable,
 * but strictly scoped): only controls whose test-data value is non-null
 * are changed; everything else is read and verified unchanged.
 *
 * Live DOM facts (verified Dec 2026):
 *  - Personal Information is an accordion in the app frame; expanding it
 *    reveals inner sub-tabs div.form-field-tab (First Name / Last Name /
 *    Phone Number, active = .is-active).
 *  - Per-field controls (prefix fname/lname/phone):
 *      #<p>_label (text), #<p>_placeholder (text),
 *      #<p>_color (color), #<p>_font_size (number),
 *      input[name=<p>_is_required][value=1|0],
 *      input[name=<p>_is_display][value=1|0]
 *  - Preview pane (.modern-preview-label + preview inputs) re-renders
 *    live from the form state.
 *  - Save: Shopify "Unsaved changes" bar (Save/Discard) at the top of
 *    the Admin shell - the in-form Submit1 button alone does not persist.
 */

const { openQeSettings, findSettingsFrame, captureObscuredScreenshot } = require('./qeSettings');
const { sleep } = require('./locators');

const log = (message) => console.log(`[QEPersonalInfo] ${message}`);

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

/** Wait for the embedded app frame to finish loading (dashboard or config). */
async function waitForAppFrameReady(page, timeoutMs = 30_000) {
  return pollUntil(async () => {
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      try {
        const ready = await frame.evaluate(
          () => document.readyState === 'complete' && !!document.body && document.body.children.length > 0
        );
        if (ready) return frame;
      } catch {
        // Frame navigating - keep polling.
      }
    }
    return null;
  }, timeoutMs);
}

/**
 * Opens Settings (waiting for the dashboard frame first, then retrying
 * once - clicking Settings during iframe load can strand it) and
 * returns the configuration frame.
 */
async function openSettingsFrame(page) {
  await waitForAppFrameReady(page).catch(() => {});
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await openQeSettings(page, { timeoutMs: 45_000 });
      const frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
      if (frame) return frame;
      throw new Error('Configuration frame not found after opening Settings.');
    } catch (error) {
      lastError = error;
      if (attempt === 3) throw error;
      log(`Settings frame attempt ${attempt} failed (${String(error.message).split('\n')[0]}); retrying...`);
      await waitForAppFrameReady(page).catch(() => {});
      await sleep(2_000);
    }
  }
  throw lastError;
}

/** Expands the Personal Information accordion if collapsed; returns frame. */
async function expandPersonalInformation(page) {
  const fnameVisible = async () => {
    const fresh = await resolveConfigFrame(page).catch(() => null);
    if (!fresh) return null;
    const input = fresh.locator('#fname_label');
    return ((await input.count()) > 0 && (await input.isVisible().catch(() => false))) || null;
  };
  if (await fnameVisible()) return resolveConfigFrame(page);

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const frame = await resolveConfigFrame(page).catch(() => null);
    if (frame) {
      // Primary: Playwright click on the heading text (auto-scrolls).
      const heading = frame.getByText('Personal Information', { exact: true }).first();
      if ((await heading.count()) > 0) {
        await heading.click({ timeout: 5_000 }).catch(() => {});
      }
      if (await fnameVisible()) break;
      // Fallback: DOM click on the heading leaf / clickable ancestor.
      await frame
        .evaluate(() => {
          const visible = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const leaf = [...document.querySelectorAll('*')].find(
            (el) =>
              visible(el) &&
              el.children.length === 0 &&
              (el.innerText || '').trim() === 'Personal Information' &&
              el.getBoundingClientRect().x < innerWidth * 0.55
          );
          if (!leaf) return;
          let node = leaf;
          for (let i = 0; i < 6 && node; i += 1) {
            if (node.tagName === 'BUTTON' || node.getAttribute('role') === 'button') {
              node.click();
              return;
            }
            node = node.parentElement;
          }
          leaf.click();
        })
        .catch(() => {});
    }
    if (await pollUntil(fnameVisible, 15_000)) break;
  }

  if (!(await fnameVisible())) {
    throw new Error('Personal Information section did not expand (#fname_label not visible).');
  }
  log('Personal Information section expanded.');
  return resolveConfigFrame(page);
}

/** Resolves the current configuration frame (frames navigate/reload). */
async function resolveConfigFrame(page) {
  const frame = await findSettingsFrame(page, { timeoutMs: 20_000 });
  if (!frame) throw new Error('Configuration frame not found.');
  return frame;
}

/** Switches the inner field sub-tab (div.form-field-tab) and verifies .is-active. */
async function switchFieldTab(page, tabLabel) {
  const frame = await resolveConfigFrame(page);
  const tab = frame
    .locator('.form-field-tab:visible')
    .filter({ hasText: new RegExp(`^\\s*${tabLabel}\\b`, 'i') })
    .first();
  if ((await tab.count()) === 0) {
    throw new Error(`Personal Information sub-tab "${tabLabel}" (.form-field-tab) not found.`);
  }
  await tab.click();
  const active = await pollUntil(async () => {
    const fresh = await resolveConfigFrame(page).catch(() => null);
    if (!fresh) return null;
    const freshTab = fresh
      .locator('.form-field-tab:visible')
      .filter({ hasText: new RegExp(`^\\s*${tabLabel}\\b`, 'i') })
      .first();
    return (await freshTab.evaluate((el) => el.classList.contains('is-active')).catch(() => false)) || null;
  }, 10_000);
  if (!active) {
    throw new Error(`Personal Information sub-tab "${tabLabel}" did not become active.`);
  }
}

/**
 * Reads one field's current config straight from the DOM by input name
 * prefix (works regardless of which sub-tab panel is visible).
 * Retries across iframe navigations (execution context destroyed).
 */
async function readFieldConfig(page, prefix) {
  const result = await pollUntil(async () => {
    const frame = await resolveConfigFrame(page).catch(() => null);
    if (!frame) return null;
    try {
      return await frame.evaluate((p) => {
    const byName = (name, value) => {
      const sel = value === undefined ? `[name="${name}"]` : `[name="${name}"][value="${value}"]`;
      const el = document.querySelector(sel);
      return el || null;
    };
    const radio = (name) => {
      const yes = byName(name, '1');
      const no = byName(name, '0');
      if (yes && yes.checked) return true;
      if (no && no.checked) return false;
      return null;
    };
    return {
      fieldLabel: byName(`${p}_label`)?.value ?? null,
      placeholderText: byName(`${p}_placeholder`)?.value ?? null,
      labelTextColor: byName(`${p}_color`)?.value ?? null,
      fontSize: byName(`${p}_font_size`)?.value ?? null,
      required: radio(`${p}_is_required`),
      display: radio(`${p}_is_display`),
    };
      }, prefix);
    } catch {
      return null; // context destroyed by navigation - poll again
    }
  }, 20_000);
  if (!result) {
    throw new Error(`Could not read field config for prefix "${prefix}" (frame kept navigating).`);
  }
  return result;
}

/** Applies only the non-null values of one field config entry (retries across frame navigations). */
async function applyFieldConfig(page, field) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const frame = await resolveConfigFrame(page);
      const applied = [];
      if (field.fieldLabel != null) {
        await frame.locator(`#${field.prefix}_label`).fill(field.fieldLabel);
        applied.push(`Field Label=${field.fieldLabel}`);
      }
      if (field.placeholderText != null) {
        await frame.locator(`#${field.prefix}_placeholder`).fill(field.placeholderText);
        applied.push(`Placeholder=${field.placeholderText}`);
      }
      if (field.labelTextColor != null) {
        await frame.locator(`#${field.prefix}_color`).fill(field.labelTextColor);
        applied.push(`Label Text Color=${field.labelTextColor}`);
      }
      if (field.fontSize != null) {
        await frame.locator(`#${field.prefix}_font_size`).fill(String(field.fontSize));
        applied.push(`Font Size=${field.fontSize}`);
      }
      if (field.required != null) {
        await frame
          .locator(`input[name="${field.prefix}_is_required"][value="${field.required ? 1 : 0}"]`)
          .check();
        applied.push(`Required=${field.required ? 'Yes' : 'No'}`);
      }
      if (field.display != null) {
        await frame
          .locator(`input[name="${field.prefix}_is_display"][value="${field.display ? 1 : 0}"]`)
          .check();
        applied.push(`Display=${field.display ? 'Yes' : 'No'}`);
      }
      return applied;
    } catch (error) {
      lastError = error;
      await sleep(1_500);
    }
  }
  throw lastError;
}

/**
 * Verifies the Preview pane reflects the applied (non-null) values:
 * label text, placeholder attribute, label color/font-size (computed),
 * required asterisk, and display presence/absence.
 */
async function verifyPreview(page, field, effectiveLabelText) {
  const labelForSearch = effectiveLabelText || field.fieldLabel;
  const checks = [];
  const previewLabel = async (labelText) => {
    const frame = await resolveConfigFrame(page).catch(() => null);
    if (!frame) return null;
    const labels = frame.locator('.modern-preview-label:visible');
    const count = await labels.count();
    for (let i = 0; i < count; i += 1) {
      const item = labels.nth(i);
      const text = (await item.innerText().catch(() => '')).trim();
      if (text.toLowerCase().includes(labelText.toLowerCase())) return item;
    }
    return null;
  };

  if (field.fieldLabel != null) {
    const found = await pollUntil(async () => {
      const label = await previewLabel(labelForSearch);
      return label || null;
    }, 15_000);
    if (!found) {
      throw new Error(`Preview does not show label "${labelForSearch}".`);
    }
    checks.push(`Preview label shows "${labelForSearch}"`);
  }

  if (field.placeholderText != null) {
    // Preview input is #preview_<prefix>_placeholder. An empty configured
    // placeholder renders the app's default placeholder text in Preview
    // (verified live: lname -> "Last name"), so for '' the check is that
    // the preview input exists; for a non-empty value it must match exactly.
    const expectedPlaceholder = field.placeholderText;
    const ok = await pollUntil(async () => {
      const frame = await resolveConfigFrame(page).catch(() => null);
      if (!frame) return null;
      const input = frame.locator(`#preview_${field.prefix}_placeholder`);
      if ((await input.count()) === 0 || !(await input.isVisible().catch(() => false))) return null;
      const actual = await input.getAttribute('placeholder').catch(() => null);
      if (expectedPlaceholder === '') {
        return actual !== null ? { actual } : null;
      }
      return actual === expectedPlaceholder ? { actual } : null;
    }, 15_000);
    if (!ok) {
      throw new Error(`Preview placeholder "${expectedPlaceholder}" not found on #preview_${field.prefix}_placeholder.`);
    }
    checks.push(
      expectedPlaceholder === ''
        ? `Preview placeholder uses default "${ok.actual}" (configured empty)`
        : `Preview placeholder shows "${ok.actual}"`
    );
  }

  if (field.labelTextColor != null || field.fontSize != null) {
    const labelText = labelForSearch;
    const style = await pollUntil(async () => {
      const label = labelText ? await previewLabel(labelText) : null;
      if (!label) return null;
      return label.evaluate((el) => {
        // Configured color/font-size are applied to the label's first
        // <span> child (verified live); the label element itself carries
        // only inherited defaults. The second span is the required "*".
        const target = el.querySelector('span') || el;
        const cs = getComputedStyle(target);
        return { color: cs.color, fontSize: cs.fontSize };
      }).catch(() => null);
    }, 15_000);
    if (!style) throw new Error('Preview label element not found for color/font verification.');
    if (field.labelTextColor != null) {
      const hex = field.labelTextColor.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
      if (style.color !== `rgb(${r}, ${g}, ${b})`) {
        throw new Error(
          `Preview label color ${style.color} does not match ${field.labelTextColor}.`
        );
      }
      checks.push(`Preview label color ${style.color}`);
    }
    if (field.fontSize != null && style.fontSize !== `${field.fontSize}px`) {
      throw new Error(`Preview label font-size ${style.fontSize} does not match ${field.fontSize}px.`);
    }
    if (field.fontSize != null) checks.push(`Preview label font-size ${style.fontSize}`);
  }

  if (field.required != null) {
    const label = await previewLabel(labelForSearch);
    const text = label ? (await label.innerText().catch(() => '')).trim() : '';
    const hasAsterisk = text.includes('*');
    if (field.required !== hasAsterisk) {
      throw new Error(
        `Preview required marker mismatch: expected asterisk=${field.required}, label="${text}".`
      );
    }
    checks.push(`Preview required marker ${hasAsterisk ? 'present' : 'absent'}`);
  }

  if (field.display != null) {
    const present = await previewLabel(labelForSearch);
    if (field.display && !present) {
      throw new Error(`Preview should show field "${labelForSearch}" but it is absent.`);
    }
    if (!field.display && present) {
      throw new Error(`Preview should hide field "${labelForSearch}" but it is shown.`);
    }
    checks.push(`Preview display ${field.display ? 'shown' : 'hidden'}`);
  }

  return checks;
}

/**
 * Saves the Form settings. Verified live: the effective save is the
 * Shopify "Unsaved changes" bar (Discard/Save) that appears at the top
 * of the Admin shell once the form is dirty - clicking the in-form
 * Submit1 button alone does NOT persist. Flow: click Submit1 if
 * present, then click the bar's Save, then wait for the bar to vanish.
 */
async function submitFormSettings(page, options = {}) {
  const frame = await resolveConfigFrame(page);
  const submit = frame.getByRole('button', { name: /^\s*Submit1\s*$/i }).first();
  if ((await submit.count()) > 0) {
    log('Clicking Submit1 in the settings form...');
    await submit.click().catch(() => {});
    await sleep(1_000);
  }

  // Idempotent rerun: applied values already match the persisted ones,
  // so the form never becomes dirty and no Save bar appears. The caller
  // still verifies persistence after reload.
  if (options.alreadyInDesiredState) {
    const appeared = await pollUntil(async () => {
      const fresh = await resolveConfigFrame(page).catch(() => null);
      if (!fresh) return null;
      const candidate = fresh.getByRole('button', { name: /^\s*Save\s*$/i }).first();
      return ((await candidate.count()) > 0 && (await candidate.isVisible().catch(() => false))) || null;
    }, 3_000).catch(() => null);
    if (!appeared) {
      const mainSave = page.getByRole('button', { name: /^\s*Save\s*$/i }).first();
      const mainVisible = (await mainSave.count()) > 0 && (await mainSave.isVisible().catch(() => false));
      if (!mainVisible) {
        log('Values already persisted (no unsaved-changes bar); skipping Save.');
        return { alreadySaved: true };
      }
    }
  }

  const saveButton = async () => {
    const candidates = [
      page.getByRole('button', { name: /^\s*Save\s*$/i }),
      (await resolveConfigFrame(page).catch(() => null))?.getByRole('button', { name: /^\s*Save\s*$/i }),
    ].filter(Boolean);
    for (const candidate of candidates) {
      try {
        if ((await candidate.count()) > 0 && (await candidate.first().isVisible())) {
          return candidate.first();
        }
      } catch {
        // Root navigating - try next candidate / next poll.
      }
    }
    return null;
  };

  const save = await pollUntil(saveButton, 20_000);
  if (!save) {
    throw new Error(
      'Shopify "Unsaved changes" Save button did not appear after editing ' +
        '(Submit1 alone does not persist).'
    );
  }
  log('Clicking the "Unsaved changes" Save button...');
  await save.click();

  // Saved = the unsaved-changes bar disappears.
  const cleared = await pollUntil(async () => {
    const stillThere = await saveButton();
    return stillThere ? null : 'cleared';
  }, 60_000);
  if (!cleared) {
    throw new Error('Save button/bar still present 60s after clicking Save; save may have failed.');
  }
  log('Save completed (unsaved-changes bar cleared).');
  await sleep(1_000);
}

module.exports = {
  waitForAppFrameReady,
  openSettingsFrame,
  expandPersonalInformation,
  switchFieldTab,
  readFieldConfig,
  applyFieldConfig,
  verifyPreview,
  submitFormSettings,
  captureObscuredScreenshot,
};
