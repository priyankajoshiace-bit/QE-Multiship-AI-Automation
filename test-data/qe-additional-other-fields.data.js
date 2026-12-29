'use strict';

/**
 * New demo fields to ADD under Settings -> Form -> Additional Other Fields.
 * Existing fields (TText, TNumber, TEmail, TTextarea, TCheckbox, TDate,
 * Tradio, TDropdown) must never be modified or deleted by automation.
 * All new fields use placement "properties" (Line Item Properties).
 */
module.exports = {
  fields: [
    { name: 'QA Text Demo', validation: 'yes', type: 'text', placement: 'properties' },
    { name: 'QA Number Demo', validation: 'no', type: 'number', placement: 'properties' },
    { name: 'QA Textarea Demo', validation: 'no', type: 'textarea', placement: 'properties' },
    { name: 'QA Checkbox Demo', validation: 'yes', type: 'checkbox', placement: 'properties' },
    { name: 'QA Date Demo', validation: 'no', type: 'date', placement: 'properties' },
    { name: 'QA Radio Demo', validation: 'yes', type: 'radio', placement: 'properties', options: ['QA Option A', 'QA Option B', 'QA Option C'] },
    { name: 'QA Dropdown Demo', validation: 'no', type: 'dropdown', placement: 'properties', options: ['QA Choice A', 'QA Choice B', 'QA Choice C'] },
    { name: 'QA Email Demo', validation: 'no', type: 'email', placement: 'properties' },
  ],
};
