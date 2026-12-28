// The rule for an address that is about to be STORED, shared by sign-up and set-password.mjs.
// Addresses already stored are never checked against it: their owners must still be able to sign in.
const LOCAL = /^[^\s\p{C}@<>()[\]:;,\\"]+$/u;
const DOMAIN = /^[\p{L}\p{M}\p{N}-]+(\.[\p{L}\p{M}\p{N}-]+)+$/u;

/**
 * What is wrong with a new address, or null.
 * @param {string} email trimmed and lower-cased
 */
export function newEmailError(email) {
  if (email.length > 254) return 'That email address is too long: 254 characters at most.';
  const parts = email.split('@');
  if (parts.length !== 2) return 'An email address needs exactly one @, as in name@example.com.';
  if (!LOCAL.test(parts[0])) {
    return 'The part before the @ is missing, or has a space, bracket, quote mark, comma, colon, semicolon or backslash in it.';
  }
  if (!DOMAIN.test(parts[1])) {
    return 'The part after the @ must be a domain such as example.com: letters, digits, hyphens and dots, with at least one dot.';
  }
  return null;
}
