'use strict';

/**
 * Configurable test data for QE Multiship Personal Information fields.
 * A null value means "do not change this control" - the field's current
 * value is left exactly as-is and verified unchanged after the run.
 * Never invent values here: only fill in values provided by the user.
 */
module.exports = {
  firstName: {
    prefix: 'fname',
    tabLabel: 'First Name',
    fieldLabel: 'FIRSTNAME QA',
    placeholderText: null,
    labelTextColor: null, // hex, e.g. '#112233'
    fontSize: null, // px number
    required: null, // true = Yes (Required), false = No (Optional)
    display: null, // true = Yes (Visible), false = No (Hidden)
  },
  lastName: {
    prefix: 'lname',
    tabLabel: 'Last Name',
    fieldLabel: null,
    placeholderText: null,
    labelTextColor: null,
    fontSize: null,
    required: null,
    display: null,
  },
  phoneNumber: {
    prefix: 'phone',
    tabLabel: 'Phone Number',
    fieldLabel: null,
    placeholderText: null,
    labelTextColor: null,
    fontSize: null,
    required: null,
    display: null,
  },
};
