function sendSuccess(res, { statusCode = 200, message = 'Success', data = null, meta = undefined } = {}) {
  const payload = { success: true, message };
  if (data !== null && data !== undefined) {
    payload.data = data;
  }
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

module.exports = { sendSuccess };
