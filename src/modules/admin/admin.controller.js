const mongoose = require('mongoose');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { logAudit } = require('../../utils/auditLogger');
const { dispatchNotification } = require('../../utils/notificationDispatcher');
const { idOrFieldQuery } = require('../../utils/objectId');
const {
  ROLES,
  USER_STATUS,
  KYC_STATUS,
  ORDER_STATUS,
  ACTIVE_ORDER_STATUSES,
  PAYMENT_METHODS,
} = require('../../constants/enums');
const User = require('../../models/User');
const Session = require('../../models/Session');
const Store = require('../../models/Store');
const Product = require('../../models/Product');
const Order = require('../../models/Order');
const Voucher = require('../../models/Voucher');
const CmsBanner = require('../../models/CmsBanner');
const PlatformConfig = require('../../models/PlatformConfig');
const BroadcastCampaign = require('../../models/BroadcastCampaign');
const Review = require('../../models/Review');
const AuditLog = require('../../models/AuditLog');
const RiderPayout = require('../../models/RiderPayout');
const Notification = require('../../models/Notification');

exports.getDashboard = asyncHandler(async (req, res) => {
  const [
    totalUsers,
    totalOrders,
    activeOrdersCount,
    deliveredOrders,
    totalMartsCount,
    activeMartsCount,
    onlineSessionsCount,
    onlineRidersCount,
    totalRidersCount,
    pendingApprovalsRiders,
    pendingApprovalsStores,
  ] = await Promise.all([
    User.countDocuments(),
    Order.countDocuments(),
    Order.countDocuments({ status: { $in: ACTIVE_ORDER_STATUSES } }),
    Order.find({ status: ORDER_STATUS.DELIVERED }).lean(),
    Store.countDocuments(),
    Store.countDocuments({ isOpen: true, kycStatus: KYC_STATUS.APPROVED }),
    Session.countDocuments({ isOnline: true, revokedAt: null }),
    User.countDocuments({ role: ROLES.RIDER, 'riderProfile.isOnline': true }),
    User.countDocuments({ role: ROLES.RIDER }),
    User.countDocuments({ role: ROLES.RIDER, kycStatus: KYC_STATUS.PENDING_REVIEW }),
    Store.countDocuments({ kycStatus: KYC_STATUS.PENDING_REVIEW }),
  ]);

  const totalRevenue = deliveredOrders.reduce((s, o) => s + (o.total || 0), 0);
  const totalCommission = deliveredOrders.reduce(
    (s, o) => s + (o.platformCommission || 0),
    0
  );
  const codTotal = deliveredOrders
    .filter((o) => o.paymentMethod === PAYMENT_METHODS.COD)
    .reduce((s, o) => s + (o.total || 0), 0);
  const raastTotal = deliveredOrders
    .filter((o) => o.paymentMethod === PAYMENT_METHODS.RAAST)
    .reduce((s, o) => s + (o.total || 0), 0);

  return sendSuccess(res, {
    message: 'Admin control center dashboard retrieved',
    data: {
      kpis: {
        totalRevenue,
        settledOrdersCount: deliveredOrders.length,
        completedOrdersCount: deliveredOrders.length,
        totalCommission,
        platformCommission: totalCommission,
        totalMartsCount,
        activeMartsCount,
        totalUsers,
        activeRidersCount: onlineRidersCount,
        totalRidersCount,
        activeShoppersCount: onlineRidersCount,
        onlineNowCount: onlineSessionsCount,
        onlineSessionsCount,
        totalOrders,
        activeOrdersCount,
        pendingApprovalsCount: pendingApprovalsRiders + pendingApprovalsStores,
      },
      ledger: {
        totalStoreDeliveries: deliveredOrders.length,
        codCashCollected: codTotal,
        raastDigitalPayments: raastTotal,
        storeCommissionsSettled: totalCommission,
      },
      settledOrders: deliveredOrders.slice(0, 20),
    },
  });
});

// ── Users & Sessions ──
exports.getUsers = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.role) filter.role = req.query.role;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.q) {
    filter.$or = [
      { displayName: new RegExp(req.query.q, 'i') },
      { email: new RegExp(req.query.q, 'i') },
    ];
  }
  const users = await User.find(filter).sort({ createdAt: -1 });
  return sendSuccess(res, {
    message: 'Users retrieved',
    data: { users },
  });
});

