const mongoose = require('mongoose');

const paymentCardSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    cardholderName: { type: String, required: true, trim: true },
    brand: {
      type: String,
      enum: ['Visa', 'Mastercard', 'PayPak', 'Other'],
      default: 'Visa',
    },
    last4: { type: String, required: true, minlength: 4, maxlength: 4 },
    expiryMonth: { type: String, required: true },
    expiryYear: { type: String, required: true },
    token: { type: String, required: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PaymentCard', paymentCardSchema);
