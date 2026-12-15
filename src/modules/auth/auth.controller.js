const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { generateNumericOtp, hashToken } = require('../../utils/otp');
const { logAudit } = require('../../utils/auditLogger');
const {
  ROLES,
  USER_STATUS,
  KYC_STATUS,
  ACTIVE_ORDER_STATUSES,
  ORDER_STATUS,
  normalizeRole,
} = require('../../constants/enums');
const User = require('../../models/User');
const Store = require('../../models/Store');
const Session = require('../../models/Session');
const OtpToken = require('../../models/OtpToken');
const Order = require('../../models/Order');
const Wishlist = require('../../models/Wishlist');
const Notification = require('../../models/Notification');
const { uploadImageBuffer } = require('../../config/cloudinary');

function signTokens(user, sessionId) {
  const accessToken = jwt.sign(
    { sub: user._id.toString(), role: user.role, sid: sessionId.toString() },
    env.jwt.accessSecret,
    { expiresIn: env.jwt.accessExpiresIn }
  );
  const refreshToken = jwt.sign(
    { sub: user._id.toString(), sid: sessionId.toString(), type: 'refresh' },
    env.jwt.refreshSecret,
    { expiresIn: env.jwt.refreshExpiresIn }
  );
  return { accessToken, refreshToken };
}

async function createAuthSession(user, req, deviceInfo) {
  const rawRefreshPlaceholder = crypto.randomBytes(24).toString('hex');
  const session = await Session.create({
    userId: user._id,
    role: user.role,
    deviceInfo: deviceInfo || req.headers['user-agent'] || 'Flutter Client',
    ipAddress: req.ip || '127.0.0.1',
    refreshTokenHash: hashToken(rawRefreshPlaceholder),
    isOnline: true,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });

  const { accessToken, refreshToken } = signTokens(user, session._id);
  session.refreshTokenHash = hashToken(refreshToken);
  await session.save();
  return { accessToken, refreshToken, session };
}

async function findUserByPhone(phone, excludeUserId = null) {
  const normPhone = User.normalizePhone(phone);
  if (!normPhone) return null;

  const tail = normPhone.slice(-7);
  const candidates = await User.find({
    ...(excludeUserId ? { _id: { $ne: excludeUserId } } : {}),
    $or: [
      { normalizedPhone: normPhone },
      { phone: phone.trim() },
      { phone: { $regex: `${tail.split('').join('[^\\d]*')}$` } },
    ],
  })
    .select('_id phone normalizedPhone')
    .limit(10)
    .lean();

  return candidates.find((u) => User.normalizePhone(u.phone || u.normalizedPhone) === normPhone) || null;
}