exports.updateUserStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const user = await User.findById(req.params.id);
  if (!user) {
    throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  }
  if (user.isSuperAdmin && status === USER_STATUS.SUSPENDED) {
    throw new AppError('Admin accounts cannot be suspended', 403, 'PROTECTED_ADMIN');
  }

  user.status = status;
  await user.save();

  if (status === USER_STATUS.SUSPENDED) {
    await Session.updateMany(
      { userId: user._id, revokedAt: null },
      { isOnline: false, revokedAt: new Date() }
    );
  }

  await logAudit({
    actorId: req.user._id,
    actorName: req.user.displayName,
    actorRole: req.user.role,
    event: `${status === USER_STATUS.SUSPENDED ? 'Suspended' : 'Reactivated'} user ${user.displayName} (${user.email})`,
    category: 'Security',
  });

  return sendSuccess(res, {
    message: `User ${status === USER_STATUS.SUSPENDED ? 'suspended' : 'reactivated'}`,
    data: { user },
  });
});

exports.getActiveSessions = asyncHandler(async (req, res) => {
  const filter = { revokedAt: null };
  if (req.query.onlineOnly === 'true') {
    filter.isOnline = true;
  }
  const sessions = await Session.find(filter)
    .populate('userId', 'displayName email role')
    .sort({ lastActiveAt: -1 });

  return sendSuccess(res, {
    message: 'Sessions retrieved',
    data: { sessions },
  });
});

exports.revokeSession = asyncHandler(async (req, res) => {
  const session = await Session.findByIdAndUpdate(
    req.params.id,
    { isOnline: false, revokedAt: new Date() },
    { new: true }
  );
  if (!session) {
    throw new AppError('Session not found', 404, 'SESSION_NOT_FOUND');
  }

  await logAudit({
    actorId: req.user._id,
    actorName: req.user.displayName,
    actorRole: req.user.role,
    event: `Revoked active login session ${session._id}`,
    category: 'Security',
  });

  return sendSuccess(res, {
    message: 'Session revoked and terminated',
    data: { session },
  });
});

// ── KYC Approvals ──
exports.getApprovals = asyncHandler(async (req, res) => {
  const [riders, stores] = await Promise.all([
    User.find({ role: ROLES.RIDER }).sort({ createdAt: -1 }),
    Store.find().sort({ createdAt: -1 }),
  ]);

  return sendSuccess(res, {
    message: 'KYC & registration approvals retrieved',
    data: { riders, stores },
  });
});

exports.getApprovalDossier = asyncHandler(async (req, res) => {
  const { type, id } = req.params;
  if (type === 'rider') {
    const rider = await User.findOne({ _id: id, role: ROLES.RIDER });
    if (!rider) throw new AppError('Rider not found', 404, 'NOT_FOUND');
    return sendSuccess(res, { message: 'Rider KYC dossier', data: { applicant: rider, type } });
  }
  if (type === 'store') {
    const store = await Store.findById(id);
    if (!store) throw new AppError('Store not found', 404, 'NOT_FOUND');
    return sendSuccess(res, { message: 'Store KYC dossier', data: { applicant: store, type } });
  }
  throw new AppError('Approval type must be "rider" or "store"', 400, 'INVALID_TYPE');
});

