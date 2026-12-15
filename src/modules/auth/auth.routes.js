const express = require('express');
const controller = require('./auth.controller');
const validate = require('../../middleware/validate');
const { protect, optionalAuth } = require('../../middleware/auth');
const { authLimiter } = require('../../middleware/rateLimiter');
const { uploadImage } = require('../../middleware/upload');
const {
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
} = require('./auth.validator');

const authRouter = express.Router();
const usersRouter = express.Router();

// Auth endpoints
authRouter.post('/register', authLimiter, optionalAuth, validate({ body: registerSchema }), controller.register);
authRouter.post('/login', authLimiter, validate({ body: loginSchema }), controller.login);
authRouter.post('/refresh', validate({ body: refreshSchema }), controller.refreshToken);
authRouter.post('/logout', protect, controller.logout);
authRouter.post('/forgot-password', authLimiter, validate({ body: forgotPasswordSchema }), controller.forgotPassword);
authRouter.post('/verify-otp', authLimiter, validate({ body: verifyOtpSchema }), controller.verifyOtp);
authRouter.post('/reset-password', authLimiter, validate({ body: resetPasswordSchema }), controller.resetPassword);
authRouter.get('/me', protect, controller.getMe);

// User Profile & Preferences endpoints
usersRouter.get('/me', protect, controller.getMe);
usersRouter.patch(
  '/me',
  protect,
  uploadImage.single('avatar'),
  validate({ body: updateProfileSchema }),
  controller.updateMe
);
usersRouter.patch(
  '/me/change-password',
  protect,
  validate({ body: changePasswordSchema }),
  controller.changePassword
);
usersRouter.patch(
  '/me/preferences',
  protect,
  validate({ body: updatePreferencesSchema }),
  controller.updatePreferences
);
usersRouter.put(
  '/me/fcm-token',
  protect,
  validate({ body: fcmTokenSchema }),
  controller.saveFcmToken
);
usersRouter.get('/me/dashboard', protect, controller.getCustomerDashboard);

module.exports = { authRouter, usersRouter };
