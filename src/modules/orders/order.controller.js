const mongoose = require('mongoose');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { generateNumericOtp, generateOrderNumber } = require('../../utils/otp');
const { calcDistanceKm, estimateDeliveryEta } = require('../../utils/geo');
const { dispatchNotification } = require('../../utils/notificationDispatcher');
const { idOrFieldQuery } = require('../../utils/objectId');
const { computeVoucherDiscount } = require('../vouchers/voucher.routes');
const {
  MIN_STORE_ORDER_AMOUNT,
  ROLES,
  ORDER_STATUS,
  ACTIVE_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  SUBSTITUTION_STATUS,
} = require('../../constants/enums');
const Order = require('../../models/Order');
const Cart = require('../../models/Cart');
const Store = require('../../models/Store');
const Product = require('../../models/Product');
const PlatformConfig = require('../../models/PlatformConfig');
const PaymentTransaction = require('../../models/PaymentTransaction');
const User = require('../../models/User');

const DELIVERY_SLOTS = [
  'Instant Delivery (25-35 mins)',
  'Today Evening (5:00 PM - 7:00 PM)',
  'Tonight (8:00 PM - 10:00 PM)',
  'Tomorrow Morning (9:00 AM - 11:00 AM)',
];

function sanitizeOrderForCustomer(orderDoc) {
  const obj = typeof orderDoc.toObject === 'function' ? orderDoc.toObject() : { ...orderDoc };
  obj.statusLabel = ORDER_STATUS_LABELS[obj.status] || obj.status;
  return obj;
}

function normalizeStoreRef(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') {
    const val = raw._id || raw.id || raw.slug;
    return val ? String(val).trim() : null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  // Handle stringified Dart map like "{_id: 6b1e..., name: ...}" from older cached clients
  const match = str.match(/_id:\s*([a-fA-F0-9]{24})/);
  if (match) return match[1];
  return str;
}

exports.getCheckoutQuote = asyncHandler(async (req, res) => {
  const { storeId, promoCode, latitude, longitude } = req.body;
  const cart = await Cart.findOne({ userId: req.user._id });
  const items = req.body.items || cart?.items || [];

  if (!items.length) {
    throw new AppError('Cart is empty. Add items before requesting a checkout quote.', 400, 'EMPTY_CART');
  }

  const config = await PlatformConfig.getSingleton();

  // Resolve products & group by real Store ID (multi-vendor quote)
  const productGroups = new Map();
  for (const raw of items) {
    const pid = raw.productId || raw.id;
    let prod = null;
    if (pid) {
      prod = await Product.findOne(idOrFieldQuery(pid, 'slug')).lean();
    }
    const targetStoreRef =
      normalizeStoreRef(prod?.storeId) ||
      normalizeStoreRef(raw.storeId) ||
      normalizeStoreRef(storeId) ||
      normalizeStoreRef(cart?.storeId);
    if (!targetStoreRef) continue;
    const key = String(targetStoreRef);
    if (!productGroups.has(key)) productGroups.set(key, []);
    productGroups.get(key).push({
      price: prod ? Number(prod.price) : Number(raw.price || 0),
      quantity: Number(raw.quantity || 1),
    });
  }

  if (productGroups.size === 0 && (storeId || cart?.storeId)) {
    const fallbackRef = normalizeStoreRef(storeId) || normalizeStoreRef(cart?.storeId);
    productGroups.set(String(fallbackRef), items);
  }

  const storeQuotes = [];
  let subtotal = 0;
  let totalDeliveryFee = 0;
  let maxDistanceKm = 1.8;

  for (const [sRef, groupItems] of productGroups.entries()) {
    const st = await Store.findOne(idOrFieldQuery(sRef, 'slug')).lean();
    const gSub = groupItems.reduce((sum, i) => sum + Number(i.price) * Number(i.quantity), 0);
    subtotal += gSub;

    let distKm = 1.8;
    if (st && latitude != null && longitude != null) {
      distKm = calcDistanceKm(latitude, longitude, st.latitude, st.longitude);
    }
    if (distKm > maxDistanceKm) maxDistanceKm = distKm;

    let fee = st?.deliveryFee ?? Math.round(config.baseDeliveryFee + distKm * config.perKmRate);
    if (config.enableRainSurge && req.body.applySurge) {
      fee = Math.round(fee * (config.rainSurgeMultiplier || 1.2));
    }
    if (gSub >= config.freeDeliveryThreshold) {
      fee = 0;
    }
    totalDeliveryFee += fee;

    storeQuotes.push({
      storeId: st?._id || sRef,
      storeName: st?.name || 'Partner Store',
      storeAddress: st?.address || '',
      deliveryTime: st?.deliveryTime || '25-35 mins',
      subtotal: gSub,
      deliveryFee: fee,
      distanceKm: distKm,
      minOrderAmount: MIN_STORE_ORDER_AMOUNT,
      remainingForMin: Math.max(0, MIN_STORE_ORDER_AMOUNT - gSub),
      meetsMinimum: gSub >= MIN_STORE_ORDER_AMOUNT,
    });
  }

  let discount = 0;
  let appliedPromo = null;
  if (promoCode) {
    const voucherResult = await computeVoucherDiscount({
      code: promoCode,
      subtotal,
      deliveryFee: totalDeliveryFee,
      storeId: storeQuotes.length === 1 ? storeQuotes[0].storeId : undefined,
      userId: req.user._id,
    });
    discount = voucherResult.discount;
    appliedPromo = voucherResult.voucher.code;
  }

  const primaryStore = storeQuotes[0] || null;
  const serviceFee = 0;
  const total = Math.max(0, subtotal + totalDeliveryFee + serviceFee - discount);

  return sendSuccess(res, {
    message: 'Checkout quote calculated',
    data: {
      store: primaryStore
        ? { id: primaryStore.storeId, name: primaryStore.storeName, deliveryTime: primaryStore.deliveryTime }
        : null,
      storeQuotes,
      orderCount: storeQuotes.length,
      minOrderAmount: MIN_STORE_ORDER_AMOUNT,
      allStoresMeetMinimum: storeQuotes.every((q) => q.meetsMinimum),
      subtotal,
      deliveryFee: totalDeliveryFee,
      distanceKm: maxDistanceKm,
      serviceFee,
      discount,
      appliedPromo,
      total,
      deliverySlots: DELIVERY_SLOTS,
    },
  });
});

