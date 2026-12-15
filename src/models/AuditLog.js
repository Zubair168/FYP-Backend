const mongoose = require('mongoose');
const { AUDIT_CATEGORIES } = require('../constants/enums');

const auditLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, required: true },
    actorRole: { type: String, default: 'system' },
    event: { type: String, required: true },
    category: {
      type: String,
      enum: AUDIT_CATEGORIES,
      default: 'Security',
      index: true,
    },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AuditLog', auditLogSchema);
