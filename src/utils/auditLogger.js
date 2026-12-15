const AuditLog = require('../models/AuditLog');

async function logAudit({
  actorId = null,
  actorName = 'System',
  actorRole = 'system',
  event,
  category = 'Security',
  metadata = {},
  ipAddress = '',
}) {
  try {
    await AuditLog.create({
      actorId,
      actorName,
      actorRole,
      event,
      category,
      metadata,
      ipAddress,
    });
  } catch (_) {
    // Non-blocking audit logging
  }
}

module.exports = { logAudit };
