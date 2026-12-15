const Notification = require('../models/Notification');

async function dispatchNotification({
  userId,
  title,
  body,
  type = 'order',
  deepLink = '',
  orderId = null,
}) {
  try {
    if (!userId) return null;
    const notif = await Notification.create({
      userId,
      title,
      body,
      type,
      deepLink,
      orderId,
    });
    return notif;
  } catch (_) {
    return null;
  }
}

module.exports = { dispatchNotification };
