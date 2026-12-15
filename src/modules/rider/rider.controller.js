const mongoose = require('mongoose');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { calcDistanceKm } = require('../../utils/geo');
const { uploadImageBuffer } = require('../../config/cloudinary');
const { logAudit } = require('../../utils/auditLogger');
const { dispatchNotification } = require('../../utils/notificationDispatcher');
const { idOrFieldQuery } = require('../../utils/objectId');
const {
  ROLES,
  KYC_STATUS,
  ORDER_STATUS,
  ACTIVE_ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  SUBSTITUTION_STATUS,
} = require('../../constants/enums');
const Order = require('../../models/Order');
const Product = require('../../models/Product');
const User = require('../../models/User');
const RiderPayout = require('../../models/RiderPayout');
const PlatformConfig = require('../../models/PlatformConfig');

function sanitizeOrderForRider(orderDoc) {
  const obj = typeof orderDoc.toObject === 'function' ? orderDoc.toObject() : { ...orderDoc };
  delete obj.otpCode;
  return obj;
}

exports.getRiderDashboard = asyncHandler(async (req, res) => {
  const config = await PlatformConfig.getSingleton();
  const rider = await User.findById(req.user._id);

  const activeOrder = await Order.findOne({
    riderId: rider._id,
    status: { $in: ACTIVE_ORDER_STATUSES },
  }).sort({ updatedAt: -1 });

  const availableOrdersCount = await Order.countDocuments({
    riderId: null,
    status: {
      $in: [
        ORDER_STATUS.PLACED,
        ORDER_STATUS.CONFIRMED,
        ORDER_STATUS.PREPARING,
        ORDER_STATUS.READY_FOR_PICKUP,
      ],
    },
    rejectedByRiderIds: { $ne: rider._id },
  });

  const maxCashLimit = rider.riderProfile?.maxCashLimit || config.floatingCashLimit || 5000;
  const collectedCash = rider.riderProfile?.collectedCash || 0;
  const isCashFrozen =
    rider.riderProfile?.isCashFrozen ||
    (config.autoFreezeRiderWallet && collectedCash >= maxCashLimit);

  return sendSuccess(res, {
    message: 'Rider dashboard retrieved',
    data: {
      rider: {
        id: rider._id,
        displayName: rider.displayName,
        email: rider.email,
        phone: rider.phone,
        kycStatus: rider.kycStatus,
        isOnline: rider.riderProfile?.isOnline || false,
        rating: rider.riderProfile?.rating || 4.9,
        completedDeliveries: rider.riderProfile?.completedDeliveries || 0,
        collectedCash,
        maxCashLimit,
        isCashFrozen,
        pendingPayoutBalance: rider.riderProfile?.pendingPayoutBalance || 0,
        totalEarnings: rider.riderProfile?.totalEarnings || 0,
      },
      availableOrdersCount,
      activeOrder: activeOrder ? sanitizeOrderForRider(activeOrder) : null,
    },
  });
});

