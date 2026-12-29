# Project: QE Multiship – Complete Storefront Shipping Form Automation

Act as a Senior QA Automation Engineer specializing in Shopify storefront testing using JavaScript and Playwright.

Project: `QE-Multiship-AI-Automation`

Storefront URL:
https://qeqastore.myshopify.com/

Multi-Address Shipping Form URL:
https://qeqastore.myshopify.com/pages/multi-address-shipping

## 1. Objective

Build comprehensive automated test coverage for the Shopify Multi-Address Shipping Form.

Cover:
- Positive scenarios
- Negative scenarios
- Field validation
- Country and State dropdowns
- Indian PIN code validation
- Phone number validation
- Submit and Cancel functionality
- Map/location functionality, if supported
- Product-to-address mapping
- Same-address and different-address scenarios
- End-to-end Multiship workflows

Use the existing repository and do not create a new automation project.

## 2. Mandatory project inspection

Before implementation, inspect:

- `playwright.config.js`
- `package.json`
- `helpers/cdpBrowser.js`
- `helpers/qeMultiship.js`
- `helpers/qePersonalInformation.js`
- Existing Storefront tests
- Existing test-data files
- Existing reporting utilities
- Existing prompt documentation

Reuse existing helpers wherever possible.

Do not duplicate authentication, CDP connection, reporting or browser utilities.

## 3. Browser architecture

Use the existing Chrome CDP connection at:

`http://localhost:9222`

Maintain two separate tabs in the same Chrome window:

**Admin tab**
- Shopify Admin
- QE Multiship settings
- Admin configuration verification

**Storefront tab**
- All customer-facing testing
- Shipping form
- Product selection
- Cart
- Multiship address assignment

Requirements:
- Never navigate the Admin tab to the Storefront.
- Create or reuse a dedicated Storefront tab.
- Do not launch another Chrome browser unnecessarily.
- Do not close the Admin tab.
- Close only the Storefront tab after the execution and report are complete.
- If the storefront is password-protected, pause for manual unlocking.

## 4. Shipping Form UI inspection

Open the form URL and inspect the actual DOM.

Identify:
- All visible fields
- Field labels
- Placeholders
- Required indicators
- Input types
- Dropdowns
- Buttons
- Address sections
- Map/location controls
- Validation messages
- Submit and Cancel behaviour

Capture screenshots of the initial form.

Do not assume field names or expected behavior without inspecting the actual UI.

## 5. Positive test scenarios

Prepare and automate scenarios for:

1. Shipping form opens successfully.
2. All expected fields are visible.
3. Required indicators are displayed correctly.
4. Submit valid shipping information.
5. Select a valid country.
6. Select a corresponding state.
7. Enter a valid Indian PIN code.
8. Enter a valid phone number.
9. Verify successful form submission.
10. Verify submitted address is displayed correctly.
11. Cancel closes the form without applying changes.
12. Verify map/location updates if the feature exists.

## 6. Negative test scenarios

Prepare scenarios for:

1. Submit an empty form.
2. Leave each required field empty individually.
3. Enter invalid email, if an email field exists.
4. Enter invalid phone number.
5. Enter a phone number containing letters.
6. Enter an excessively long phone number.
7. Enter an invalid Indian PIN code.
8. Enter a PIN code with fewer digits.
9. Enter a PIN code with more digits.
10. Leave Country unselected.
11. Leave State unselected when required.
12. Change Country after selecting State.
13. Verify that the previous State is cleared or updated appropriately.
14. Enter invalid or unsupported address values.
15. Verify that invalid form data cannot be submitted.

For every negative scenario:
- Verify the actual validation message.
- Verify whether submission is prevented.
- Capture failure or validation evidence.
- Do not invent expected validation text.

## 7. Country and State dropdown testing

Test dependent dropdown behaviour.

1. Open Country dropdown.
2. Verify available countries.
3. Select India.
4. Wait for State options to refresh.
5. Select Gujarat.
6. Verify the selected values.
7. Enter PIN code `380001`.
8. Verify that Country, State and PIN code are accepted together.

Also test:
- Changing Country after selecting State.
- State dropdown refresh.
- Invalid Country/State combinations.
- Empty dropdown selections.
- Dropdown search functionality if available.

Inspect whether dropdowns are native HTML select elements or custom dropdowns. Use appropriate Playwright locators.

## 8. Phone number validation

Test:
- Valid Indian phone number.
- Number with fewer digits.
- Number with more digits.
- Alphabetic characters.
- Special characters.
- Empty value.
- Leading and trailing spaces.
- Very long phone number.

Verify the actual validation behaviour and record unexpected results as defects or requirement questions.

## 9. Product and Multiship scenarios

Use the existing random-product selection approach where applicable.

Select exactly two distinct products that are in stock.

Rules:
- Skip products displaying Sold Out.
- Skip products with disabled Add to Cart buttons.
- Verify availability on the product detail page.
- Do not add products during availability inspection.
- Add each selected product exactly once.
- Verify exactly two distinct cart products with quantity one each.

