const mongoose = require('mongoose');

const addressSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    label: {
      type: String,
      enum: ['Home', 'Office', 'Work / Office', 'Other'],
      default: 'Home',
    },
    firstName: { type: String, trim: true, default: '' },
    lastName: { type: String, trim: true, default: '' },
    contactName: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    company: { type: String, trim: true, default: '' },
    streetLine1: { type: String, trim: true, default: '' },
    streetLine2: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: 'Lahore' },
    state: { type: String, trim: true, default: 'Punjab' },
    postalCode: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: 'Pakistan' },
    fullAddress: { type: String, required: true, trim: true },
    latitude: { type: Number, default: 31.4705 },
    longitude: { type: Number, default: 74.4098 },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Address', addressSchema);
