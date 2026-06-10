// Email validation
export const validateEmail = (email) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

// Password validation - Must be at least 8 characters with uppercase, lowercase, number, special char
export const validatePassword = (password) => {
  if (password.length < 8) return false;
  if (!/[A-Z]/.test(password)) return false;
  if (!/[a-z]/.test(password)) return false;
  if (!/[0-9]/.test(password)) return false;
  if (!/[!@#$%^&*]/.test(password)) return false;
  return true;
};
export const validatePhoneNumber = (phone) => {
  const digitsOnly = phone.replace(/\D/g, '');

  return digitsOnly.length > 0 && digitsOnly.length <= 11;
};



// SSN validation (US)
export const validateSSN = (ssn) => {
  const ssnRegex = /^\d{3}-?\d{2}-?\d{4}$/;
  return ssnRegex.test(ssn);
};

// Date validation
export const validateDate = (dateString) => {
  const date = new Date(dateString);
  return date instanceof Date && !isNaN(date);
};

// ZIP code validation (US)
export const validateZIPCode = (zip) => {
  const zipRegex = /^\d{5}(-\d{4})?$/;
  return zipRegex.test(zip);
};

// Medical ID validation
export const validateMedicalID = (id) => {
  return id && id.length >= 4 && id.length <= 20;
};

// Insurance Member ID validation
export const validateMemberID = (id) => {
  return id && id.length >= 6 && id.length <= 30;
};

// ICD-10 code validation
export const validateICD10 = (code) => {
  const icd10Regex = /^[A-Z][0-9][0-9AB\.]*$/;
  return icd10Regex.test(code);
};

// CPT code validation
export const validateCPT = (code) => {
  const cptRegex = /^\d{5}[A-Z]?$/;
  return cptRegex.test(code);
};

// Validate form field
export const validateField = (fieldName, value) => {
  const trimmedValue = typeof value === 'string' ? value.trim() : value;

  switch (fieldName) {
    case 'email':
      return !validateEmail(trimmedValue) ? 'Invalid email address' : '';

    case 'password':
      return !validatePassword(trimmedValue)
        ? 'Password must be at least 8 characters with uppercase, lowercase, number, and special character'
        : '';

    case 'confirmPassword':
      return !trimmedValue ? 'Please confirm your password' : '';

    case 'phone':
      return !validatePhoneNumber(trimmedValue) ? 'Invalid phone number' : '';

    case 'ssn':
      return !validateSSN(trimmedValue) ? 'Invalid SSN format' : '';

    case 'zip':
      return !validateZIPCode(trimmedValue) ? 'Invalid ZIP code' : '';

    case 'date':
      return !validateDate(trimmedValue) ? 'Invalid date' : '';

    case 'memberID':
      return !validateMemberID(trimmedValue) ? 'Invalid member ID' : '';

    case 'icd10':
      return !validateICD10(trimmedValue) ? 'Invalid ICD-10 code format' : '';

    case 'cpt':
      return !validateCPT(trimmedValue) ? 'Invalid CPT code format' : '';

    default:
      return !trimmedValue ? `${fieldName} is required` : '';
  }
};

// Validate form object
export const validateForm = (formData, requiredFields = []) => {
  const errors = {};

  requiredFields.forEach((field) => {
    const error = validateField(field, formData[field]);
    if (error) {
      errors[field] = error;
    }
  });

  return errors;
};

// Check if form has errors
export const hasFormErrors = (errors) => {
  return Object.values(errors).some((error) => error !== '');
};

// Aliases for shorter names
export const validatePhone = validatePhoneNumber;
export const validateZIP = validateZIPCode;