exports.updateApprovalStatus = asyncHandler(async (req, res) => {
  const { type, id } = req.params;
  const { status } = req.body;

  if (![KYC_STATUS.APPROVED, KYC_STATUS.REJECTED, KYC_STATUS.PENDING_REVIEW].includes(status)) {
    throw new AppError('Invalid KYC status', 400, 'INVALID_STATUS');
  }

  if (type === 'rider') {
    const rider = await User.findOne({ _id: id, role: ROLES.RIDER });
    if (!rider) throw new AppError('Rider not found', 404, 'NOT_FOUND');
    rider.kycStatus = status;
    await rider.save();

    await dispatchNotification({
      userId: rider._id,
      title: status === KYC_STATUS.APPROVED ? '✅ Rider KYC Approved!' : '📋 Rider KYC Status Updated',
      body: `Your Rider KYC status is now: ${status.replace(/_/g, ' ').toUpperCase()}`,
      type: 'kyc',
    });

    await logAudit({
      actorId: req.user._id,
      actorName: req.user.displayName,
      actorRole: req.user.role,
      event: `Updated Rider ${rider.displayName} KYC status to ${status}`,
      category: 'KYC Approvals',
    });

    return sendSuccess(res, {
      message: `Rider KYC updated to ${status}`,
      data: { applicant: rider },
    });
  }

  if (type === 'store') {
    const store = await Store.findById(id);
    if (!store) throw new AppError('Store not found', 404, 'NOT_FOUND');
    store.kycStatus = status;
    if (status === KYC_STATUS.APPROVED) {
      store.isOpen = true;
    }
    await store.save();

    if (store.ownerId) {
      await User.findByIdAndUpdate(store.ownerId, { kycStatus: status });
      await dispatchNotification({
        userId: store.ownerId,
        title: status === KYC_STATUS.APPROVED ? '✅ Store Approved!' : '🏪 Store KYC Updated',
        body: `${store.name} KYC status is now ${status.replace(/_/g, ' ').toUpperCase()}`,
        type: 'kyc',
      });
    }

    await logAudit({
      actorId: req.user._id,
      actorName: req.user.displayName,
      actorRole: req.user.role,
      event: `Updated Store ${store.name} KYC status to ${status}`,
      category: 'KYC Approvals',
    });

    return sendSuccess(res, {
      message: `Store KYC updated to ${status}`,
      data: { applicant: store },
    });
  }

  throw new AppError('Approval type must be "rider" or "store"', 400, 'INVALID_TYPE');
});

// ── Stores & Riders ──
exports.getAdminStores = asyncHandler(async (req, res) => {
  const stores = await Store.find().sort({ createdAt: -1 });
  return sendSuccess(res, { message: 'Admin stores retrieved', data: { stores } });
});

exports.getAdminStoreDetails = asyncHandler(async (req, res) => {
  const store = await Store.findOne(idOrFieldQuery(req.params.id, 'slug'));
  if (!store) throw new AppError('Store not found', 404, 'STORE_NOT_FOUND');

  const [catalogCount, inStockCount, delivered] = await Promise.all([
    Product.countDocuments({ storeId: store._id }),
    Product.countDocuments({ storeId: store._id, isAvailable: true }),
    Order.find({ storeId: store._id, status: ORDER_STATUS.DELIVERED }).lean(),
  ]);

  const grossSales = delivered.reduce((s, o) => s + (o.subtotal || 0), 0);
  const platformFee = Math.round((grossSales * (store.commissionRate || 5)) / 100);

  return sendSuccess(res, {
    message: 'Admin store details retrieved',
    data: {
      store,
      metrics: {
        catalogCount,
        inStockPercent: catalogCount ? Math.round((inStockCount / catalogCount) * 100) : 100,
        grossSales,
        platformFee,
        commissionRate: store.commissionRate,
      },
    },
  });
});

exports.toggleAdminStoreStatus = asyncHandler(async (req, res) => {
  const store = await Store.findOne(idOrFieldQuery(req.params.id, 'slug'));
  if (!store) throw new AppError('Store not found', 404, 'STORE_NOT_FOUND');

  store.isOpen = typeof req.body.isOpen === 'boolean' ? req.body.isOpen : !store.isOpen;
  await store.save();

  return sendSuccess(res, {
    message: `${store.name} status updated to ${store.isOpen ? 'OPEN' : 'CLOSED'}`,
    data: { store },
  });
});

exports.getRiderDetails = asyncHandler(async (req, res) => {
  const rider = await User.findOne({ _id: req.params.id, role: ROLES.RIDER });
  if (!rider) throw new AppError('Rider not found', 404, 'RIDER_NOT_FOUND');

  const payouts = await RiderPayout.find({ riderId: rider._id }).sort({ createdAt: -1 }).limit(15);
  return sendSuccess(res, {
    message: 'Admin rider details retrieved',
    data: { rider, payouts },
  });
});