### Scenario A: Two products with the same address

1. Add two available products.
2. Open Cart.
3. Enable Multiship.
4. Assign the same shipping address to both products.
5. Submit the address forms.
6. Verify the address associated with both products.

### Scenario B: Two products with different addresses

1. Add two available products.
2. Open Cart.
3. Enable Multiship.
4. Assign Address A to the first product.
5. Assign Address B to the second product.
6. Submit both address forms.
7. Verify that each product displays its correct address.

Use separate dummy data for Address A and Address B.

### Scenario C: Product-to-address mapping

Verify:
- First product is assigned to Address A.
- Second product is assigned to Address B.
- Addresses are not interchanged.
- Updating one product's address does not unintentionally change the other product's address.
- Both products remain in the cart.

Do not assume address assignment behaviour. Verify the actual UI.

## 10. Checkout and Shopify split-order scope

Prepare test cases and expected results for:
- Same-address products.
- Different-address products.
- Product-to-address mapping.
- Shopify split-order behaviour.

However:
- Do not click checkout.
- Do not place orders.
- Do not submit payments.
- Do not create real Shopify orders.

Mark checkout and split-order execution as `Blocked` or `Not Executed` until an approved test-order environment and explicit authorization are available.

Do not mark these scenarios Passed based only on cart behaviour.

## 11. Test data

Create or reuse:

`test-data/qe-multiship-shipping-form.data.js`

Include:
- Valid Indian address data.
- Invalid PIN code data.
- Valid phone number.
- Invalid phone number variations.
- Empty required field data.
- Address A.
- Address B.
- Country and State combinations.

Use dummy data only.

Keep test data separate from automation logic.

Do not invent requirements or expected validation messages.

## 12. Test case IDs

Use unique IDs and organize scenarios into:

- QE-SF-001 onwards: Form UI and basic functionality.
- QE-SF-NEG-001 onwards: Negative validation.
- QE-SF-DROP-001 onwards: Country and State dropdowns.
- QE-SF-PIN-001 onwards: PIN code validation.
- QE-SF-PHONE-001 onwards: Phone validation.
- QE-MS-001 onwards: Multiship product and address mapping.
- QE-MS-ORDER-001 onwards: Checkout and split-order scenarios.

Avoid duplicate IDs in the existing test case master.

## 13. Automation implementation

Use:
- JavaScript
- Playwright
- Existing CDP helpers
- Reusable form interaction helpers
- Stable DOM-based locators
- Test data from separate files

Avoid:
- Unnecessary fixed waits.
- Fragile XPath selectors.
- Duplicate browser instances.
- Hardcoded product names in dynamic tests.
- Unnecessary repeated Add to Cart actions.

Resolve iframe references freshly after navigation or reload where applicable.

## 14. Reporting

Generate:
- Markdown execution report.
- JSON execution report.
- Playwright HTML report.
- Screenshots for important scenarios and failures.

Each test result must include:

- Test Case ID
- Module
- Scenario
- Preconditions
- Test data
- Expected result
- Actual result
- Status: Passed / Failed / Skipped / Blocked / Not Executed
- Screenshot evidence
- Error details
- Defect reference, if applicable

Never mark an unexecuted scenario as Passed.

## 15. File organization

Follow the existing project structure.

Suggested files, only if they do not already exist:

- `tests/qe-multiship-shipping-form.spec.js`
- `tests/qe-multiship-address-assignment.spec.js`
- `helpers/qeShippingForm.js`
- `test-data/qe-multiship-shipping-form.data.js`
- `docs/prompts/qe-multiship-complete-storefront-testing.md`

Do not create duplicate helpers or test files.

## 16. Execution workflow

Follow this sequence:

PHASE 1 – Inspect existing project and actual storefront UI.

PHASE 2 – Prepare complete positive and negative test cases.

PHASE 3 – Show me the test cases, assumptions and missing requirements.

PHASE 4 – Wait for my approval.

PHASE 5 – Implement the automation scripts and test data.

PHASE 6 – Execute the approved tests.

PHASE 7 – Investigate every failure and classify it as:
- Confirmed application defect
- Automation issue
- Environment issue
- Network issue
- Requirement clarification

PHASE 8 – Generate final execution reports.

PHASE 9 – Run existing baseline tests to check regression.

## 17. Git requirements

Save this complete prompt in:

`docs/prompts/qe-multiship-complete-storefront-testing.md`

Do not overwrite existing working files without reviewing them.

Do not commit or push automatically.

At the end, show:
- Files created or modified.
- Total test cases.
- Passed, Failed, Skipped, Blocked and Not Executed counts.
- Report locations.
- Remaining issues and assumptions.

**Start by inspecting the existing project and actual storefront UI. Prepare the complete test case list and implementation plan. Do not modify Shopify settings or execute destructive actions before my approval.**
