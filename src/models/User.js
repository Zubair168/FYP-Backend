const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const {
  ROLES,
  USER_STATUS,
  KYC_STATUS,
  SUBSTITUTION_PREFERENCES,
} = require('../constants/enums');

const userSchema = new mongoose.Schema(
  {
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    normalizedPhone: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.CUSTOMER,
      index: true,
    },
    isSuperAdmin: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: Object.values(USER_STATUS),
      default: USER_STATUS.ACTIVE,
      index: true,
    },
    gender: {
      type: String,
      enum: ['Male', 'Female', 'Other', 'Prefer not to say', ''],
      default: '',
    },
    birthday: {
      type: String,
      default: '',
    },
    photoUrl: {
      type: String,
      default: '',
    },
    loyaltyTier: {
      type: String,
      default: 'Gold VIP Member',
    },
    fcmTokens: {
      type: [String],
      default: [],
    },
    preferences: {
      substitutionPreference: {
        type: String,
        enum: SUBSTITUTION_PREFERENCES,
        default: SUBSTITUTION_PREFERENCES[0],
      },
      preferredDeliverySlot: {
        type: String,
        default: 'Instant Express (25-35 mins)',
      },
      requireHandoverOtp: {
        type: Boolean,
        default: true,
      },
      languageCode: {
        type: String,
        default: 'en-US',
      },
      themeMode: {
        type: String,
        enum: ['light', 'dark'],
        default: 'light',
      },
      orderUpdates: {
        type: Boolean,
        default: true,
      },
      chatAlerts: {
        type: Boolean,
        default: true,
      },
      promotionalDeals: {
        type: Boolean,
        default: false,
      },
    },
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Store',
      default: null,
    },
    kycStatus: {
      type: String,
      enum: Object.values(KYC_STATUS),
      default: KYC_STATUS.APPROVED,
    },
    riderProfile: {
      riderCode: { type: String, default: '' },
      cnic: { type: String, default: '' },
      address: { type: String, default: '' },
      vehicleType: { type: String, default: 'Motorcycle (70cc / 125cc)' },
      vehicleNumber: { type: String, default: '' },
      licenseNumber: { type: String, default: '' },
      guarantorName: { type: String, default: '' },
      guarantorPhone: { type: String, default: '' },
      agreedToCashLimit: { type: Boolean, default: false },
      kycDocs: {
        cnicFrontUrl: { type: String, default: '' },
        cnicBackUrl: { type: String, default: '' },
        licenseUrl: { type: String, default: '' },
        bikeRegUrl: { type: String, default: '' },
        guarantorAffidavitUrl: { type: String, default: '' },
      },
      appliedDate: { type: Date, default: null },
      isOnline: { type: Boolean, default: false },
      currentLocation: {
        lat: { type: Number, default: 31.5204 },
        lng: { type: Number, default: 74.3587 },
        updatedAt: { type: Date, default: null },
      },
      rating: { type: Number, default: 4.9 },
      completedDeliveries: { type: Number, default: 0 },
      collectedCash: { type: Number, default: 0 },
      maxCashLimit: { type: Number, default: 5000 },
      isCashFrozen: { type: Boolean, default: false },
      pendingPayoutBalance: { type: Number, default: 0 },
      totalEarnings: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

function normalizePhoneDigits(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length >= 13) {
    return `92${digits.slice(4)}`;
  }
  if (digits.startsWith('03') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

userSchema.pre('save', function (next) {
  this.normalizedPhone = normalizePhoneDigits(this.phone || '');
  next();
});

userSchema.statics.normalizePhone = normalizePhoneDigits;

userSchema.methods.comparePassword = async function (candidate) {
  return bcrypt.compare(candidate, this.passwordHash);
};

userSchema.statics.hashPassword = async function (plain) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(plain, salt);
};

module.exports = mongoose.model('User', userSchema);
