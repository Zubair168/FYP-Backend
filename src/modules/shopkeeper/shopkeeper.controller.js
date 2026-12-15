const mongoose = require('mongoose');
const { parse } = require('csv-parse/sync');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { uploadImageBuffer } = require('../../config/cloudinary');
const { logAudit } = require('../../utils/auditLogger');
const { dispatchNotification } = require('../../utils/notificationDispatcher');
const { idOrFieldQuery } = require('../../utils/objectId');
const { ROLES, ORDER_STATUS, ACTIVE_ORDER_STATUSES } = require('../../constants/enums');
const Store = require('../../models/Store');
const Product = require('../../models/Product');
const Order = require('../../models/Order');
const PlatformConfig = require('../../models/PlatformConfig');

async function getOwnedStore(user, overrideStoreId = null) {
  let store = null;
  if (user.role === ROLES.ADMIN && overrideStoreId) {
    store = await Store.findById(overrideStoreId);
  } else if (user.storeId) {
    store = await Store.findById(user.storeId);
  } else {
    store = await Store.findOne({ ownerId: user._id });
  }
  if (!store) {
    throw new AppError('No store associated with this shopkeeper account', 404, 'STORE_NOT_FOUND');
  }
  return store;
}

exports.getMyStore = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user, req.query.storeId);
  const [productsCount, activeOrdersCount] = await Promise.all([
    Product.countDocuments({ storeId: store._id }),
    Order.countDocuments({ storeId: store._id, status: { $in: ACTIVE_ORDER_STATUSES } }),
  ]);

  return sendSuccess(res, {
    message: 'Shopkeeper store overview retrieved',
    data: {
      store,
      stats: {
        productsCount,
        activeOrdersCount,
      },
    },
  });
});

exports.toggleStoreStatus = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user, req.body.storeId);
  const nextStatus =
    typeof req.body.isOpen === 'boolean' ? req.body.isOpen : !store.isOpen;
  store.isOpen = nextStatus;
  await store.save();

  return sendSuccess(res, {
    message: `Store is now ${store.isOpen ? 'OPEN' : 'CLOSED'}`,
    data: { store },
  });
});

exports.updateStoreProfile = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user);
  const allowed = [
    'openingHours',
    'deliveryRadiusKm',
    'phone',
    'raastId',
    'deliveryFee',
    'deliveryTime',
    'categories',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      store[key] = req.body[key];
    }
  }
  await store.save();

  return sendSuccess(res, {
    message: 'Store operating details updated',
    data: { store },
  });
});

exports.getStoreProducts = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user, req.query.storeId);
  const { q, category, inStock } = req.query;
  const filter = { storeId: store._id };

  if (category && category !== 'All') {
    filter.category = new RegExp(category, 'i');
  }
  if (inStock === 'true') filter.isAvailable = true;
  if (inStock === 'false') filter.isAvailable = false;
  if (q) {
    filter.$or = [
      { name: new RegExp(q, 'i') },
      { barcode: new RegExp(q, 'i') },
      { category: new RegExp(q, 'i') },
    ];
  }

  const products = await Product.find(filter).sort({ createdAt: -1 });
  return sendSuccess(res, {
    message: 'Store inventory retrieved',
    data: { products },
  });
});