exports.register = asyncHandler(async (req, res) => {
  if (req.user) {
    throw new AppError(
      'You are already signed up and logged in. Please sign out before registering a new account.',
      409,
      'ALREADY_SIGNED_UP'
    );
  }

  const {
    displayName,
    email,
    phone,
    password,
    role: rawRole,
    adminInviteCode,
    storeName,
    storeAddress,
  } = req.body;

  const role = normalizeRole(rawRole);
  if (!Object.values(ROLES).includes(role)) {
    throw new AppError('Invalid role specified', 400, 'INVALID_ROLE');
  }

  if (role === ROLES.ADMIN && adminInviteCode !== env.adminInviteCode) {
    throw new AppError(
      'Valid adminInviteCode is required to register an Admin account',
      403,
      'ADMIN_INVITE_REQUIRED'
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new AppError(
      'You have already signed up with this email address. Please sign in instead.',
      409,
      'EMAIL_EXISTS'
    );
  }

  if (phone && phone.trim().length > 0 && User.normalizePhone(phone)) {
    const existingPhone = await findUserByPhone(phone);
    if (existingPhone) {
      throw new AppError(
        'You have already signed up with this phone number. Please sign in instead.',
        409,
        'PHONE_EXISTS'
      );
    }
  }

  const passwordHash = await User.hashPassword(password);
  const initialKyc =
    role === ROLES.RIDER || role === ROLES.SHOPKEEPER
      ? KYC_STATUS.PENDING_REVIEW
      : KYC_STATUS.APPROVED;

  const user = await User.create({
    displayName,
    email: normalizedEmail,
    phone: (phone || '').trim(),
    normalizedPhone: User.normalizePhone(phone || ''),
    passwordHash,
    role,
    isSuperAdmin: role === ROLES.ADMIN,
    kycStatus: initialKyc,
    ...(role === ROLES.RIDER
      ? {
          riderProfile: {
            riderCode: `SHP-${Math.floor(100 + Math.random() * 900)}`,
            appliedDate: new Date(),
          },
        }
      : {}),
  });

  if (role === ROLES.SHOPKEEPER && storeName) {
    const store = await Store.create({
      slug: `store_${Date.now()}`,
      storeCode: `MRT-${Math.floor(400 + Math.random() * 599)}`,
      name: storeName,
      ownerId: user._id,
      managerName: displayName,
      phone,
      address: storeAddress || 'Lahore, Pakistan',
      latitude: 31.5204,
      longitude: 74.3587,
      isOpen: false,
      kycStatus: KYC_STATUS.PENDING_REVIEW,
      appliedDate: new Date(),
    });
    user.storeId = store._id;
    await user.save();
  }

  const { accessToken, refreshToken } = await createAuthSession(user, req);

  await logAudit({
    actorId: user._id,
    actorName: user.displayName,
    actorRole: user.role,
    event: `New ${user.role} account registered (${user.email})`,
    category: 'Security',
    ipAddress: req.ip,
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Account registered successfully',
    data: {
      user: user.toJSON(),
      accessToken,
      refreshToken,
    },
  });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password, deviceInfo } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');

  if (!user || !(await user.comparePassword(password))) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  if (user.status === USER_STATUS.SUSPENDED) {
    throw new AppError(
      'This account has been suspended by an administrator',
      403,
      'ACCOUNT_SUSPENDED'
    );
  }

  const { accessToken, refreshToken } = await createAuthSession(user, req, deviceInfo);

  await logAudit({
    actorId: user._id,
    actorName: user.displayName,
    actorRole: user.role,
    event: `${user.role.toUpperCase()} logged in (${user.email})`,
    category: 'Security',
    ipAddress: req.ip,
  });

  return sendSuccess(res, {
    message: `Logged in as ${user.role.toUpperCase()}`,
    data: {
      user: user.toJSON(),
      accessToken,
      refreshToken,
    },
  });
});

exports.refreshToken = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  let decoded;
  try {
    decoded = jwt.verify(refreshToken, env.jwt.refreshSecret);
  } catch (_) {
    throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
  }

  const session = await Session.findById(decoded.sid).select('+refreshTokenHash');
  if (!session || session.revokedAt || session.refreshTokenHash !== hashToken(refreshToken)) {
    throw new AppError('Refresh session is no longer valid', 401, 'SESSION_REVOKED');
  }

  const user = await User.findById(decoded.sub);
  if (!user || user.status === USER_STATUS.SUSPENDED) {
    throw new AppError('Account unavailable', 403, 'ACCOUNT_UNAVAILABLE');
  }

  const tokens = signTokens(user, session._id);
  session.refreshTokenHash = hashToken(tokens.refreshToken);
  session.lastActiveAt = new Date();
  await session.save();

  return sendSuccess(res, {
    message: 'Token refreshed',
    data: tokens,
  });
});

exports.logout = asyncHandler(async (req, res) => {
  if (req.sessionId) {
    await Session.findByIdAndUpdate(req.sessionId, {
      isOnline: false,
      revokedAt: new Date(),
    });
  }
  return sendSuccess(res, { message: 'Logged out successfully' });
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    // Return uniform response to prevent user enumeration
    return sendSuccess(res, {
      message: 'If that email is registered, a 4-digit OTP code has been sent.',
    });
  }

  await OtpToken.deleteMany({ email: user.email, usedAt: null });
  const otp = generateNumericOtp(4);
  await OtpToken.create({
    email: user.email,
    userId: user._id,
    otpHash: hashToken(otp),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });

  // In development/test environments, include devOtp so Swagger/Postman/tests can verify end-to-end
  return sendSuccess(res, {
    message: 'If that email is registered, a 4-digit OTP code has been sent.',
    data: env.isProd ? undefined : { devOtp: otp },
  });
});

