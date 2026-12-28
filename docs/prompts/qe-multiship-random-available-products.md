# Enhancement: Dynamic Random Product Selection Based on Stock Availability

Update the existing QE Multiship Storefront automation.

## Objective

Remove hardcoded product names and dynamically select two random available products from the Shopify storefront.

## Product selection workflow

1. Open the Storefront in the dedicated CDP tab.
2. Browse or search the available product listings.
3. Identify products and inspect their actual availability.
4. Determine availability using reliable UI evidence:
   - Sold Out label.
   - Disabled Add to Cart button.
   - Available product variant and enabled Add to Cart button.
5. Skip all sold-out or unavailable products.
6. Randomly select two distinct products from the available products.
7. Open each selected product's detail page.
8. Verify product availability again on the detail page.
9. Select an available variant if required.
10. Add the product to cart.
11. Verify successful addition.
12. Repeat for the second product.

## Stock handling rules

- Never attempt to add a product marked Sold Out.
- Never assume a product is available based only on its listing.
- Verify availability on the product detail page.
- If a selected product becomes unavailable, skip it and select another.
- Do not select the same product twice.
- If fewer than two available products exist, stop and report the actual count.
- Do not invent product names or availability.

## Multiship workflow

After successfully adding two available products:

1. Navigate to Cart.
2. Verify both selected products and quantities.
3. Enable the Multiship toggle.
4. Click the Full Address area associated with the first product.
5. Verify the shipping form.
6. Enter dummy required shipping information.
7. Submit the form.
8. Verify the address association with the correct product.

Do not place an order or proceed to payment.

## Reporting

Record:
- All products inspected.
- Products marked Sold Out and skipped.
- Products available.
- Randomly selected products.
- Product names and quantities in cart.
- Add-to-cart results.
- Multiship results.

Use unique test case IDs and generate Markdown and JSON reports with screenshots.

## Technical requirements

- Reuse existing CDP, Storefront and reporting helpers.
- Keep Admin and Storefront in separate tabs.
- Do not create another Chrome browser.
- Use reliable DOM-based availability checks.
- Avoid hardcoded product names.
- Make the selection reproducible by recording the random seed or selected product names.
- Do not commit or push automatically.

Save the updated reusable prompt as:

docs/prompts/qe-multiship-random-available-products.md

First inspect the existing implementation and explain the changes before modifying files.
## Shipping Address Form – Country, State and PIN Code Dropdown Automation

When the Shipping Address form opens, handle Country and State as dependent dropdowns.

### Country selection

1. Locate the Country dropdown.
2. Read the available options.
3. Select India.
4. Wait for the State dropdown options to refresh.
5. Verify that India is selected.

### State selection

1. Locate the State/Province dropdown.
2. Read the available options after selecting the country.
3. Select Gujarat.
4. Verify that Gujarat is selected.

### PIN Code entry

1. Locate the ZIP/Postal Code field.
2. Enter `380001`.
3. Verify that the PIN code is accepted for Gujarat, India.

### Validation scenarios

- Country dropdown opens and displays options.
- Country can be selected.
- State options refresh according to the selected country.
- State can be selected.
- PIN code accepts the matching value.
- Required dropdowns cannot be left unselected.
- Changing the country refreshes the State options.
- Changing the country does not retain an invalid previous State.
- Invalid or mismatched PIN code is handled according to the application's validation.

### Important rules

- Never select State before Country.
- Do not assume dropdowns are native HTML select elements.
- Inspect whether the controls are native select elements or custom searchable dropdowns.
- Use appropriate Playwright locators for the actual controls.
- Do not force-select unavailable options.
- Verify the selected Country, State and PIN Code before clicking Submit.
- Capture screenshots of the completed form.
- Submit only dummy test data.
- Do not place an order or proceed to payment.

## Correction: Strictly Limit Each Storefront Test Run to Exactly Two Products

The current random-product automation must follow a strict two-product limit.

### 1. Product selection
- Inspect product listings to identify available and Sold Out products.
- Inspection is allowed for multiple products.
- Do not click Add to Cart while inspecting products.
- Randomly select exactly TWO distinct available products.
- Re-verify availability on each selected product's detail page.
- If a selected product is Sold Out or unavailable, skip it and select one replacement.
- Never select the same product twice.

### 2. Add to Cart
- Open each selected product detail page.
- Handle variant selection only when required.
- Click Add to Cart exactly once per selected product.
- Do not add any other products.
- Do not repeatedly execute Add to Cart while searching for products.

### 3. Cart verification
- Navigate to the cart page.
- Verify exactly two distinct product line items exist.
- Verify quantity is 1 for each product.
- Verify the product names match the two selected products.
- If the cart contains more or fewer than two products, report the failure and investigate. Do not silently continue.

### 4. Multiship address assignment
- Enable the Multiship toggle.
- Open the address form for each selected product.
- Enter the approved dummy address data.
- Select Country first, then State, then enter the matching PIN code.
- Submit the address form for each product.
- Verify that both products have their correct address associations.
- Verify the final cart shows exactly two products with their assigned addresses.

### 5. Test execution restrictions
- One test execution = exactly two selected products.
- No additional product-selection or Add to Cart loops after the two products are added.
- Do not place an order.
- Do not click NEXT, checkout or payment.
- Capture screenshots and generate the test report.
- Do not mark unexecuted scenarios as Passed.

### 6. Browser cleanup
- After all assertions, screenshots and reports are completed, close the Storefront tab.
- Disconnect the CDP connection safely.
- Preserve the Shopify Admin tab and its authenticated session.
- Do not close the entire Chrome browser unless explicitly required.

### 7. Git and documentation
- Update the existing prompt in `docs/prompts/qe-multiship-random-available-products.md`.
- Update the existing test and helper only where necessary.
- Avoid duplicate tests and helpers.
- Run the test and confirm the exact two-product count.
- Show the final report and changed files.
- Do not commit or push until I review the results.