exports.settleRiderPayout = asyncHandler(async (req, res) => {
  const rider = await User.findOne({ _id: req.params.id, role: ROLES.RIDER });
  if (!rider) throw new AppError('Rider not found', 404, 'RIDER_NOT_FOUND');

  const amount = rider.riderProfile?.pendingPayoutBalance || 0;
  if (amount <= 0) {
    throw new AppError('No pending payout balance to settle', 400, 'NO_PENDING_PAYOUT');
  }

  rider.riderProfile.pendingPayoutBalance = 0;
  await rider.save();

  const payout = await RiderPayout.create({
    riderId: rider._id,
    type: 'admin_settlement',
    amount,
    method: 'Admin Weekly Settlement',
    referenceNumber: `STL-${Date.now().toString().slice(-6)}`,
  });

  await logAudit({
    actorId: req.user._id,
    actorName: req.user.displayName,
    actorRole: req.user.role,
    event: `Settled rider payout of Rs. ${amount} for ${rider.displayName}`,
    category: 'Audits & Payouts',
  });

  return sendSuccess(res, {
    message: `Payout of Rs. ${amount} approved & settled!`,
    data: { payout, rider },
  });
});

// ── Orders & Receipt Audits ──
exports.getAdminOrders = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.activeOnly === 'true') {
    filter.status = { $in: ACTIVE_ORDER_STATUSES };
  }
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(100);
  return sendSuccess(res, { message: 'Admin orders retrieved', data: { orders } });
});

exports.getAdminOrderDetails = asyncHandler(async (req, res) => {
  const order = await Order.findOne(idOrFieldQuery(req.params.id, 'orderNumber'));
  if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  return sendSuccess(res, { message: 'Admin order details retrieved', data: { order } });
});

exports.reassignOrderRider = asyncHandler(async (req, res) => {
  const { riderId } = req.body;
  const order = await Order.findOne(idOrFieldQuery(req.params.id, 'orderNumber'));
  if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

  const rider = await User.findOne({ _id: riderId, role: ROLES.RIDER });
  if (!rider) throw new AppError('Target rider not found', 404, 'RIDER_NOT_FOUND');

  order.riderId = rider._id;
  order.riderName = rider.displayName;
  order.riderPhone = rider.phone;
  order.riderVehicle = rider.riderProfile?.vehicleNumber || 'Motorcycle';
  order.timeline.push({
    status: order.status,
    title: 'Rider Reassigned by Admin',
    subtitle: `Assigned to ${rider.displayName}`,
    actorRole: ROLES.ADMIN,
  });
  await order.save();

  await dispatchNotification({
    userId: rider._id,
    title: `📦 Assigned Order #${order.orderNumber}`,
    body: `Admin assigned you to pick up from ${order.storeName}`,
    type: 'order',
    orderId: order._id,
  });

  return sendSuccess(res, {
    message: `Order reassigned to ${rider.displayName}`,
    data: { order },
  });
});

exports.forceDeliverOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne(idOrFieldQuery(req.params.id, 'orderNumber'));
  if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

  order.status = ORDER_STATUS.DELIVERED;
  order.deliveredAt = new Date();
  order.paymentStatus = 'Paid';
  order.timeline.push({
    status: ORDER_STATUS.DELIVERED,
    title: 'Force Delivered (Admin Override)',
    subtitle: `Marked delivered by ${req.user.displayName}`,
    actorRole: ROLES.ADMIN,
  });
  await order.save();

  return sendSuccess(res, {
    message: `Order #${order.orderNumber} forced to Delivered`,
    data: { order },
  });
});

exports.cancelAndRefundOrder = asyncHandler(async (req, res) => {
  const order = await Order.findOne(idOrFieldQuery(req.params.id, 'orderNumber'));
  if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

  order.status = ORDER_STATUS.CANCELLED;
  order.paymentStatus = 'Refunded';
  order.cancellation = {
    reason: req.body.reason || 'Admin override cancellation & refund',
    comment: req.body.comment || '',
    cancelledByRole: ROLES.ADMIN,
    cancelledAt: new Date(),
  };
  order.timeline.push({
    status: ORDER_STATUS.CANCELLED,
    title: 'Cancelled & Refunded by Admin',
    subtitle: order.cancellation.reason,
    actorRole: ROLES.ADMIN,
  });
  await order.save();

  await dispatchNotification({
    userId: order.customerId,
    title: `💸 Order #${order.orderNumber} Cancelled & Refunded`,
    body: `Refund of Rs. ${order.total} initiated by Admin.`,
    type: 'order',
    orderId: order._id,
  });

  return sendSuccess(res, {
    message: `Order #${order.orderNumber} cancelled and refunded`,
    data: { order },
  });
});

