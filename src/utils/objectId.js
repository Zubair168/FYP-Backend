const mongoose = require('mongoose');

/**
 * Returns true strictly for 24-character hex MongoDB ObjectIds,
 * preventing 12-character slugs like "store_imtiaz" or "prod_eggs_12"
 * from being misclassified as raw 12-byte ObjectIds.
 */
function isObjectId(value) {
  if (!value) return false;
  const str = String(value);
  return /^[a-fA-F0-9]{24}$/.test(str) && mongoose.Types.ObjectId.isValid(str);
}

function idOrFieldQuery(value, fallbackField = 'slug') {
  return isObjectId(value) ? { _id: value } : { [fallbackField]: value };
}

module.exports = { isObjectId, idOrFieldQuery };