async function createSingleStoreOrder({
  user,
  store,
  rawItems,
  deliveryAddress,
  deliveryCoordinates,
  deliverySlot,
  deliveryNotes,
  promoCode,
  paymentMethod,
  config,
}) {
  if (!store.isOpen) {
    throw new AppError(`${store.name} is currently closed and not accepting orders`, 400, 'STORE_CLOSED');
  }

  // Pass 1: validate all products, ownership, stock & MIN_STORE_ORDER_AMOUNT before mutating inventory
  const verifiedLines = [];
  let subtotal = 0;
  for (const raw of rawItems) {
    const pid = raw.productId || raw.id;
    const prod = await Product.findOne(idOrFieldQuery(pid, 'slug'));
    if (!prod) {
      throw new AppError(`Product ${pid} not found`, 404, 'PRODUCT_NOT_FOUND');
    }
    if (prod.storeId.toString() !== store._id.toString()) {
      throw new AppError(
        `All items in this mart order must belong to ${store.name}`,
        400,
        'SINGLE_MART_VIOLATION'
      );
    }
    const qty = Number(raw.quantity || 1);
    if (!prod.isAvailable || prod.stock < qty) {
      throw new AppError(
        `"${prod.name}" is out of stock or has insufficient quantity`,
        400,
        'INSUFFICIENT_STOCK'
      );
    }
    subtotal += prod.price * qty;
    verifiedLines.push({ prod, qty });
  }

  if (subtotal < MIN_STORE_ORDER_AMOUNT) {
    const remaining = Math.ceil(MIN_STORE_ORDER_AMOUNT - subtotal);
    throw new AppError(
      `Minimum order per mart is Rs. ${MIN_STORE_ORDER_AMOUNT}. Add Rs. ${remaining} more from ${store.name}.`,
      400,
      'MIN_ORDER_NOT_MET',
      {
        storeId: store._id,
        storeName: store.name,
        subtotal,
        minOrderAmount: MIN_STORE_ORDER_AMOUNT,
        remaining,
      }
    );
  }

  // Pass 2: atomically deduct stock
  const orderItems = [];
  for (const { prod, qty } of verifiedLines) {
    const updatedProd = await Product.findOneAndUpdate(
      { _id: prod._id, isAvailable: true, stock: { $gte: qty } },
      { $inc: { stock: -qty } },
      { new: true }
    );
    if (!updatedProd) {
      throw new AppError(
        `"${prod.name}" is out of stock or has insufficient quantity`,
        400,
        'INSUFFICIENT_STOCK'
      );
    }
    if (updatedProd.stock === 0) {
      updatedProd.isAvailable = false;
      await updatedProd.save();
    }
    orderItems.push({
      productId: prod._id,
      productName: prod.name,
      unit: prod.unit,
      price: prod.price,
      quantity: qty,
      imageUrl: prod.imageUrl,
      barcode: prod.barcode,
      isFound: false,
      isUnavailable: false,
      packedScanned: false,
    });
  }

  let deliveryFee = store.deliveryFee ?? config.baseDeliveryFee;
  if (subtotal >= config.freeDeliveryThreshold) {
    deliveryFee = 0;
  }

  let discount = 0;
  let appliedPromo = null;
  if (promoCode) {
    const { voucher, discount: calcDiscount } = await computeVoucherDiscount({
      code: promoCode,
      subtotal,
      deliveryFee,
      storeId: store._id,
      userId: user._id,
    });
    discount = calcDiscount;
    appliedPromo = voucher.code;
    voucher.usedCount += 1;
    if (!voucher.usedByUsers.some((u) => u.toString() === user._id.toString())) {
      voucher.usedByUsers.push(user._id);
    }
    await voucher.save();
  }

  const total = Math.max(0, subtotal + deliveryFee - discount);
  const commissionRate = store.commissionRate ?? config.martCommissionRate;
  const platformCommission = Math.round((subtotal * commissionRate) / 100);
  const otpCode = generateNumericOtp(4);

  let orderNumber = generateOrderNumber('ORD');
  while (await Order.exists({ orderNumber })) {
    orderNumber = generateOrderNumber('ORD');
  }

  const order = await Order.create({
    orderNumber,
    customerId: user._id,
    customerName: user.displayName,
    customerPhone: user.phone || '+92 300 0000000',
    deliveryAddress,
    deliveryCoordinates: deliveryCoordinates || { lat: 31.4705, lng: 74.4098 },
    deliverySlot: deliverySlot || DELIVERY_SLOTS[0],
    deliveryNotes: deliveryNotes || '',
    storeId: store._id,
    storeName: store.name,
    storeAddress: store.address,
    storeCoordinates: { lat: store.latitude, lng: store.longitude },
    items: orderItems,
    status: ORDER_STATUS.PLACED,
    otpCode,
    subtotal,
    deliveryFee,
    serviceFee: 0,
    discount,
    promoCode: appliedPromo,
    platformCommission,
    riderBasePay: config.riderBasePay,
    total,
    paymentMethod: paymentMethod || PAYMENT_METHODS.COD,
    paymentStatus: PAYMENT_STATUS.PENDING,
    timeline: [
      {
        status: ORDER_STATUS.PLACED,
        title: 'Order Placed',
        subtitle: `Your order has been received by ${store.name}`,
        actorRole: ROLES.CUSTOMER,
      },
    ],
  });

  await PaymentTransaction.create({
    orderId: order._id,
    orderNumber: order.orderNumber,
    userId: user._id,
    method: order.paymentMethod,
    amount: total,
    status: PAYMENT_STATUS.PENDING,
  });

  await dispatchNotification({
    userId: user._id,
    title: '🛍️ Order Confirmed!',
    body: `Order #${order.orderNumber} placed at ${store.name}. Handover OTP: ${otpCode}`,
    type: 'order_confirmed',
    orderId: order._id,
  });

  if (store.ownerId) {
    await dispatchNotification({
      userId: store.ownerId,
      title: `🛒 New Order #${order.orderNumber}`,
      body: `${orderItems.length} items • Rs. ${total} from ${user.displayName}`,
      type: 'order',
      orderId: order._id,
    });
  }

  return order;
}