exports.getReceiptAudits = asyncHandler(async (req, res) => {
  const orders = await Order.find({
    'receipt.auditStatus': { $in: ['pending', 'approved', 'flagged'] },
  })
    .sort({ 'receipt.generatedAt': -1 })
    .limit(50);

  return sendSuccess(res, {
    message: 'Receipt audits retrieved',
    data: { audits: orders },
  });
});

exports.approveReceiptAudit = asyncHandler(async (req, res) => {
  const order = await Order.findOne(idOrFieldQuery(req.params.orderId, 'orderNumber'));
  if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');

  order.receipt.auditStatus = req.body.auditStatus || 'approved';
  order.receipt.auditedBy = req.user._id;
  order.receipt.auditedAt = new Date();
  await order.save();

  await logAudit({
    actorId: req.user._id,
    actorName: req.user.displayName,
    actorRole: req.user.role,
    event: `Store Receipt #${order.receipt.receiptNumber || order.orderNumber} audited for ${order.storeName}`,
    category: 'Audits & Payouts',
  });

  return sendSuccess(res, {
    message: `Receipt #${order.receipt.receiptNumber || order.orderNumber} approved & payout verified!`,
    data: { order },
  });
});

// ── CMS Banners ──
exports.getAllBanners = asyncHandler(async (req, res) => {
  const banners = await CmsBanner.find().sort({ priority: -1, createdAt: -1 });
  return sendSuccess(res, { message: 'All CMS banners retrieved', data: { banners } });
});

exports.createBanner = asyncHandler(async (req, res) => {
  const banner = await CmsBanner.create({
    ...req.body,
    slug: `banner_${Date.now()}`,
  });
  return sendSuccess(res, { statusCode: 201, message: 'CMS banner created', data: { banner } });
});

exports.updateBanner = asyncHandler(async (req, res) => {
  const banner = await CmsBanner.findOneAndUpdate(
    idOrFieldQuery(req.params.id, 'slug'),
    req.body,
    { new: true }
  );
  if (!banner) throw new AppError('Banner not found', 404, 'BANNER_NOT_FOUND');
  return sendSuccess(res, { message: 'CMS banner updated', data: { banner } });
});

exports.toggleBanner = asyncHandler(async (req, res) => {
  const banner = await CmsBanner.findOne(idOrFieldQuery(req.params.id, 'slug'));
  if (!banner) throw new AppError('Banner not found', 404, 'BANNER_NOT_FOUND');
  banner.isActive = !banner.isActive;
  await banner.save();
  return sendSuccess(res, {
    message: `Banner ${banner.isActive ? 'activated' : 'moved to drafts'}`,
    data: { banner },
  });
});

exports.deleteBanner = asyncHandler(async (req, res) => {
  const deleted = await CmsBanner.findOneAndDelete(idOrFieldQuery(req.params.id, 'slug'));
  if (!deleted) throw new AppError('Banner not found', 404, 'BANNER_NOT_FOUND');
  return sendSuccess(res, { message: 'CMS banner deleted' });
});

exports.reorderBanners = asyncHandler(async (req, res) => {
  const { orderedIds } = req.body; // array of banner IDs from highest priority to lowest
  if (!Array.isArray(orderedIds)) {
    throw new AppError('orderedIds array is required', 400, 'BAD_REQUEST');
  }
  const total = orderedIds.length;
  await Promise.all(
    orderedIds.map((id, idx) =>
      CmsBanner.findByIdAndUpdate(id, { priority: total - idx })
    )
  );
  const banners = await CmsBanner.find().sort({ priority: -1 });
  return sendSuccess(res, { message: 'Banner priorities updated', data: { banners } });
});

// ── Coupons / Vouchers ──
exports.getCoupons = asyncHandler(async (req, res) => {
  const coupons = await Voucher.find().sort({ createdAt: -1 });
  return sendSuccess(res, { message: 'Coupons retrieved', data: { coupons } });
});

exports.createCoupon = asyncHandler(async (req, res) => {
  const payload = { ...req.body, code: req.body.code.toUpperCase() };
  if (payload.applicableStoreName && payload.applicableStoreName !== 'All Marts') {
    const store = await Store.findOne({ name: new RegExp(payload.applicableStoreName, 'i') });
    if (store) payload.applicableStoreId = store._id;
  }
  const coupon = await Voucher.create(payload);

  await logAudit({
    actorId: req.user._id,
    actorName: req.user.displayName,
    actorRole: req.user.role,
    event: `Created promo coupon code "${coupon.code}"`,
    category: 'Coupons',
  });

  return sendSuccess(res, { statusCode: 201, message: 'Promo coupon published', data: { coupon } });
});

