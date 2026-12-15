const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    userName: { type: String, required: true },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Store',
      default: null,
      index: true,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
      index: true,
    },
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rating: { type: Number, min: 1, max: 5, required: true },
    storeRating: { type: Number, min: 1, max: 5, default: null },
    riderRating: { type: Number, min: 1, max: 5, default: null },
    riderTipAmount: { type: Number, min: 0, default: 0 },
    comment: { type: String, default: '' },
    isVerifiedPurchase: { type: Boolean, default: true },
    isFeatured: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Review', reviewSchema);
