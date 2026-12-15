const mongoose = require('mongoose');

const riderPayoutSchema = new mongoose.Schema(
  {
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['earning', 'tip', 'cashout', 'cash_deposit', 'admin_settlement'],
      required: true,
    },
    amount: { type: Number, required: true },
    method: { type: String, default: 'Instant Raast Transfer' },
    referenceNumber: { type: String, default: '' },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    status: {
      type: String,
      enum: ['pending', 'completed', 'failed'],
      default: 'completed',
    },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('RiderPayout', riderPayoutSchema);