exports.submitKyc = asyncHandler(async (req, res) => {
  const rider = await User.findById(req.user._id);
  const {
    fullName,
    phone,
    cnic,
    address,
    vehicleType,
    vehicleNumber,
    licenseNumber,
    guarantorName,
    guarantorPhone,
    agreedToCashLimit,
  } = req.body;

  if (!agreedToCashLimit) {
    throw new AppError(
      'You must agree to the Floating Cash Limit Policy (Max Rs. 5,000)',
      400,
      'POLICY_CONSENT_REQUIRED'
    );
  }

  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const docs = { ...(rider.riderProfile?.kycDocs || {}) };

  for (const field of ['cnicFront', 'cnicBack', 'licensePhoto']) {
    if (req.files && req.files[field]?.[0]) {
      const file = req.files[field][0];
      const uploaded = await uploadImageBuffer(file.buffer, {
        originalname: file.originalname,
        mimetype: file.mimetype,
        folder: 'kyc',
        baseUrl,
      });
      if (field === 'cnicFront') docs.cnicFrontUrl = uploaded.url;
      if (field === 'cnicBack') docs.cnicBackUrl = uploaded.url;
      if (field === 'licensePhoto') docs.licenseUrl = uploaded.url;
    }
  }

  if (fullName) rider.displayName = fullName;
  if (phone) rider.phone = phone;
  rider.kycStatus = KYC_STATUS.PENDING_REVIEW;
  rider.riderProfile = {
    ...(rider.riderProfile ? rider.riderProfile.toObject() : {}),
    riderCode: rider.riderProfile?.riderCode || `SHP-${Math.floor(100 + Math.random() * 900)}`,
    cnic,
    address,
    vehicleType,
    vehicleNumber,
    licenseNumber,
    guarantorName,
    guarantorPhone,
    agreedToCashLimit: true,
    kycDocs: docs,
    appliedDate: new Date(),
  };

  await rider.save();

  await logAudit({
    actorId: rider._id,
    actorName: rider.displayName,
    actorRole: rider.role,
    event: `Rider ${rider.displayName} submitted KYC application (${cnic}) for Admin review`,
    category: 'KYC Approvals',
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'KYC application submitted. Status: PENDING ADMIN APPROVAL',
    data: {
      kycStatus: rider.kycStatus,
      riderProfile: rider.riderProfile,
    },
  });
});

exports.getKycStatus = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    message: 'Rider KYC dossier retrieved',
    data: {
      kycStatus: req.user.kycStatus,
      riderProfile: req.user.riderProfile,
    },
  });
});

exports.updateAvailability = asyncHandler(async (req, res) => {
  const rider = await User.findById(req.user._id);
  const { isOnline, lat, lng } = req.body;

  if (typeof isOnline === 'boolean') {
    rider.riderProfile.isOnline = isOnline;
  }
  if (lat !== undefined && lng !== undefined) {
    rider.riderProfile.currentLocation = {
      lat: Number(lat),
      lng: Number(lng),
      updatedAt: new Date(),
    };
  }
  await rider.save();

  return sendSuccess(res, {
    message: `Rider is now ${rider.riderProfile.isOnline ? 'ONLINE' : 'OFFLINE'}`,
    data: {
      isOnline: rider.riderProfile.isOnline,
      currentLocation: rider.riderProfile.currentLocation,
    },
  });
});

exports.getAvailableOrders = asyncHandler(async (req, res) => {
  const rider = req.user;
  const config = await PlatformConfig.getSingleton();

  const orders = await Order.find({
    riderId: null,
    status: {
      $in: [
        ORDER_STATUS.PLACED,
        ORDER_STATUS.CONFIRMED,
        ORDER_STATUS.PREPARING,
        ORDER_STATUS.READY_FOR_PICKUP,
      ],
    },
    rejectedByRiderIds: { $ne: rider._id },
  }).sort({ createdAt: -1 });

  const rLat = rider.riderProfile?.currentLocation?.lat || 31.5204;
  const rLng = rider.riderProfile?.currentLocation?.lng || 74.3587;

  const pool = orders.map((o) => {
    const pickupKm = calcDistanceKm(rLat, rLng, o.storeCoordinates.lat, o.storeCoordinates.lng);
    const dropKm = calcDistanceKm(
      o.storeCoordinates.lat,
      o.storeCoordinates.lng,
      o.deliveryCoordinates.lat,
      o.deliveryCoordinates.lng
    );
    const basePay = o.riderBasePay || config.riderBasePay || 120;
    const surgeBonus = o.riderSurgeBonus || Math.round(dropKm * (config.riderKmPay || 20));
    const payout = basePay + surgeBonus;

    return {
      ...sanitizeOrderForRider(o),
      pickupDistance: `${pickupKm.toFixed(1)} km away`,
      dropDistance: `${dropKm.toFixed(1)} km route`,
      basePay,
      surgeBonus,
      payout,
      timerSeconds: 60,
    };
  });

  return sendSuccess(res, {
    message: 'Available dispatch radar pool retrieved',
    data: { orders: pool },
  });
});

