const mongoose = require('mongoose');
const {
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  SUBSTITUTION_STATUS,
} = require('../constants/enums');

const substitutionSubSchema = new mongoose.Schema(
  {
    originalProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    originalProductName: { type: String, required: true },
    originalPrice: { type: Number, required: true },
    originalUnit: { type: String, default: '1 unit' },
    replacementProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    replacementProductName: { type: String, required: true },
    replacementPrice: { type: Number, required: true },
    replacementUnit: { type: String, default: '1 unit' },
    replacementImageUrl: { type: String, default: '' },
    status: {
      type: String,
      enum: Object.values(SUBSTITUTION_STATUS),
      default: SUBSTITUTION_STATUS.PENDING,
    },
    createdAt: { type: Date, default: Date.now },
    respondedAt: { type: Date, default: null },
  },
  { _id: true }
);

const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    productName: { type: String, required: true },
    unit: { type: String, default: '1 unit' },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    imageUrl: { type: String, default: '' },
    barcode: { type: String, default: '' },
    isFound: { type: Boolean, default: false },
    isUnavailable: { type: Boolean, default: false },
    packedScanned: { type: Boolean, default: false },
    substitution: { type: substitutionSubSchema, default: null },
  },
  { _id: true }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    customerName: { type: String, required: true },
    customerPhone: { type: String, default: '' },
    deliveryAddress: { type: String, required: true },
    deliveryCoordinates: {
      lat: { type: Number, default: 31.4705 },
      lng: { type: Number, default: 74.4098 },
    },
    deliverySlot: {
      type: String,
      default: 'Instant Delivery (25-35 mins)',
    },
    deliveryNotes: { type: String, default: '' },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Store',
      required: true,
      index: true,
    },
    storeName: { type: String, required: true },
    storeAddress: { type: String, default: '' },
    storeCoordinates: {
      lat: { type: Number, default: 31.478 },
      lng: { type: Number, default: 74.373 },
    },
    riderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    riderName: { type: String, default: null },
    riderPhone: { type: String, default: null },
    riderVehicle: { type: String, default: null },
    riderLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      updatedAt: { type: Date, default: null },
    },
    items: {
      type: [orderItemSchema],
      validate: [(arr) => arr.length > 0, 'Order must contain at least one item'],
    },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.PLACED,
      index: true,
    },
    timeline: [
      {
        status: { type: String, required: true },
        title: { type: String, required: true },
        subtitle: { type: String, default: '' },
        actorRole: { type: String, default: 'system' },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    otpCode: { type: String, required: true },
    subtotal: { type: Number, required: true },
    deliveryFee: { type: Number, default: 120 },
    serviceFee: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    promoCode: { type: String, default: null },
    platformCommission: { type: Number, default: 0 },
    riderBasePay: { type: Number, default: 120 },
    riderSurgeBonus: { type: Number, default: 0 },
    riderTip: { type: Number, default: 0 },
    total: { type: Number, required: true },
    weightKg: { type: Number, default: 2.0 },
    paymentMethod: {
      type: String,
      enum: Object.values(PAYMENT_METHODS),
      default: PAYMENT_METHODS.COD,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(PAYMENT_STATUS),
      default: PAYMENT_STATUS.PENDING,
    },
    receipt: {
      receiptNumber: { type: String, default: '' },
      cashierName: { type: String, default: '' },
      imageUrl: { type: String, default: '' },
      registerAmount: { type: Number, default: null },
      appBilledAmount: { type: Number, default: null },
      auditStatus: {
        type: String,
        enum: ['none', 'pending', 'approved', 'flagged'],
        default: 'none',
      },
      auditedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      auditedAt: { type: Date, default: null },
      generatedAt: { type: Date, default: null },
    },
    riderOffers: [
      {
        riderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        riderName: { type: String, required: true },
        offeredPayout: { type: Number, required: true },
        status: {
          type: String,
          enum: ['pending', 'accepted', 'rejected'],
          default: 'pending',
        },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    rejectedByRiderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    deliveryConfirmedByCustomer: { type: Boolean, default: false },
    deliveredAt: { type: Date, default: null },
    cancellation: {
      reason: { type: String, default: '' },
      comment: { type: String, default: '' },
      cancelledByRole: { type: String, default: '' },
      cancelledAt: { type: Date, default: null },
    },
    returnRequest: {
      itemIds: [{ type: mongoose.Schema.Types.ObjectId }],
      reason: { type: String, default: '' },
      refundMethod: { type: String, default: '' },
      notes: { type: String, default: '' },
      photoUrls: [{ type: String }],
      status: {
        type: String,
        enum: ['none', 'pending', 'approved', 'rejected', 'refunded'],
        default: 'none',
      },
      requestedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