exports.placeOrder = asyncHandler(async (req, res) => {
  const {
    storeId,
    items: bodyItems,
    deliveryAddress,
    deliveryCoordinates,
    deliverySlot,
    deliveryNotes,
    promoCode,
    paymentMethod,
  } = req.body;

  const cart = await Cart.findOne({ userId: req.user._id });
  const rawItems = bodyItems?.length ? bodyItems : cart?.items || [];

  if (!rawItems.length) {
    throw new AppError('Cannot place an order with an empty cart', 400, 'EMPTY_CART');
  }

  const resolvedStoreId = normalizeStoreRef(storeId) || normalizeStoreRef(cart?.storeId);
  if (!resolvedStoreId) {
    throw new AppError('Store ID is required to place an order', 400, 'STORE_REQUIRED');
  }

  let store = await Store.findOne(idOrFieldQuery(resolvedStoreId, 'slug'));
  if (!store && cart?.storeId) {
    store = await Store.findById(cart.storeId);
  }
  if (!store) {
    throw new AppError('Partner store not found', 404, 'STORE_NOT_FOUND');
  }

  const config = await PlatformConfig.getSingleton();
  const order = await createSingleStoreOrder({
    user: req.user,
    store,
    rawItems,
    deliveryAddress,
    deliveryCoordinates,
    deliverySlot,
    deliveryNotes,
    promoCode,
    paymentMethod,
    config,
  });

  if (cart) {
    cart.items = cart.items.filter(
      (i) => (i.storeId || cart.storeId || '').toString() !== store._id.toString()
    );
    if (cart.items.length === 0) {
      cart.storeId = null;
      cart.storeSlug = null;
      cart.storeName = null;
    } else {
      cart.storeId = cart.items[0].storeId || null;
      cart.storeSlug = cart.items[0].storeSlug || null;
      cart.storeName = cart.items[0].storeName || null;
    }
    await cart.save();
  }

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Order placed successfully',
    data: { order: sanitizeOrderForCustomer(order) },
  });
});

