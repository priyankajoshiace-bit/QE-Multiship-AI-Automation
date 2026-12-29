'use strict';

/**
 * Dummy test data for QE Multiship Shipping Form automation.
 * All values are dummy/test-only. Approved by the user (Dec 2026):
 * Address A was used in the random-products run; Address B and the
 * invalid variations below were proposed in the plan and approved.
 */
const additional = {
  text: 'TestText',
  number: '123',
  email: 'test@example.com',
  textarea: 'Test address note',
  date: '2026-01-01',
  radio: 'R1',
};

module.exports = {
  addressA: {
    firstName: 'Test',
    lastName: 'User',
    company: 'Test Company',
    street: '123 Test Street',
    apartment: 'Apt 1',
    city: 'Ahmedabad',
    country: 'India',
    state: 'Gujarat',
    pin: '380001',
    phone: '9876543210',
    additional: { ...additional },
  },
  addressB: {
    firstName: 'Test2',
    lastName: 'User2',
    company: 'Test Company B',
    street: '456 Test Avenue',
    apartment: 'Apt 2',
    city: 'Pune',
    country: 'India',
    state: 'Maharashtra',
    pin: '411001',
    phone: '9123456780',
    additional: { ...additional, text: 'TestTextB', textarea: 'Test address note B' },
  },
  pinCases: {
    valid: '380001',
    fewerDigits: '38001',
    moreDigits: '3800011',
    alphabetic: '3800AB',
    mismatchedState: '110001', // Delhi PIN paired with Gujarat state
    invalidShort: '123',
    empty: '',
  },
  phoneCases: {
    valid: '9876543210',
    fewerDigits: '98765',
    moreDigits: '98765432109',
    alphabetic: 'abc123',
    specialChars: '+91 98765-43210',
    spaces: ' 9876543210 ',
    veryLong: '12345678901234567890',
    empty: '',
  },
  invalidEmail: 'not-an-email',
  unsupportedStreet: '!!!',
};
