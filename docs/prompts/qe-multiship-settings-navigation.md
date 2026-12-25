# Task: QE Multiship Admin – Settings Navigation Automation

Project: QE-Multiship-AI-Automation

Use the existing Playwright + CDP authentication workflow. Do not create a new login flow or duplicate existing helpers.

## Objective

Automate navigation from Shopify Admin to QE Multiship Settings and verify all five settings tabs.

### Step 1: Open QE Multiship

1. Connect to the already authenticated Chrome browser using the existing CDP helper.
2. Verify that the logged-in Shopify store is `qeqastore`.
3. Locate **QE Multiship** under the Apps section in the Shopify Admin left navigation menu.
4. Click QE Multiship.
5. Check whether an **Update** button or app access/update confirmation screen is displayed.
   - If an Update button is present, click it and wait for the app to finish updating.
   - If no Update button is present, continue without clicking anything.
6. Verify that the QE Multiship Dashboard is displayed.

### Step 2: Open Settings

1. Locate **Settings** in the QE Multiship left navigation menu.
2. Click Settings.
3. Verify that the Settings page is displayed.

### Step 3: Verify all Settings tabs

Locate and click each of the following tabs one by one:

1. Form
2. General
3. Media Message
4. Translations
5. Advanced

For each tab:
- Verify that the tab is visible and enabled.
- Click the tab.
- Wait for its content to load.
- Verify that the selected tab and its corresponding content are displayed.
- Capture a screenshot as test evidence.

### Step 4: Test reporting

Generate a Playwright test report containing:
- Test case ID
- Test scenario
- Expected result
- Actual result
- Pass/Fail status
- Screenshot evidence
- Error details, if any

Do not mark a scenario Passed unless it was actually executed and verified.

## Implementation requirements

1. First inspect the existing project structure, Playwright configuration, CDP helper, test files, and reporting utilities.
2. Reuse existing helpers and conventions.
3. Create a separate test file for this functionality, preferably `tests/qe-multiship-settings-navigation.spec.js`, if that matches the existing project structure.
4. Use reliable Playwright locators based on actual DOM inspection. Avoid unnecessary fixed waits.
5. Do not enter or modify any settings values.
6. Do not save or change any Admin configuration.
7. Do not perform storefront checkout, payment, or order placement.
8. Do not close the manually authenticated Chrome browser.
9. Do not expose passwords, cookies, tokens, or other credentials in logs or reports.

## Save the reusable prompt

Save this complete task prompt in:

`docs/prompts/qe-multiship-settings-navigation.md`

Create the folder if it does not exist.

The prompt file and test code must be tracked by Git. Do not commit automatically.

## Execution

1. Implement the test.
2. Run the new test using the existing CDP setup.
3. Fix any automation issues based on actual DOM evidence.
4. Run the existing baseline tests again.
5. Report changed files, test results, and screenshot/report locations.

First inspect the existing project and explain your implementation plan. Do not change any settings values.
