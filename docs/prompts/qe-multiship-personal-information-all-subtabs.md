# Task: QE Multiship – Personal Information Sub-Tab Configuration Automation

**Project:** QE-Multiship-AI-Automation

## Objective

Automate configuration of all three sub-tabs under:

Shopify Admin → Apps → QE Multiship → Settings → Form → Personal Information.

The three sub-tabs are:

1. First Name
2. Last Name
3. Phone Number

These are sub-tabs, not separate Form sections.

## Step 1: Inspect existing implementation

1. Inspect the existing Playwright project, CDP helper, authentication workflow and Personal Information automation.
2. Reuse existing helpers and test conventions.
3. Inspect the actual DOM and controls for all three sub-tabs.
4. Do not recreate existing test files or duplicate helpers.

## Step 2: Configure First Name sub-tab

Update and verify these six properties:

- Field Label
- Placeholder Text
- Label Text Color
- Font Size (px)
- Required Field?
- Display Field?

## Step 3: Configure Last Name sub-tab

Update and verify the same six properties:

- Field Label
- Placeholder Text
- Label Text Color
- Font Size (px)
- Required Field?
- Display Field?

## Step 4: Configure Phone Number sub-tab

Update and verify the same six properties:

- Field Label
- Placeholder Text
- Label Text Color
- Font Size (px)
- Required Field?
- Display Field?

**Total expected configuration coverage: 3 sub-tabs × 6 properties = 18 settings.**

## Step 5: Test data

Create or update:

`test-data/personal-information.data.js`

Store separate configurable values for First Name, Last Name and Phone Number.

Important:
- Do not invent expected values.
- Do not overwrite existing approved values.
- Keep unspecified values unchanged.
- Ask me for missing test values before applying changes.

## Step 6: Save and verify

1. Record the original values of all 18 settings.
2. Apply the approved test data.
3. Verify all entered values in the Admin interface.
4. Verify the Preview for each sub-tab.
5. Click the actual Shopify contextual Save button.
6. Wait until the Unsaved changes bar disappears.
7. Reload the settings page.
8. Reopen each sub-tab.
9. Verify all approved values persist after reload.
10. Verify unrelated settings remain unchanged.

## Step 7: Test reporting

Create individual test scenarios for each sub-tab and its six properties.

Report:
- Test Case ID
- Sub-tab name
- Configuration property
- Original value
- Expected value
- Actual value
- Pass/Fail/Not Executed
- Save and persistence status
- Screenshot evidence
- Error details

Save reports in:

`test-results/qe-personal-information/`

Generate Markdown and JSON reports and attach screenshots to the Playwright HTML report.

## Important rules

- Use the existing authenticated Chrome CDP connection.
- Do not launch another Chrome instance unnecessarily.
- Resolve the configuration iframe freshly after navigation.
- Do not modify Company Information, Address Details, Street Address or Additional Settings.
- Do not change other main Settings tabs: General, Media Message, Translations or Advanced.
- Do not mark unexecuted scenarios as Passed.
- Do not expose credentials, cookies or tokens.
- Do not commit or push automatically.

## Save this reusable prompt

Save this prompt in:

`docs/prompts/qe-multiship-personal-information-all-subtabs.md`

## Execution instructions

First inspect the existing project and explain:
1. What is already implemented.
2. What needs to be updated.
3. Which test data values are missing.
4. How the 18 configuration checks will be executed.

Do not modify or save any Shopify settings until I approve the test data and execution plan.
## Phase 2: Storefront URL – Verify Admin configuration

After all three Personal Information sub-tabs are configured and successfully saved:

1. Open the Storefront URL:
   https://qeqastore.myshopify.com/

2. Verify that the storefront loads successfully.

3. Navigate to the Multi-Address Shipping page:
   https://qeqastore.myshopify.com/pages/multi-address-shipping

4. Verify that the page loads successfully.

5. Verify that the Shipping Form displays the updated configuration from Shopify Admin.

6. Check the following:
   - First Name label, placeholder, color, font size, required and visibility.
   - Last Name label, placeholder, color, font size, required and visibility.
   - Phone Number label, placeholder, color, font size, required and visibility.

7. Verify that hidden fields are not displayed and visible fields are displayed.

8. Verify that required fields show the required indicator.

9. Capture screenshots of the storefront Shipping Form.

10. Compare the storefront results with the saved Admin configuration.

## Reporting

Add separate storefront test cases:
- QE-PI-FE-001: Storefront URL loads.
- QE-PI-FE-002: Multi-Address Shipping page loads.
- QE-PI-FE-003: First Name configuration matches Admin.
- QE-PI-FE-004: Last Name configuration matches Admin.
- QE-PI-FE-005: Phone Number configuration matches Admin.

Do not place an order or proceed to payment.
