const mongoose = require('mongoose');

const voucherSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    discountType: {
      type: String,
      enum: ['percentage', 'flat', 'free_delivery'],
      required: true,
    },
    discountValue: {
      type: Number,
      required: true,
      min: 0,
    },
    maxDiscountCap: {
      type: Number,
      default: null,
    },
    minOrderAmount: {
      type: Number,
      default: 0,
    },
    applicableStoreId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Store',
      default: null,
    },
    applicableStoreName: {
      type: String,
      default: 'All Marts',
    },
    usageLimitType: {
      type: String,
      enum: [
        '1 Per Customer',
        'Unlimited Uses',
        'First 100 Customers Only',
        'First Order Only',
      ],
      default: '1 Per Customer',
    },
    maxTotalUses: {
      type: Number,
      default: null,
    },
    usedCount: {
      type: Number,
      default: 0,
    },
    usedByUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    expiresAt: {
      type: Date,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Voucher', voucherSchema);
