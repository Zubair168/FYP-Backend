const { z } = require('zod');
const { SUBSTITUTION_PREFERENCES } = require('../../constants/enums');

const optionalPhoneField = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine(
    (val) => {
      if (!val) return true;
      const digits = val.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15 && /^[\d+\-\s()]{10,20}$/.test(val);
    },
    { message: 'Please enter a valid phone number (10 to 15 digits)' }
  );

const strongPasswordField = z
  .string()
  .min(6, 'Password must be at least 6 characters')
  .max(72, 'Password cannot exceed 72 characters')
  .regex(/[A-Za-z]/, 'Password must include at least one letter')
  .regex(/\d/, 'Password must include at least one number');

const registerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(60, 'Full name cannot exceed 60 characters')
    .regex(/[A-Za-z]/, 'Full name must contain letters'),
  email: z.string().trim().toLowerCase().email('Please provide a valid email address'),
  phone: optionalPhoneField,
  password: strongPasswordField,
  role: z.string().optional().default('customer'),
  adminInviteCode: z.string().optional(),
  storeName: z.string().trim().optional(),
  storeAddress: z.string().trim().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
  deviceInfo: z.string().trim().optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required'),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'OTP must be a valid 4-digit code'),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required'),
  resetToken: z.string().min(1, 'Reset token is required'),
  newPassword: strongPasswordField,
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(60).optional(),
  email: z.string().trim().toLowerCase().email('Please provide a valid email address').optional(),
  phone: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => {
        if (!val) return true;
        const digits = val.replace(/\D/g, '');
        return digits.length >= 10 && digits.length <= 15 && /^[\d+\-\s()]{10,20}$/.test(val);
      },
      { message: 'Please enter a valid phone number (10 to 15 digits)' }
    ),
  gender: z.enum(['Male', 'Female', 'Other', 'Prefer not to say', '']).optional(),
  birthday: z.string().trim().optional(),
  photoUrl: z.string().trim().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: strongPasswordField,
});

const updatePreferencesSchema = z.object({
  substitutionPreference: z.enum(SUBSTITUTION_PREFERENCES).optional(),
  preferredDeliverySlot: z.string().trim().optional(),
  requireHandoverOtp: z.boolean().optional(),
  languageCode: z.string().trim().optional(),
  themeMode: z.enum(['light', 'dark']).optional(),
  orderUpdates: z.boolean().optional(),
  chatAlerts: z.boolean().optional(),
  promotionalDeals: z.boolean().optional(),
});

const fcmTokenSchema = z.object({
  fcmToken: z.string().trim().min(5, 'Valid FCM token is required'),
});

module.exports = {
  registerSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  verifyOtpSchema,
  resetPasswordSchema,
  updateProfileSchema,
  changePasswordSchema,
  updatePreferencesSchema,
  fcmTokenSchema,
};
