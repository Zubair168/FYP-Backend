const mongoose = require('mongoose');

const broadcastCampaignSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    targetAudience: { type: String, required: true },
    deepLink: { type: String, default: 'Open Home Screen' },
    sendImmediate: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ['sent', 'scheduled', 'failed'],
      default: 'sent',
    },
    sentCount: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BroadcastCampaign', broadcastCampaignSchema);