// Multi-Vendor Checkout: splits mixed-mart cart into separate per-mart orders (each >= Rs. 500)
exports.placeBatchOrders = asyncHandler(async (req, res) => {
  const {
    items: bodyItems,
    deliveryAddress,
    deliveryCoordinates,
    deliverySlot,
    deliveryNotes,
    promoCode,
    paymentMethod,
  } = req.body;

  const cart = await Cart.findOne({ userId: req.user._id });
  const rawItems = bodyItems?.length ? bodyItems : cart?.items || [];

  if (!rawItems.length) {
    throw new AppError('Cannot place orders with an empty cart', 400, 'EMPTY_CART');
  }

  // Group items by authoritative MongoDB product storeId
  const groups = new Map();
  for (const raw of rawItems) {
    const pid = raw.productId || raw.id;
    const prod = await Product.findOne(idOrFieldQuery(pid, 'slug'));
    if (!prod) {
      throw new AppError(`Product ${pid} not found`, 404, 'PRODUCT_NOT_FOUND');
    }
    const qty = Number(raw.quantity || 1);
    if (!prod.isAvailable || prod.stock < qty) {
      throw new AppError(
        `"${prod.name}" is out of stock or has insufficient quantity`,
        400,
        'INSUFFICIENT_STOCK'
      );
    }
    const sKey = prod.storeId.toString();
    if (!groups.has(sKey)) {
      groups.set(sKey, { storeId: prod.storeId, items: [], subtotal: 0 });
    }
    const g = groups.get(sKey);
    g.items.push({ productId: prod._id, quantity: qty });
    g.subtotal += prod.price * qty;
  }

  // Validate ALL marts upfront (open status + Rs. 500 minimum per mart) before creating any order
  const resolvedGroups = [];
  for (const g of groups.values()) {
    const store = await Store.findById(g.storeId);
    if (!store) {
      throw new AppError('Partner store not found', 404, 'STORE_NOT_FOUND');
    }
    if (!store.isOpen) {
      throw new AppError(`${store.name} is currently closed and not accepting orders`, 400, 'STORE_CLOSED');
    }
    if (g.subtotal < MIN_STORE_ORDER_AMOUNT) {
      const remaining = Math.ceil(MIN_STORE_ORDER_AMOUNT - g.subtotal);
      throw new AppError(
        `Minimum order per mart is Rs. ${MIN_STORE_ORDER_AMOUNT}. Add Rs. ${remaining} more from ${store.name}.`,
        400,
        'MIN_ORDER_NOT_MET',
        {
          storeId: store._id,
          storeName: store.name,
          subtotal: g.subtotal,
          minOrderAmount: MIN_STORE_ORDER_AMOUNT,
          remaining,
        }
      );
    }
    resolvedGroups.push({ store, ...g });
  }

  // Apply optional promo code to highest-subtotal mart group
  let promoAssignedIdx = -1;
  if (promoCode && resolvedGroups.length > 0) {
    let maxSub = -1;
    resolvedGroups.forEach((rg, idx) => {
      if (rg.subtotal > maxSub) {
        maxSub = rg.subtotal;
        promoAssignedIdx = idx;
      }
    });
  }

  const config = await PlatformConfig.getSingleton();
  const createdOrders = [];
  for (let i = 0; i < resolvedGroups.length; i++) {
    const rg = resolvedGroups[i];
    const ord = await createSingleStoreOrder({
      user: req.user,
      store: rg.store,
      rawItems: rg.items,
      deliveryAddress,
      deliveryCoordinates,
      deliverySlot,
      deliveryNotes,
      promoCode: i === promoAssignedIdx ? promoCode : null,
      paymentMethod,
      config,
    });
    createdOrders.push(sanitizeOrderForCustomer(ord));
  }

  if (cart) {
    cart.items = [];
    cart.storeId = null;
    cart.storeSlug = null;
    cart.storeName = null;
    await cart.save();
  }

  const grandTotal = createdOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  return sendSuccess(res, {
    statusCode: 201,
    message:
      createdOrders.length > 1
        ? `${createdOrders.length} separate mart orders placed successfully`
        : 'Order placed successfully',
    data: {
      orders: createdOrders,
      order: createdOrders[0],
      orderCount: createdOrders.length,
      grandTotal,
    },
  });
});

