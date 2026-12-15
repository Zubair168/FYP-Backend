const mongoose = require('mongoose');
const { KYC_STATUS } = require('../constants/enums');

const storeSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    storeCode: {
      type: String,
      default: '',
    },
    name: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    managerName: { type: String, default: '' },
    phone: { type: String, default: '' },
    ntnNumber: { type: String, default: '' },
    strnNumber: { type: String, default: '32-77-8761-002-19' },
    raastId: { type: String, default: '' },
    logoUrl: { type: String, default: '' },
    coverUrl: { type: String, default: '' },
    address: { type: String, required: true, trim: true },
    city: { type: String, default: 'Lahore' },
    rating: { type: Number, default: 4.7 },
    reviewCount: { type: Number, default: 0 },
    followerIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    deliveryTime: { type: String, default: '20-30 min' },
    deliveryFee: { type: Number, default: 120 },
    deliveryRadiusKm: { type: Number, default: 5.0 },
    isOpen: { type: Boolean, default: true, index: true },
    openingHours: { type: String, default: '8:00 AM - 11:30 PM' },
    storeType: {
      type: String,
      enum: ['Retail', 'Wholesale', 'Fresh', 'Meat', 'Hypermarket'],
      default: 'Retail',
    },
    categories: {
      type: [String],
      default: [],
    },
    categoryLayout: [
      {
        _id: false,
        name: { type: String, required: true },
        count: { type: Number, default: 0 },
        subcategories: { type: [String], default: [] },
      },
    ],
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    commissionRate: { type: Number, default: 5.0 },
    kycStatus: {
      type: String,
      enum: Object.values(KYC_STATUS),
      default: KYC_STATUS.APPROVED,
    },
    kycDocs: {
      ntnCertificateUrl: { type: String, default: '' },
      foodLicenseUrl: { type: String, default: '' },
      tradeLicenseUrl: { type: String, default: '' },
      utilityBillUrl: { type: String, default: '' },
    },
    appliedDate: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Store', storeSchema);