exports.createProduct = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user);
  const data = { ...req.body };

  if (req.file) {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      folder: 'products',
      baseUrl,
    });
    data.imageUrl = uploaded.url;
  }

  const stock = Number(data.stock ?? 20);
  const isAvailable =
    data.isAvailable !== undefined
      ? Boolean(data.isAvailable === true || data.isAvailable === 'true') && stock > 0
      : stock > 0;

  const slug = `prod_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const product = await Product.create({
    slug,
    storeId: store._id,
    storeSlug: store.slug,
    name: data.name,
    category: data.category,
    subcategory: data.subcategory || 'All',
    brand: data.brand || 'Local Brand',
    price: Number(data.price),
    originalPrice: data.originalPrice ? Number(data.originalPrice) : null,
    unit: data.unit || '1 kg',
    stock,
    isAvailable,
    barcode: data.barcode || `8964000${Date.now().toString().slice(-6)}`,
    imageUrl: data.imageUrl || '',
    description: data.description || `${data.name} (${data.unit || '1 unit'}) from ${store.name}`,
    shelfLocation: data.shelfLocation || 'Main Grocery Aisle',
  });

  await logAudit({
    actorId: req.user._id,
    actorName: `Store Manager (${store.name})`,
    actorRole: req.user.role,
    event: `Added product SKU "${product.name}" (Rs. ${product.price})`,
    category: 'Catalog',
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Product added to mart inventory',
    data: { product },
  });
});

exports.updateProduct = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user);
  const product = await Product.findOne({
    ...idOrFieldQuery(req.params.id, 'slug'),
    storeId: store._id,
  });

  if (!product) {
    throw new AppError('Product not found in your store inventory', 404, 'PRODUCT_NOT_FOUND');
  }

  const updates = { ...req.body };
  if (req.file) {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      folder: 'products',
      baseUrl,
    });
    updates.imageUrl = uploaded.url;
  }

  if (updates.price !== undefined) updates.price = Number(updates.price);
  if (updates.stock !== undefined) {
    updates.stock = Number(updates.stock);
    if (updates.stock === 0) updates.isAvailable = false;
  }
  if (updates.isAvailable !== undefined) {
    updates.isAvailable = updates.isAvailable === true || updates.isAvailable === 'true';
  }

  Object.assign(product, updates);
  await product.save();

  return sendSuccess(res, {
    message: 'Product updated successfully',
    data: { product },
  });
});

exports.deleteProduct = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user);
  const deleted = await Product.findOneAndDelete({
    ...idOrFieldQuery(req.params.id, 'slug'),
    storeId: store._id,
  });

  if (!deleted) {
    throw new AppError('Product not found in your store inventory', 404, 'PRODUCT_NOT_FOUND');
  }

  return sendSuccess(res, {
    message: `"${deleted.name}" removed from store catalog`,
  });
});

exports.bulkCsvUpload = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user);
  let records = [];

  if (req.file) {
    const csvText = req.file.buffer.toString('utf8');
    records = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
  } else if (Array.isArray(req.body.rows)) {
    records = req.body.rows;
  } else if (typeof req.body.csvText === 'string') {
    records = parse(req.body.csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
  } else {
    throw new AppError(
      'Provide a CSV file (field "file") or JSON "rows" array with columns: title, category, price_pkr, unit, stock_qty, barcode, image_url',
      400,
      'CSV_REQUIRED'
    );
  }

  if (!records.length) {
    throw new AppError('CSV contains no product rows', 400, 'EMPTY_CSV');
  }

  const imported = [];
  for (const row of records) {
    const title = row.title || row.name;
    const price = Number(row.price_pkr ?? row.price);
    if (!title || Number.isNaN(price)) continue;

    const stock = Number(row.stock_qty ?? row.stock ?? 20);
    const barcode = String(row.barcode || `8964000${Math.floor(100000 + Math.random() * 899999)}`);

    const existing = await Product.findOne({ storeId: store._id, barcode });
    if (existing) {
      existing.name = title;
      existing.category = row.category || existing.category;
      existing.price = price;
      existing.unit = row.unit || existing.unit;
      existing.stock = stock;
      existing.isAvailable = stock > 0;
      if (row.image_url || row.imageUrl) {
        existing.imageUrl = row.image_url || row.imageUrl;
      }
      await existing.save();
      imported.push(existing);
    } else {
      const created = await Product.create({
        slug: `prod_csv_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        storeId: store._id,
        storeSlug: store.slug,
        name: title,
        category: row.category || 'Grocery',
        price,
        unit: row.unit || '1 Pack',
        stock,
        isAvailable: stock > 0,
        barcode,
        imageUrl: row.image_url || row.imageUrl || '',
        description: `${title} (${row.unit || '1 Pack'})`,
      });
      imported.push(created);
    }
  }

  await logAudit({
    actorId: req.user._id,
    actorName: `Store Manager (${store.name})`,
    actorRole: req.user.role,
    event: `Bulk CSV imported ${imported.length} grocery SKUs into ${store.name}`,
    category: 'Catalog',
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: `Imported ${imported.length} products into ${store.name} catalog`,
    data: { count: imported.length, products: imported },
  });
});