exports.getMyOrders = asyncHandler(async (req, res) => {
  const { tab, status } = req.query;
  const filter = { customerId: req.user._id };

  if (tab === 'active') {
    filter.status = { $in: ACTIVE_ORDER_STATUSES };
  } else if (tab === 'past') {
    filter.status = { $in: [ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED] };
  } else if (status) {
    filter.status = status;
  }

  const orders = await Order.find(filter).sort({ createdAt: -1 });
  return sendSuccess(res, {
    message: 'Orders retrieved',
    data: {
      orders: orders.map(sanitizeOrderForCustomer),
    },
  });
});

async function findAuthorizedCustomerOrder(idOrNumber, user) {
  const order = await Order.findOne(idOrFieldQuery(idOrNumber, 'orderNumber'));
  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  const isOwner = order.customerId.toString() === user._id.toString();
  const isAssignedRider = order.riderId && order.riderId.toString() === user._id.toString();
  const isAdmin = user.role === ROLES.ADMIN;
  const isStoreOwner = user.role === ROLES.SHOPKEEPER && user.storeId?.toString() === order.storeId.toString();

  if (!isOwner && !isAssignedRider && !isAdmin && !isStoreOwner) {
    throw new AppError('You do not have permission to view this order', 403, 'FORBIDDEN');
  }
  return order;
}

exports.getOrderById = asyncHandler(async (req, res) => {
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);
  const data = sanitizeOrderForCustomer(order);
  if (req.user.role === ROLES.RIDER) {
    delete data.otpCode;
  }
  return sendSuccess(res, {
    message: 'Order details retrieved',
    data: { order: data },
  });
});

