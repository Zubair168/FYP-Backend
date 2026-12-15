const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Store',
      required: true,
      index: true,
    },
    storeSlug: {
      type: String,
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    nameLower: {
      type: String,
      lowercase: true,
      index: true,
    },
    brand: {
      type: String,
      default: 'Local Brand',
    },
    category: {
      type: String,
      required: true,
      index: true,
    },
    subcategory: {
      type: String,
      default: 'All',
    },
    imageUrl: {
      type: String,
      default: '',
    },
    images: {
      type: [String],
      default: [],
    },
    description: {
      type: String,
      default: '',
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    originalPrice: {
      type: Number,
      default: null,
    },
    unit: {
      type: String,
      required: true,
      default: '1 unit',
    },
    barcode: {
      type: String,
      trim: true,
      index: true,
      default: '',
    },
    shelfLocation: {
      type: String,
      default: 'Main Grocery Aisle',
    },
    isAvailable: {
      type: Boolean,
      default: true,
      index: true,
    },
    stock: {
      type: Number,
      default: 50,
      min: 0,
    },
    rating: {
      type: Number,
      default: 4.8,
      min: 0,
      max: 5,
    },
    reviewCount: {
      type: Number,
      default: 0,
    },
    specifications: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

productSchema.virtual('hasDiscount').get(function () {
  return this.originalPrice != null && this.originalPrice > this.price;
});

productSchema.virtual('discountPercent').get(function () {
  if (!this.hasDiscount || !this.originalPrice || this.originalPrice <= 0) return 0;
  return Math.round(((this.originalPrice - this.price) / this.originalPrice) * 100);
});

productSchema.pre('save', function (next) {
  if (this.name) {
    this.nameLower = this.name.toLowerCase();
  }
  if ((!this.images || this.images.length === 0) && this.imageUrl) {
    this.images = [this.imageUrl];
  }
  next();
});

module.exports = mongoose.model('Product', productSchema);
