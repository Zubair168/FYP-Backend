const mongoose = require('mongoose');

const cmsBannerSchema = new mongoose.Schema(
  {
    slug: { type: String, unique: true, sparse: true },
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, required: true, trim: true },
    imageUrl: {
      type: String,
      default:
        'https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&q=80',
    },
    tag: { type: String, default: 'SPECIAL OFFER', uppercase: true, trim: true },
    targetType: {
      type: String,
      enum: ['category', 'store', 'coupon', 'all_stores', 'general'],
      default: 'category',
    },
    targetValue: { type: String, default: 'Vegetables & Fruits' },
    isActive: { type: Boolean, default: true, index: true },
    priority: { type: Number, default: 5 },
    clicksCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CmsBanner', cmsBannerSchema);