exports.trackOrder = asyncHandler(async (req, res) => {
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);

  const riderLat = order.riderLocation?.lat || order.storeCoordinates.lat;
  const riderLng = order.riderLocation?.lng || order.storeCoordinates.lng;
  const destLat = order.deliveryCoordinates.lat;
  const destLng = order.deliveryCoordinates.lng;

  const remainingDistanceKm = calcDistanceKm(riderLat, riderLng, destLat, destLng);
  const pendingSubstitutions = order.items
    .filter((i) => i.substitution && i.substitution.status === SUBSTITUTION_STATUS.PENDING)
    .map((i) => ({ itemId: i._id, ...i.substitution.toObject() }));

  return sendSuccess(res, {
    message: 'Live order tracking retrieved',
    data: {
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status] || order.status,
      otpCode: req.user.role === ROLES.CUSTOMER || req.user.role === ROLES.ADMIN ? order.otpCode : undefined,
      store: {
        name: order.storeName,
        address: order.storeAddress,
        coordinates: order.storeCoordinates,
      },
      destination: {
        address: order.deliveryAddress,
        coordinates: order.deliveryCoordinates,
      },
      rider: order.riderId
        ? {
            id: order.riderId,
            name: order.riderName,
            phone: order.riderPhone,
            vehicle: order.riderVehicle,
            location: { lat: riderLat, lng: riderLng },
          }
        : null,
      remainingDistanceKm,
      eta: estimateDeliveryEta(remainingDistanceKm),
      pendingSubstitutions,
      timeline: order.timeline,
    },
  });
});

exports.respondToSubstitution = asyncHandler(async (req, res) => {
  const { action } = req.body; // 'approve' | 'decline'
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);
  if (order.customerId.toString() !== req.user._id.toString()) {
    throw new AppError('Only the customer can respond to substitutions', 403, 'FORBIDDEN');
  }

  const targetItem = order.items.find(
    (item) =>
      item.substitution && item.substitution._id.toString() === req.params.subId
  );
  if (!targetItem) {
    throw new AppError('Substitution proposal not found', 404, 'SUBSTITUTION_NOT_FOUND');
  }
  if (targetItem.substitution.status !== SUBSTITUTION_STATUS.PENDING) {
    throw new AppError('Substitution has already been resolved', 400, 'ALREADY_RESOLVED');
  }

  if (action === 'approve') {
    targetItem.substitution.status = SUBSTITUTION_STATUS.APPROVED;
    targetItem.substitution.respondedAt = new Date();
    targetItem.productId = targetItem.substitution.replacementProductId || targetItem.productId;
    targetItem.productName = targetItem.substitution.replacementProductName;
    targetItem.price = targetItem.substitution.replacementPrice;
    targetItem.unit = targetItem.substitution.replacementUnit;
    if (targetItem.substitution.replacementImageUrl) {
      targetItem.imageUrl = targetItem.substitution.replacementImageUrl;
    }
    targetItem.isUnavailable = false;
    targetItem.isFound = true;
  } else {
    targetItem.substitution.status = SUBSTITUTION_STATUS.REJECTED;
    targetItem.substitution.respondedAt = new Date();
    targetItem.isUnavailable = true;
    targetItem.quantity = 0;
  }

  const newSubtotal = order.items.reduce(
    (sum, i) => sum + (i.quantity > 0 ? i.price * i.quantity : 0),
    0
  );
  order.subtotal = newSubtotal;
  order.total = Math.max(0, newSubtotal + order.deliveryFee + order.serviceFee - order.discount);

  order.timeline.push({
    status: order.status,
    title: action === 'approve' ? 'Substitution Approved' : 'Substitution Declined',
    subtitle:
      action === 'approve'
        ? `Customer approved ${targetItem.substitution.replacementProductName}`
        : `Customer declined replacement for ${targetItem.substitution.originalProductName}`,
    actorRole: ROLES.CUSTOMER,
  });

  await order.save();

  if (order.riderId) {
    await dispatchNotification({
      userId: order.riderId,
      title: action === 'approve' ? '✓ Replacement Approved' : '✕ Replacement Declined',
      body: `Customer ${action}d substitution on order #${order.orderNumber}`,
      type: 'substitution',
      orderId: order._id,
    });
  }

  return sendSuccess(res, {
    message:
      action === 'approve'
        ? 'Replacement approved! Rider notified.'
        : 'Replacement declined. Item removed from bill.',
    data: { order: sanitizeOrderForCustomer(order) },
  });
});

exports.confirmDelivery = asyncHandler(async (req, res) => {
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);
  if (order.customerId.toString() !== req.user._id.toString()) {
    throw new AppError('Only the customer can confirm delivery', 403, 'FORBIDDEN');
  }

  order.deliveryConfirmedByCustomer = true;
  if (order.status !== ORDER_STATUS.DELIVERED) {
    order.status = ORDER_STATUS.DELIVERED;
    order.deliveredAt = new Date();
    order.timeline.push({
      status: ORDER_STATUS.DELIVERED,
      title: 'Delivered & Confirmed',
      subtitle: 'Customer confirmed receipt of all items',
      actorRole: ROLES.CUSTOMER,
    });
  }
  await order.save();

  return sendSuccess(res, {
    message: 'Delivery confirmed! Thank you for ordering with InstaGrocery.',
    data: { order: sanitizeOrderForCustomer(order) },
  });
});

