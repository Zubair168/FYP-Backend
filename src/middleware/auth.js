const jwt = require('jsonwebtoken');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { ROLES, USER_STATUS, KYC_STATUS, normalizeRole } = require('../constants/enums');
const User = require('../models/User');
const Session = require('../models/Session');

async function resolveUserFromToken(token) {
  const decoded = jwt.verify(token, env.jwt.accessSecret);
  const user = await User.findById(decoded.sub);
  if (!user) {
    throw new AppError('User account no longer exists', 401, 'UNAUTHORIZED');
  }
  if (user.status === USER_STATUS.SUSPENDED) {
    throw new AppError(
      'Your account has been suspended. Please contact support.',
      403,
      'ACCOUNT_SUSPENDED'
    );
  }

  if (decoded.sid) {
    const session = await Session.findById(decoded.sid);
    if (!session || session.revokedAt) {
      throw new AppError('Session has been revoked or expired', 401, 'SESSION_REVOKED');
    }
    session.lastActiveAt = new Date();
    await session.save().catch(() => {});
  }

  return { user, sessionId: decoded.sid || null };
}

const protect = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new AppError('Authentication token is required', 401, 'UNAUTHORIZED');
  }

  const token = authHeader.slice(7).trim();
  const { user, sessionId } = await resolveUserFromToken(token);
  req.user = user;
  req.sessionId = sessionId;
  next();
});

const optionalAuth = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return next();
  }
  try {
    const token = authHeader.slice(7).trim();
    const { user, sessionId } = await resolveUserFromToken(token);
    req.user = user;
    req.sessionId = sessionId;
  } catch (_) {
    // Ignore invalid optional auth header
  }
  return next();
});

function authorize(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map(normalizeRole);
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    if (!normalizedAllowed.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Required role: ${normalizedAllowed.join(' or ')}`,
          403,
          'FORBIDDEN'
        )
      );
    }
    return next();
  };
}

function requireApprovedRider(req, res, next) {
  if (!req.user || req.user.role !== ROLES.RIDER) {
    return next(new AppError('Rider access required', 403, 'FORBIDDEN'));
  }
  if (req.user.kycStatus !== KYC_STATUS.APPROVED) {
    return next(
      new AppError(
        'Your Rider KYC is pending Admin approval before you can accept orders.',
        403,
        'KYC_NOT_APPROVED'
      )
    );
  }
  return next();
}

module.exports = {
  protect,
  optionalAuth,
  authorize,
  requireApprovedRider,
};
