const mongoose = require('mongoose');

const feedbackSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, default: '' },
    rating: { type: Number, min: 1, max: 5, required: true },
    comment: { type: String, default: '' },
    appVersion: { type: String, default: '2.0' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Feedback', feedbackSchema);
