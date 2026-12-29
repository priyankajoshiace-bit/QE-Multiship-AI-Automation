# QE Multiship Additional Other Fields - Execution Summary

Generated: 2026-12-29T06:30:29.032Z
Storefront: https://qeqastore.myshopify.com/ (separate CDP tab; Admin tab untouched)

## Counts

- Total test cases executed: 4
- Passed: 4
- Failed: 0
- Blocked: 0
- Not Run: 0

## Positive test results

- **QE-AOF-FE-001** [Passed] Positive: fill all seven existing fields with random valid data and submit — Actual: All 7 fields verified (Gift Message QA 7041 / 2638 / qa.1798525778059@example.com / 2027-01-05 / R1); Submit1 accepted; textarea now contains generated TText/TEmail data.

## Negative test results

- **QE-AOF-FE-002** [Passed] Negative: invalid email (only) is rejected — Actual: Blocked: modal stayed open, association unchanged; email validity=false msg="Please include an '@' in the email address. 'invalid-email' is missing an '@'." ariaInvalid=undefined (beforeSubmit validity=false).
- **QE-AOF-FE-003** [Passed] Required-field validation: TCheckbox left unchecked — Actual: Blocked: modal stayed open, association unchanged; checkbox validity=false msg="Please tick this box if you want to proceed.".
- **QE-AOF-FE-004** [Passed] Required-field validation: Tradio left unselected — Actual: Blocked: modal stayed open, association unchanged; radio validity=false msg="Please select one of these options.".

## Confirmed defects

- None found in this execution. Positive submission was accepted with valid random data; invalid email and missing required TCheckbox/Tradio were all blocked with validation.

## Evidence folder

- Screenshots: `test-results/qe-additional-other-fields/storefront/`
- JSON report: `test-results/qe-additional-other-fields/storefront/additional-fields-storefront-report.json`
- This CSV: `test-results/qe-multiship-additional-other-fields-execution-results.csv`
- HTML report: `playwright-report/index.html`
