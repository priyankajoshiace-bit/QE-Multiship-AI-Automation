'use strict';

/**
 * Test data for the QE Multiship Company Information section
 * (Settings -> Form -> Company Information), prefix "company".
 * Values follow the approved QA pattern from Personal Information
 * (meaningful QA label/placeholder, valid hex color, px font size).
 */
module.exports = {
  company: {
    prefix: 'company',
    sectionHeading: 'Company Information',
    fieldLabel: 'COMPANY QA',
    placeholderText: 'Enter Company Name QA',
    labelTextColor: '#0B5FFF',
    fontSize: 18,
    required: true,
    display: true,
    // Dummy value entered into the storefront Company field.
    dummyEntry: 'QA Company',
  },
};
