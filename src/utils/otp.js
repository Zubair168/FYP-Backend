const crypto = require('crypto');

function generateNumericOtp(digits = 4) {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

function hashToken(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function generateOrderNumber(prefix = 'ORD') {
  const suffix = String(crypto.randomInt(10000, 99999));
  return `${prefix}-${suffix}`;
}

module.exports = {
  generateNumericOtp,
  hashToken,
  generateOrderNumber,
};