exports.cancelOrder = asyncHandler(async (req, res) => {
  const { reason, comment } = req.body;
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);

  if (
    [ORDER_STATUS.OUT_FOR_DELIVERY, ORDER_STATUS.ARRIVED_AT_DOOR, ORDER_STATUS.DELIVERED].includes(
      order.status
    )
  ) {
    throw new AppError(
      'Order is already out for delivery or completed and cannot be self-cancelled',
      400,
      'CANNOT_CANCEL'
    );
  }
  if (order.status === ORDER_STATUS.CANCELLED) {
    throw new AppError('Order is already cancelled', 400, 'ALREADY_CANCELLED');
  }

  // Restore inventory stock
  for (const item of order.items) {
    if (item.quantity > 0) {
      await Product.findByIdAndUpdate(item.productId, {
        $inc: { stock: item.quantity },
        $set: { isAvailable: true },
      });
    }
  }

  order.status = ORDER_STATUS.CANCELLED;
  if (order.paymentStatus === PAYMENT_STATUS.PAID) {
    order.paymentStatus = PAYMENT_STATUS.REFUNDED;
  }
  order.cancellation = {
    reason: reason || 'Customer requested cancellation',
    comment: comment || '',
    cancelledByRole: req.user.role,
    cancelledAt: new Date(),
  };
  order.timeline.push({
    status: ORDER_STATUS.CANCELLED,
    title: 'Order Cancelled',
    subtitle: reason || 'Cancelled by customer',
    actorRole: req.user.role,
  });

  await order.save();

  return sendSuccess(res, {
    message: 'Order cancelled successfully',
    data: { order: sanitizeOrderForCustomer(order) },
  });
});

exports.requestReturn = asyncHandler(async (req, res) => {
  const { itemIds, reason, refundMethod, notes, photoUrls } = req.body;
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);

  if (order.status !== ORDER_STATUS.DELIVERED) {
    throw new AppError('Returns can only be requested for delivered orders', 400, 'NOT_DELIVERED');
  }

  order.returnRequest = {
    itemIds: itemIds || [],
    reason,
    refundMethod: refundMethod || 'Original Payment Method',
    notes: notes || '',
    photoUrls: photoUrls || [],
    status: 'pending',
    requestedAt: new Date(),
  };
  await order.save();

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Return request submitted successfully',
    data: { returnRequest: order.returnRequest },
  });
});

exports.getOrderReceipt = asyncHandler(async (req, res) => {
  const order = await findAuthorizedCustomerOrder(req.params.id, req.user);
  const store = await Store.findById(order.storeId).lean();

  return sendSuccess(res, {
    message: 'Sales receipt retrieved',
    data: {
      receiptNumber: order.receipt?.receiptNumber || `RC-${order.orderNumber}`,
      orderNumber: order.orderNumber,
      storeName: order.storeName,
      storeAddress: order.storeAddress,
      storePhone: store?.phone || '(042) 111-468-429',
      strnNumber: store?.strnNumber || '32-77-8761-002-19',
      ntnNumber: store?.ntnNumber || '4120938-1',
      cashierName: order.receipt?.cashierName || 'Packer & Cashier #03',
      receiptImageUrl: order.receipt?.imageUrl || '',
      registerAmount: order.receipt?.registerAmount ?? null,
      appBilledAmount: order.receipt?.appBilledAmount ?? order.subtotal,
      customerName: order.customerName,
      deliveryAddress: order.deliveryAddress,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status] || order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      items: order.items
        .filter((i) => i.quantity > 0)
        .map((i) => ({
          name: i.productName,
          rate: i.price,
          qty: i.quantity,
          subtotal: i.price * i.quantity,
        })),
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      discount: order.discount,
      total: order.total,
      auditStatus: order.receipt?.auditStatus || 'none',
      generatedAt: order.receipt?.generatedAt || order.createdAt,
    },
  });
});