exports.getStoreOrders = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user, req.query.storeId);
  const filter = { storeId: store._id };
  if (req.query.status) {
    filter.status = req.query.status;
  }
  const orders = await Order.find(filter).sort({ createdAt: -1 });
  return sendSuccess(res, {
    message: 'Store orders retrieved',
    data: { orders },
  });
});

async function resolveStoreOrder(orderId, user) {
  const store = await getOwnedStore(user);
  const order = await Order.findOne({
    ...idOrFieldQuery(orderId, 'orderNumber'),
    storeId: store._id,
  });
  if (!order) {
    throw new AppError('Order not found for your store', 404, 'ORDER_NOT_FOUND');
  }
  return { order, store };
}

exports.getStoreOrderDetails = asyncHandler(async (req, res) => {
  const { order } = await resolveStoreOrder(req.params.id, req.user);
  return sendSuccess(res, {
    message: 'Store order details retrieved',
    data: { order },
  });
});

exports.modifyOrderItems = asyncHandler(async (req, res) => {
  const { order, store } = await resolveStoreOrder(req.params.id, req.user);
  const { items } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError('Modified order must retain at least 1 item', 400, 'EMPTY_ITEMS');
  }

  const rebuiltItems = [];
  let subtotal = 0;

  for (const raw of items) {
    const prod = raw.productId
      ? await Product.findOne({ _id: raw.productId, storeId: store._id })
      : null;

    const price = Number(raw.price ?? prod?.price ?? 0);
    const qty = Number(raw.quantity ?? 1);
    if (qty <= 0) continue;

    subtotal += price * qty;
    rebuiltItems.push({
      productId: prod?._id || raw.productId || new mongoose.Types.ObjectId(),
      productName: raw.productName || prod?.name || 'Grocery Item',
      unit: raw.unit || prod?.unit || '1 unit',
      price,
      quantity: qty,
      imageUrl: raw.imageUrl || prod?.imageUrl || '',
      barcode: raw.barcode || prod?.barcode || '',
      isFound: Boolean(raw.isFound),
      packedScanned: Boolean(raw.packedScanned),
    });
  }

  if (!rebuiltItems.length) {
    throw new AppError('At least one valid item with quantity > 0 is required', 400, 'EMPTY_ITEMS');
  }

  order.items = rebuiltItems;
  order.subtotal = subtotal;
  order.total = Math.max(0, subtotal + order.deliveryFee + order.serviceFee - order.discount);
  order.status = ORDER_STATUS.UPDATED_STORE_MOD;
  order.timeline.push({
    status: ORDER_STATUS.UPDATED_STORE_MOD,
    title: 'Updated (Store Mod)',
    subtitle: `${store.name} adjusted order items per customer request`,
    actorRole: ROLES.SHOPKEEPER,
  });
  await order.save();

  await dispatchNotification({
    userId: order.customerId,
    title: `📝 Order #${order.orderNumber} Updated`,
    body: `${store.name} updated your order items. New total: Rs. ${order.total}`,
    type: 'order',
    orderId: order._id,
  });

  if (order.riderId) {
    await dispatchNotification({
      userId: order.riderId,
      title: `📝 Order #${order.orderNumber} Modified by Store`,
      body: 'Updated item list is ready in your checklist.',
      type: 'order',
      orderId: order._id,
    });
  }

  return sendSuccess(res, {
    message: `Order ${order.orderNumber} updated! Customer and rider notified.`,
    data: { order },
  });
});

exports.scanPackingItem = asyncHandler(async (req, res) => {
  const { order } = await resolveStoreOrder(req.params.id, req.user);
  const { barcode, itemId, verifyAll } = req.body;

  if (verifyAll) {
    order.items.forEach((item) => {
      item.packedScanned = true;
    });
  } else {
    const target = order.items.find(
      (i) =>
        (itemId && (i._id.toString() === itemId || i.productId.toString() === itemId)) ||
        (barcode && i.barcode === barcode)
    );
    if (!target) {
      throw new AppError('Item or barcode does not match this order', 400, 'BARCODE_MISMATCH');
    }
    target.packedScanned = !target.packedScanned || Boolean(barcode);
  }

  if (order.status === ORDER_STATUS.PLACED || order.status === ORDER_STATUS.CONFIRMED) {
    order.status = ORDER_STATUS.PREPARING;
  }
  await order.save();

  return sendSuccess(res, {
    message: verifyAll ? 'All order items verified and packed' : 'Packing scan updated',
    data: { order },
  });
});