exports.verifyOtp = asyncHandler(async (req, res) => {
  const { email, otp } = req.body;
  const record = await OtpToken.findOne({
    email: email.toLowerCase(),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!record || record.otpHash !== hashToken(otp)) {
    throw new AppError('Invalid or expired 4-digit OTP code', 400, 'INVALID_OTP');
  }

  const resetToken = crypto.randomBytes(24).toString('hex');
  record.verifiedAt = new Date();
  record.resetTokenHash = hashToken(resetToken);
  await record.save();

  return sendSuccess(res, {
    message: 'OTP verified successfully',
    data: { resetToken },
  });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const { email, resetToken, newPassword } = req.body;
  const record = await OtpToken.findOne({
    email: email.toLowerCase(),
    usedAt: null,
    verifiedAt: { $ne: null },
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!record || record.resetTokenHash !== hashToken(resetToken)) {
    throw new AppError('Invalid or expired reset token', 400, 'INVALID_RESET_TOKEN');
  }

  const user = await User.findById(record.userId).select('+passwordHash');
  if (!user) {
    throw new AppError('Account not found', 404, 'NOT_FOUND');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  await user.save();

  record.usedAt = new Date();
  await record.save();

  await Session.updateMany(
    { userId: user._id, revokedAt: null },
    { isOnline: false, revokedAt: new Date() }
  );

  return sendSuccess(res, {
    message: 'Your password has been reset successfully. You can now log in.',
  });
});

exports.getMe = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).populate('storeId', 'name slug isOpen rating address');
  return sendSuccess(res, {
    message: 'Profile retrieved',
    data: { user },
  });
});

exports.updateMe = asyncHandler(async (req, res) => {
  const allowedFields = ['displayName', 'email', 'phone', 'gender', 'birthday', 'photoUrl'];
  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  if (req.file) {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      folder: 'avatars',
      baseUrl,
    });
    updates.photoUrl = uploaded.url;
  }

  if (updates.email && updates.email.toLowerCase() !== req.user.email) {
    const exists = await User.findOne({
      email: updates.email.toLowerCase(),
      _id: { $ne: req.user._id },
    });
    if (exists) {
      throw new AppError('Email is already in use', 409, 'EMAIL_EXISTS');
    }
    updates.email = updates.email.toLowerCase();
  }

  if (updates.phone !== undefined) {
    updates.phone = updates.phone.trim();
    updates.normalizedPhone = User.normalizePhone(updates.phone);
    if (updates.normalizedPhone) {
      const existingPhone = await findUserByPhone(updates.phone, req.user._id);
      if (existingPhone) {
        throw new AppError('Phone number is already registered to another account', 409, 'PHONE_EXISTS');
      }
    }
  }

  const updated = await User.findByIdAndUpdate(req.user._id, updates, {
    new: true,
    runValidators: true,
  });

  return sendSuccess(res, {
    message: 'Profile updated successfully',
    data: { user: updated },
  });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash');

  if (!(await user.comparePassword(currentPassword))) {
    throw new AppError('Current password is incorrect', 400, 'WRONG_PASSWORD');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  await user.save();

  return sendSuccess(res, { message: 'Password updated successfully' });
});

exports.updatePreferences = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  user.preferences = {
    ...(user.preferences ? user.preferences.toObject() : {}),
    ...req.body,
  };
  await user.save();

  return sendSuccess(res, {
    message: 'Preferences updated successfully',
    data: { preferences: user.preferences },
  });
});

exports.saveFcmToken = asyncHandler(async (req, res) => {
  const { fcmToken } = req.body;
  await User.findByIdAndUpdate(req.user._id, {
    $addToSet: { fcmTokens: fcmToken },
  });
  return sendSuccess(res, { message: 'FCM token registered' });
});

exports.getCustomerDashboard = asyncHandler(async (req, res) => {
  const [activeOrders, completedCount, wishlist, unreadNotifications] = await Promise.all([
    Order.find({
      customerId: req.user._id,
      status: { $in: ACTIVE_ORDER_STATUSES },
    })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    Order.countDocuments({
      customerId: req.user._id,
      status: ORDER_STATUS.DELIVERED,
    }),
    Wishlist.findOne({ userId: req.user._id }).lean(),
    Notification.countDocuments({ userId: req.user._id, isRead: false }),
  ]);

  return sendSuccess(res, {
    message: 'Customer dashboard summary',
    data: {
      user: req.user,
      stats: {
        activeOrdersCount: activeOrders.length,
        completedOrdersCount: completedCount,
        savedItemsCount: wishlist?.products?.length || 0,
        unreadNotificationsCount: unreadNotifications,
      },
      activeOrders,
    },
  });
});