async function resolveRiderTargetOrder(orderId) {
  const order = await Order.findOne(idOrFieldQuery(orderId, 'orderNumber'));
  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }
  return order;
}

exports.acceptOrder = asyncHandler(async (req, res) => {
  const rider = await User.findById(req.user._id);
  const config = await PlatformConfig.getSingleton();

  const maxCashLimit = rider.riderProfile?.maxCashLimit || config.floatingCashLimit || 5000;
  const collectedCash = rider.riderProfile?.collectedCash || 0;
  if (
    rider.riderProfile?.isCashFrozen ||
    (config.autoFreezeRiderWallet && collectedCash >= maxCashLimit)
  ) {
    throw new AppError(
      `Account frozen: Floating COD cash collected (Rs. ${collectedCash}) has reached the Rs. ${maxCashLimit} limit. Deposit cash to resume accepting orders.`,
      403,
      'CASH_LIMIT_EXCEEDED'
    );
  }

  const target = await resolveRiderTargetOrder(req.params.id);
  const claimed = await Order.findOneAndUpdate(
    {
      _id: target._id,
      riderId: null,
      status: { $ne: ORDER_STATUS.CANCELLED },
    },
    {
      $set: {
        riderId: rider._id,
        riderName: rider.displayName,
        riderPhone: rider.phone,
        riderVehicle: rider.riderProfile?.vehicleNumber || 'Motorcycle',
        status: ORDER_STATUS.SHOPPING_IN_PROGRESS,
        riderLocation: {
          lat: rider.riderProfile?.currentLocation?.lat || 31.5204,
          lng: rider.riderProfile?.currentLocation?.lng || 74.3587,
          updatedAt: new Date(),
        },
      },
      $push: {
        timeline: {
          status: ORDER_STATUS.SHOPPING_IN_PROGRESS,
          title: 'Rider Assigned & Picking',
          subtitle: `${rider.displayName} accepted your order for pickup and delivery`,
          actorRole: ROLES.RIDER,
          timestamp: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!claimed) {
    throw new AppError(
      'Order has already been accepted by another rider or is unavailable',
      409,
      'ORDER_ALREADY_CLAIMED'
    );
  }

  await dispatchNotification({
    userId: claimed.customerId,
    title: `🛵 Rider Assigned (#${claimed.orderNumber})`,
    body: `${rider.displayName} is now picking your groceries at ${claimed.storeName}`,
    type: 'order',
    orderId: claimed._id,
  });

  return sendSuccess(res, {
    message: `Order #${claimed.orderNumber} accepted!`,
    data: { order: sanitizeOrderForRider(claimed) },
  });
});

exports.rejectOrder = asyncHandler(async (req, res) => {
  const target = await resolveRiderTargetOrder(req.params.id);
  await Order.findByIdAndUpdate(target._id, {
    $addToSet: { rejectedByRiderIds: req.user._id },
  });
  return sendSuccess(res, { message: 'Dispatch declined' });
});

exports.submitCounterOffer = asyncHandler(async (req, res) => {
  const { offeredPayout } = req.body;
  const order = await resolveRiderTargetOrder(req.params.id);

  if (order.riderId) {
    throw new AppError('Order has already been assigned to a rider', 409, 'ORDER_ALREADY_ASSIGNED');
  }

  order.riderOffers.push({
    riderId: req.user._id,
    riderName: req.user.displayName,
    offeredPayout: Number(offeredPayout),
    status: 'pending',
  });
  await order.save();

  await dispatchNotification({
    userId: order.customerId,
    title: `🤝 Rider Fare Offer on #${order.orderNumber}`,
    body: `${req.user.displayName} offered to deliver for Rs. ${offeredPayout}`,
    type: 'order',
    orderId: order._id,
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: `Counter-offer of Rs. ${offeredPayout} sent!`,
    data: { offers: order.riderOffers },
  });
});

async function getAssignedRiderOrder(orderId, riderId) {
  const order = await Order.findOne({
    ...idOrFieldQuery(orderId, 'orderNumber'),
    riderId,
  });
  if (!order) {
    throw new AppError('Assigned order not found', 404, 'ORDER_NOT_FOUND');
  }
  return order;
}

exports.updateLiveLocation = asyncHandler(async (req, res) => {
  const { lat, lng } = req.body;
  const order = await getAssignedRiderOrder(req.params.id, req.user._id);

  order.riderLocation = {
    lat: Number(lat),
    lng: Number(lng),
    updatedAt: new Date(),
  };
  await order.save();

  await User.findByIdAndUpdate(req.user._id, {
    'riderProfile.currentLocation': order.riderLocation,
  });

  return sendSuccess(res, {
    message: 'Rider live GPS location updated',
    data: { riderLocation: order.riderLocation },
  });
});

exports.scanChecklistItem = asyncHandler(async (req, res) => {
  const { itemId, barcode } = req.body;
  const order = await getAssignedRiderOrder(req.params.id, req.user._id);

  const item = order.items.find(
    (i) =>
      (itemId && (i._id.toString() === itemId || i.productId.toString() === itemId)) ||
      (barcode && i.barcode === barcode)
  );

  if (!item) {
    throw new AppError('Scanned item does not belong to this order', 400, 'BARCODE_MISMATCH');
  }

  if (barcode && item.barcode && item.barcode !== barcode) {
    throw new AppError(
      `Barcode mismatch! Expected ${item.barcode}, got ${barcode}`,
      400,
      'BARCODE_MISMATCH'
    );
  }

  item.isFound = true;
  item.isUnavailable = false;
  await order.save();

  return sendSuccess(res, {
    message: `Barcode verified for ${item.productName}!`,
    data: { order: sanitizeOrderForRider(order) },
  });
});

exports.proposeSubstitution = asyncHandler(async (req, res) => {
  const { originalProductId, replacementProductId } = req.body;
  const order = await getAssignedRiderOrder(req.params.id, req.user._id);

  const item = order.items.find(
    (i) =>
      i.productId.toString() === originalProductId || i._id.toString() === originalProductId
  );
  if (!item) {
    throw new AppError('Original item not found in order', 404, 'ITEM_NOT_FOUND');
  }

  const replacement = await Product.findOne(idOrFieldQuery(replacementProductId, 'slug'));
  if (!replacement) {
    throw new AppError('Replacement product not found', 404, 'PRODUCT_NOT_FOUND');
  }

  item.isUnavailable = true;
  item.substitution = {
    originalProductId: item.productId,
    originalProductName: item.productName,
    originalPrice: item.price,
    originalUnit: item.unit,
    replacementProductId: replacement._id,
    replacementProductName: replacement.name,
    replacementPrice: replacement.price,
    replacementUnit: replacement.unit,
    replacementImageUrl: replacement.imageUrl,
    status: SUBSTITUTION_STATUS.PENDING,
    createdAt: new Date(),
  };

  await order.save();

  await dispatchNotification({
    userId: order.customerId,
    title: `🔄 Item Replacement Suggestion (#${order.orderNumber})`,
    body: `"${item.productName}" is out of stock. Approve replacement "${replacement.name}" (Rs. ${replacement.price})?`,
    type: 'substitution',
    orderId: order._id,
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Substitution request sent to customer phone!',
    data: { substitution: item.substitution, order: sanitizeOrderForRider(order) },
  });
});

exports.submitStoreReceipt = asyncHandler(async (req, res) => {
  const order = await getAssignedRiderOrder(req.params.id, req.user._id);
  let imageUrl = req.body.imageUrl || '';

  if (req.file) {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      folder: 'receipts',
      baseUrl,
    });
    imageUrl = uploaded.url;
  }

  order.receipt = {
    receiptNumber: req.body.receiptNumber || `RC-${order.orderNumber.replace('ORD-', '')}`,
    cashierName: `${req.user.displayName} (Rider)`,
    imageUrl,
    registerAmount: Number(req.body.registerAmount ?? order.subtotal),
    appBilledAmount: order.subtotal,
    auditStatus: 'pending',
    generatedAt: new Date(),
  };
  order.status = ORDER_STATUS.OUT_FOR_DELIVERY;
  order.timeline.push({
    status: ORDER_STATUS.OUT_FOR_DELIVERY,
    title: 'Out for Delivery',
    subtitle: 'Receipt uploaded & rider is en route to your address',
    actorRole: ROLES.RIDER,
  });
  await order.save();

  await dispatchNotification({
    userId: order.customerId,
    title: `🛵 Order #${order.orderNumber} is Out for Delivery`,
    body: `${req.user.displayName} checked out at ${order.storeName} and is heading your way!`,
    type: 'shipped',
    orderId: order._id,
  });

  return sendSuccess(res, {
    message: 'Receipt submitted and order marked Out for Delivery',
    data: { order: sanitizeOrderForRider(order) },
  });
});

exports.completeDeliveryWithOtp = asyncHandler(async (req, res) => {
  const { otpCode } = req.body;
  const order = await getAssignedRiderOrder(req.params.id, req.user._id);

  if (order.status === ORDER_STATUS.DELIVERED) {
    throw new AppError('Order has already been delivered', 400, 'ALREADY_DELIVERED');
  }
  if (order.otpCode !== String(otpCode).trim()) {
    throw new AppError(
      'Incorrect OTP! Ask customer for their 4-digit handover code.',
      400,
      'INVALID_OTP'
    );
  }

  const rider = await User.findById(req.user._id);
  const config = await PlatformConfig.getSingleton();

  order.status = ORDER_STATUS.DELIVERED;
  order.deliveredAt = new Date();
  if (order.paymentMethod === PAYMENT_METHODS.COD) {
    order.paymentStatus = PAYMENT_STATUS.PAID;
    rider.riderProfile.collectedCash =
      (rider.riderProfile.collectedCash || 0) + order.total;
    const limit = rider.riderProfile.maxCashLimit || config.floatingCashLimit || 5000;
    if (config.autoFreezeRiderWallet && rider.riderProfile.collectedCash >= limit) {
      rider.riderProfile.isCashFrozen = true;
    }
  }

  const tripPayout = (order.riderBasePay || 120) + (order.riderSurgeBonus || 0);
  rider.riderProfile.completedDeliveries = (rider.riderProfile.completedDeliveries || 0) + 1;
  rider.riderProfile.pendingPayoutBalance =
    (rider.riderProfile.pendingPayoutBalance || 0) + tripPayout;
  rider.riderProfile.totalEarnings = (rider.riderProfile.totalEarnings || 0) + tripPayout;

  order.timeline.push({
    status: ORDER_STATUS.DELIVERED,
    title: 'Delivered & Confirmed',
    subtitle: `Handover verified via 4-digit OTP by ${rider.displayName}`,
    actorRole: ROLES.RIDER,
  });

  await Promise.all([
    order.save(),
    rider.save(),
    RiderPayout.create({
      riderId: rider._id,
      type: 'earning',
      amount: tripPayout,
      method: 'Trip Payout',
      orderId: order._id,
      notes: `Delivery completed for #${order.orderNumber}`,
    }),
    dispatchNotification({
      userId: order.customerId,
      title: `✅ Order #${order.orderNumber} Delivered!`,
      body: 'Thank you for ordering with InstaGrocery. Rate your experience!',
      type: 'order',
      orderId: order._id,
    }),
  ]);

  return sendSuccess(res, {
    message: `Delivery completed! Trip payout +Rs. ${tripPayout} credited.`,
    data: {
      order: sanitizeOrderForRider(order),
      tripPayout,
      collectedCash: rider.riderProfile.collectedCash,
      isCashFrozen: rider.riderProfile.isCashFrozen,
      pendingPayoutBalance: rider.riderProfile.pendingPayoutBalance,
    },
  });
});

exports.getPayoutSummary = asyncHandler(async (req, res) => {
  const rider = await User.findById(req.user._id);
  const history = await RiderPayout.find({ riderId: rider._id }).sort({ createdAt: -1 }).limit(30);

  const tipsTotal = history
    .filter((h) => h.type === 'tip')
    .reduce((sum, h) => sum + h.amount, 0);
  const feesTotal = history
    .filter((h) => h.type === 'earning')
    .reduce((sum, h) => sum + h.amount, 0);

  return sendSuccess(res, {
    message: 'Rider payout summary retrieved',
    data: {
      availableBalance: rider.riderProfile?.pendingPayoutBalance || 0,
      totalEarnings: rider.riderProfile?.totalEarnings || 0,
      completedDeliveries: rider.riderProfile?.completedDeliveries || 0,
      deliveryFeesTotal: feesTotal,
      tipsTotal,
      collectedCash: rider.riderProfile?.collectedCash || 0,
      maxCashLimit: rider.riderProfile?.maxCashLimit || 5000,
      isCashFrozen: rider.riderProfile?.isCashFrozen || false,
      history,
    },
  });
});

exports.requestInstantCashout = asyncHandler(async (req, res) => {
  const rider = await User.findById(req.user._id);
  const available = rider.riderProfile?.pendingPayoutBalance || 0;
  const amount = req.body.amount ? Number(req.body.amount) : available;

  if (available <= 0 || amount <= 0) {
    throw new AppError('No available payout balance to cash out', 400, 'INSUFFICIENT_BALANCE');
  }
  if (amount > available) {
    throw new AppError(`Requested Rs. ${amount} exceeds available Rs. ${available}`, 400, 'INSUFFICIENT_BALANCE');
  }

  rider.riderProfile.pendingPayoutBalance = available - amount;
  await rider.save();

  const payout = await RiderPayout.create({
    riderId: rider._id,
    type: 'cashout',
    amount,
    method: req.body.method || 'Instant Raast Transfer',
    referenceNumber: `PAY-${Date.now().toString().slice(-6)}`,
    status: 'completed',
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: `Rs. ${amount} successfully cashed out via ${payout.method}!`,
    data: { payout, remainingBalance: rider.riderProfile.pendingPayoutBalance },
  });
});

exports.depositCollectedCash = asyncHandler(async (req, res) => {
  const rider = await User.findById(req.user._id);
  const config = await PlatformConfig.getSingleton();
  const currentCash = rider.riderProfile?.collectedCash || 0;
  const amount = req.body.amount ? Math.min(currentCash, Number(req.body.amount)) : currentCash;

  if (amount <= 0) {
    throw new AppError('No floating COD cash balance to deposit', 400, 'NO_CASH_BALANCE');
  }

  rider.riderProfile.collectedCash = Math.max(0, currentCash - amount);
  const limit = rider.riderProfile.maxCashLimit || config.floatingCashLimit || 5000;
  rider.riderProfile.isCashFrozen = rider.riderProfile.collectedCash >= limit;
  await rider.save();

  const tx = await RiderPayout.create({
    riderId: rider._id,
    type: 'cash_deposit',
    amount,
    method: req.body.method || 'Bank / Raast Cash Deposit',
    referenceNumber: `DEP-${Date.now().toString().slice(-6)}`,
    status: 'completed',
  });

  return sendSuccess(res, {
    message: `Deposited Rs. ${amount}. Remaining cash in hand: Rs. ${rider.riderProfile.collectedCash}`,
    data: {
      collectedCash: rider.riderProfile.collectedCash,
      isCashFrozen: rider.riderProfile.isCashFrozen,
      transaction: tx,
    },
  });
});