exports.generateStoreReceipt = asyncHandler(async (req, res) => {
  const { order, store } = await resolveStoreOrder(req.params.id, req.user);
  let receiptImageUrl = req.body.imageUrl || '';

  if (req.file) {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      folder: 'receipts',
      baseUrl,
    });
    receiptImageUrl = uploaded.url;
  }

  const receiptNumber = req.body.receiptNumber || `RC-${order.orderNumber.replace('ORD-', '')}`;
  order.receipt = {
    receiptNumber,
    cashierName: req.body.cashierName || `${store.name} Packer & Cashier`,
    imageUrl: receiptImageUrl,
    registerAmount: Number(req.body.registerAmount ?? order.subtotal),
    appBilledAmount: order.subtotal,
    auditStatus: 'pending',
    generatedAt: new Date(),
  };

  if (order.status !== ORDER_STATUS.OUT_FOR_DELIVERY && order.status !== ORDER_STATUS.DELIVERED) {
    order.status = ORDER_STATUS.READY_FOR_PICKUP;
    order.timeline.push({
      status: ORDER_STATUS.READY_FOR_PICKUP,
      title: 'Ready for Pickup',
      subtitle: `Store tax receipt #${receiptNumber} generated`,
      actorRole: ROLES.SHOPKEEPER,
    });
  }

  await order.save();

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Store register receipt generated & order marked ready for pickup',
    data: { order, receipt: order.receipt },
  });
});

exports.updateStoreOrderStatus = asyncHandler(async (req, res) => {
  const { order } = await resolveStoreOrder(req.params.id, req.user);
  const { status } = req.body;

  const allowed = [
    ORDER_STATUS.CONFIRMED,
    ORDER_STATUS.PREPARING,
    ORDER_STATUS.READY_FOR_PICKUP,
    ORDER_STATUS.OUT_FOR_DELIVERY,
  ];
  if (!allowed.includes(status)) {
    throw new AppError(`Invalid shopkeeper transition status: ${status}`, 400, 'INVALID_STATUS');
  }

  order.status = status;
  order.timeline.push({
    status,
    title: status === ORDER_STATUS.READY_FOR_PICKUP ? 'Ready for Pickup' : 'Order Updated by Mart',
    subtitle: `Status updated by ${order.storeName}`,
    actorRole: ROLES.SHOPKEEPER,
  });
  await order.save();

  await dispatchNotification({
    userId: order.customerId,
    title: `🏪 Order #${order.orderNumber} Update`,
    body: `Status at ${order.storeName} is now: ${status.replace(/_/g, ' ')}`,
    type: 'order',
    orderId: order._id,
  });

  return sendSuccess(res, {
    message: `Order status updated to ${status}`,
    data: { order },
  });
});

exports.getStorePayouts = asyncHandler(async (req, res) => {
  const store = await getOwnedStore(req.user, req.query.storeId);
  const config = await PlatformConfig.getSingleton();
  const commissionRate = store.commissionRate ?? config.martCommissionRate;

  const settledOrders = await Order.find({
    storeId: store._id,
    status: ORDER_STATUS.DELIVERED,
  })
    .sort({ deliveredAt: -1 })
    .lean();

  const grossSales = settledOrders.reduce((sum, o) => sum + (o.subtotal || 0), 0);
  const platformCommission = Math.round((grossSales * commissionRate) / 100);
  const netPayout = grossSales - platformCommission;

  return sendSuccess(res, {
    message: 'Store payouts retrieved',
    data: {
      store: {
        id: store._id,
        name: store.name,
        raastId: store.raastId,
        openingHours: store.openingHours,
        deliveryRadiusKm: store.deliveryRadiusKm,
        phone: store.phone,
        address: store.address,
      },
      summary: {
        grossSales,
        commissionRate,
        platformCommission,
        netPayout,
        settledOrdersCount: settledOrders.length,
      },
      settledOrders,
    },
  });
});