exports.updateCoupon = asyncHandler(async (req, res) => {
  const coupon = await Voucher.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!coupon) throw new AppError('Coupon not found', 404, 'COUPON_NOT_FOUND');
  return sendSuccess(res, { message: 'Coupon updated', data: { coupon } });
});

exports.deleteCoupon = asyncHandler(async (req, res) => {
  const deleted = await Voucher.findByIdAndDelete(req.params.id);
  if (!deleted) throw new AppError('Coupon not found', 404, 'COUPON_NOT_FOUND');
  return sendSuccess(res, { message: 'Coupon deleted' });
});

// ── Platform Config ──
exports.getPlatformConfig = asyncHandler(async (req, res) => {
  const config = await PlatformConfig.getSingleton();
  return sendSuccess(res, { message: 'Platform configuration retrieved', data: { config } });
});

exports.updatePlatformConfig = asyncHandler(async (req, res) => {
  const config = await PlatformConfig.getSingleton();
  Object.assign(config, req.body);
  await config.save();

  await logAudit({
    actorId: req.user._id,
    actorName: req.user.displayName,
    actorRole: req.user.role,
    event: `Updated platform commission & runtime configuration (commission: ${config.martCommissionRate}%, base delivery: Rs. ${config.baseDeliveryFee})`,
    category: 'Settings',
  });

  return sendSuccess(res, {
    message: 'Platform configuration saved',
    data: { config },
  });
});

// ── Broadcast Push Campaigns ──
exports.getBroadcasts = asyncHandler(async (req, res) => {
  const campaigns = await BroadcastCampaign.find().sort({ createdAt: -1 });
  return sendSuccess(res, { message: 'Broadcast campaigns retrieved', data: { campaigns } });
});

exports.sendBroadcast = asyncHandler(async (req, res) => {
  const { title, body, targetAudience, deepLink, sendImmediate } = req.body;

  const userFilter = { status: USER_STATUS.ACTIVE };
  const lower = targetAudience.toLowerCase();
  if (lower.includes('rider') || lower.includes('shopper')) {
    userFilter.role = ROLES.RIDER;
  } else if (lower.includes('merchant') || lower.includes('store') || lower.includes('partner')) {
    userFilter.role = ROLES.SHOPKEEPER;
  } else if (lower.includes('customer')) {
    userFilter.role = ROLES.CUSTOMER;
  }

  const recipients = await User.find(userFilter).select('_id').lean();
  if (recipients.length) {
    await Notification.insertMany(
      recipients.map((r) => ({
        userId: r._id,
        title,
        body,
        type: 'promo',
        deepLink: deepLink || 'Open Home Screen',
      }))
    );
  }

  const campaign = await BroadcastCampaign.create({
    title,
    body,
    targetAudience,
    deepLink: deepLink || 'Open Home Screen',
    sendImmediate: sendImmediate !== false,
    sentCount: recipients.length,
    createdBy: req.user._id,
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: `Broadcast dispatched to ${recipients.length} users`,
    data: { campaign },
  });
});

// ── Platform Reviews Moderation ──
exports.getAdminReviews = asyncHandler(async (req, res) => {
  const reviews = await Review.find().sort({ createdAt: -1 });
  const featuredCount = reviews.filter((r) => r.isFeatured).length;
  return sendSuccess(res, {
    message: 'Platform reviews retrieved',
    data: { reviews, featuredCount },
  });
});

exports.toggleFeaturedReview = asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');

  if (!review.isFeatured) {
    const featuredCount = await Review.countDocuments({ isFeatured: true });
    if (featuredCount >= 8) {
      throw new AppError('Maximum 8 featured reviews allowed on Home Screen', 400, 'FEATURE_LIMIT');
    }
  }

  review.isFeatured = !review.isFeatured;
  await review.save();
  return sendSuccess(res, {
    message: review.isFeatured ? 'Review featured on Home Screen' : 'Review unfeatured',
    data: { review },
  });
});

// ── Audit Logs ──
exports.getAuditLogs = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.category && req.query.category !== 'All') {
    filter.category = req.query.category;
  }
  const logs = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(100);
  return sendSuccess(res, { message: 'Audit logs retrieved', data: { logs } });
});
