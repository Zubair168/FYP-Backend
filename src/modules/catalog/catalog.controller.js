const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { calcDistanceKm } = require('../../utils/geo');
const { isObjectId: isValidObjectId, idOrFieldQuery } = require('../../utils/objectId');
const { KYC_STATUS } = require('../../constants/enums');
const Category = require('../../models/Category');
const Store = require('../../models/Store');
const Product = require('../../models/Product');
const Review = require('../../models/Review');
const Wishlist = require('../../models/Wishlist');
const SearchHistory = require('../../models/SearchHistory');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveStore(idOrSlug) {
  const store = await Store.findOne(idOrFieldQuery(idOrSlug, 'slug'));
  if (!store) {
    throw new AppError('Store not found', 404, 'STORE_NOT_FOUND');
  }
  return store;
}

async function resolveProduct(idOrSlug) {
  const product = await Product.findOne(idOrFieldQuery(idOrSlug, 'slug'));
  if (!product) {
    throw new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
  }
  return product;
}

exports.getCategories = asyncHandler(async (req, res) => {
  const categories = await Category.find({ isActive: true }).sort({ displayOrder: 1 }).lean();
  const counts = await Product.aggregate([
    { $match: { isAvailable: true } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(counts.map((c) => [c._id, c.count]));

  const data = categories.map((cat) => ({
    ...cat,
    productCount: countMap[cat.name] || 0,
  }));

  return sendSuccess(res, {
    message: 'Categories retrieved',
    data: { categories: data },
  });
});

exports.getStores = asyncHandler(async (req, res) => {
  const { search, filter, storeType, category, lat, lng } = req.query;
  const query = {
    isActive: true,
    kycStatus: KYC_STATUS.APPROVED,
  };

  if (storeType && storeType !== 'All') {
    query.storeType = storeType;
  }
  if (category && category !== 'All') {
    query.categories = { $in: [new RegExp(category, 'i')] };
  }
  if (search) {
    query.$or = [
      { name: new RegExp(search, 'i') },
      { address: new RegExp(search, 'i') },
      { categories: new RegExp(search, 'i') },
    ];
  }

  if (filter === 'open_now') query.isOpen = true;
  if (filter === 'top_rated') query.rating = { $gte: 4.8 };
  if (filter === 'low_delivery') query.deliveryFee = { $lte: 100 };
  if (filter === 'express') {
    query.deliveryTime = { $regex: /(15-25|20)/i };
  }

  const [stores, productCounts] = await Promise.all([
    Store.find(query).sort({ rating: -1, reviewCount: -1 }).lean(),
    Product.aggregate([
      { $match: { isAvailable: true } },
      { $group: { _id: '$storeId', count: { $sum: 1 } } },
    ]),
  ]);
  const productCountMap = Object.fromEntries(
    productCounts.map((p) => [p._id.toString(), p.count])
  );

  const userLat = lat ? parseFloat(lat) : null;
  const userLng = lng ? parseFloat(lng) : null;

  const enriched = stores.map((s) => {
    let distanceKm = null;
    if (userLat != null && userLng != null && !Number.isNaN(userLat) && !Number.isNaN(userLng)) {
      distanceKm = calcDistanceKm(userLat, userLng, s.latitude, s.longitude);
    }
    return {
      ...s,
      productsCount: productCountMap[s._id.toString()] || 0,
      distanceKm,
      distance: distanceKm != null ? `${distanceKm.toFixed(1)} km` : '1.8 km',
      followerCount: s.followerIds?.length || 0,
      isFollowing: req.user
        ? (s.followerIds || []).some((fid) => fid.toString() === req.user._id.toString())
        : false,
    };
  });

  return sendSuccess(res, {
    message: 'Stores retrieved',
    data: { stores: enriched },
  });
});

exports.getStoreById = asyncHandler(async (req, res) => {
  const store = await resolveStore(req.params.id);
  const productsCount = await Product.countDocuments({ storeId: store._id, isAvailable: true });
  const isFollowing = req.user
    ? store.followerIds.some((fid) => fid.toString() === req.user._id.toString())
    : false;

  return sendSuccess(res, {
    message: 'Store details retrieved',
    data: {
      store: {
        ...store.toObject(),
        followerCount: store.followerIds.length,
        isFollowing,
        productsCount,
      },
    },
  });
});

exports.getStoreCatalog = asyncHandler(async (req, res) => {
  const store = await resolveStore(req.params.id);
  const { category, subcategory, q, onSale, sort = 'popular', page = 1, limit = 30 } = req.query;

  const filter = { storeId: store._id };
  const andClauses = [];
  if (category && category !== 'All' && category !== 'All Products') {
    filter.category = new RegExp(`^${escapeRegex(category)}$`, 'i');
  }
  if (subcategory && subcategory !== 'All') {
    andClauses.push({
      $or: [
        { subcategory: new RegExp(`^${escapeRegex(subcategory)}$`, 'i') },
        { category: new RegExp(`^${escapeRegex(subcategory)}$`, 'i') },
      ],
    });
  }
  if (q) {
    const safeQ = new RegExp(escapeRegex(q), 'i');
    andClauses.push({
      $or: [
        { name: safeQ },
        { category: safeQ },
        { subcategory: safeQ },
        { brand: safeQ },
        { description: safeQ },
      ],
    });
  }
  if (andClauses.length) {
    filter.$and = andClauses;
  }
  if (onSale === 'true') {
    filter.originalPrice = { $gt: 0 };
    filter.$expr = { $gt: ['$originalPrice', '$price'] };
  }

  const sortMap = {
    popular: { rating: -1, createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    rating: { rating: -1 },
    newest: { createdAt: -1 },
  };

  const parsedPage = Math.max(Number(page) || 1, 1);
  const parsedLimit = Math.min(Math.max(Number(limit) || 30, 1), 500);
  const skip = (parsedPage - 1) * parsedLimit;
  const [products, total] = await Promise.all([
    Product.find(filter).sort(sortMap[sort] || sortMap.popular).skip(skip).limit(parsedLimit),
    Product.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: 'Store catalog retrieved',
    data: { store, products },
    meta: { total, page: parsedPage, limit: parsedLimit },
  });
});

exports.followStore = asyncHandler(async (req, res) => {
  const store = await resolveStore(req.params.id);
  await Store.findByIdAndUpdate(store._id, {
    $addToSet: { followerIds: req.user._id },
  });
  return sendSuccess(res, {
    message: `Following ${store.name}`,
    data: { isFollowing: true },
  });
});

exports.unfollowStore = asyncHandler(async (req, res) => {
  const store = await resolveStore(req.params.id);
  await Store.findByIdAndUpdate(store._id, {
    $pull: { followerIds: req.user._id },
  });
  return sendSuccess(res, {
    message: `Unfollowed ${store.name}`,
    data: { isFollowing: false },
  });
});

exports.getProducts = asyncHandler(async (req, res) => {
  const {
    q,
    category,
    storeId,
    minPrice,
    maxPrice,
    minRating,
    onSale,
    inStock,
    sort = 'popular',
    page = 1,
    limit = 30,
  } = req.query;

  const filter = {};
  if (storeId && storeId !== 'all') {
    if (isValidObjectId(storeId)) {
      filter.storeId = storeId;
    } else {
      filter.storeSlug = storeId;
    }
  }
  if (category && category !== 'All') {
    filter.category = new RegExp(`^${escapeRegex(category)}$`, 'i');
  }
  if (q) {
    const safeQ = new RegExp(escapeRegex(q), 'i');
    filter.$or = [
      { name: safeQ },
      { category: safeQ },
      { subcategory: safeQ },
      { description: safeQ },
      { brand: safeQ },
    ];
  }
  if (minPrice || maxPrice) {
    filter.price = {};
    if (minPrice) filter.price.$gte = Number(minPrice);
    if (maxPrice) filter.price.$lte = Number(maxPrice);
  }
  if (minRating) {
    filter.rating = { $gte: Number(minRating) };
  }
  if (inStock === 'true') {
    filter.isAvailable = true;
    filter.stock = { $gt: 0 };
  }
  if (onSale === 'true') {
    filter.$expr = { $gt: ['$originalPrice', '$price'] };
  }

  const sortMap = {
    popular: { rating: -1, createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    rating: { rating: -1 },
    newest: { createdAt: -1 },
  };

  const parsedPage = Math.max(Number(page) || 1, 1);
  const parsedLimit = Math.min(Math.max(Number(limit) || 30, 1), 500);
  const skip = (parsedPage - 1) * parsedLimit;
  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('storeId', 'name slug deliveryTime deliveryFee isOpen')
      .sort(sortMap[sort] || sortMap.popular)
      .skip(skip)
      .limit(parsedLimit),
    Product.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: 'Products retrieved',
    data: { products },
    meta: { total, page: parsedPage, limit: parsedLimit },
  });
});

exports.lookupByBarcode = asyncHandler(async (req, res) => {
  const { barcode } = req.params;
  const products = await Product.find({ barcode })
    .populate('storeId', 'name slug address deliveryTime isOpen')
    .lean();

  if (!products.length) {
    throw new AppError(
      `No grocery product found matching barcode ${barcode}`,
      404,
      'BARCODE_NOT_FOUND'
    );
  }

  return sendSuccess(res, {
    message: 'Barcode product matched',
    data: {
      product: products[0],
      matches: products,
    },
  });
});

exports.compareProducts = asyncHandler(async (req, res) => {
  const rawIds = String(req.query.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawIds.length < 2) {
    throw new AppError('Provide at least two product IDs or slugs to compare', 400, 'BAD_REQUEST');
  }

  const objectIds = rawIds.filter(isValidObjectId);
  const slugs = rawIds.filter((x) => !isValidObjectId(x));

  const products = await Product.find({
    $or: [
      ...(objectIds.length ? [{ _id: { $in: objectIds } }] : []),
      ...(slugs.length ? [{ slug: { $in: slugs } }] : []),
    ],
  }).populate('storeId', 'name slug deliveryTime');

  return sendSuccess(res, {
    message: 'Product comparison retrieved',
    data: { products },
  });
});

exports.getProductById = asyncHandler(async (req, res) => {
  const product = await resolveProduct(req.params.id);
  await product.populate('storeId', 'name slug logoUrl address deliveryTime deliveryFee isOpen');

  const [reviews, relatedProducts] = await Promise.all([
    Review.find({ productId: product._id }).sort({ createdAt: -1 }).limit(10),
    Product.find({
      _id: { $ne: product._id },
      $or: [{ category: product.category }, { storeId: product.storeId?._id }],
    }).limit(6),
  ]);

  return sendSuccess(res, {
    message: 'Product details retrieved',
    data: {
      product,
      reviews,
      relatedProducts,
    },
  });
});

exports.unifiedSearch = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return sendSuccess(res, {
      message: 'Empty search query',
      data: { stores: [], products: [] },
    });
  }

  if (req.user) {
    const history = await SearchHistory.findOne({ userId: req.user._id });
    if (history) {
      const updated = [q, ...history.queries.filter((item) => item !== q)].slice(0, 10);
      history.queries = updated;
      await history.save();
    } else {
      await SearchHistory.create({ userId: req.user._id, queries: [q] });
    }
  }

  const regex = new RegExp(escapeRegex(q), 'i');
  const [stores, products] = await Promise.all([
    Store.find({
      isActive: true,
      kycStatus: KYC_STATUS.APPROVED,
      $or: [{ name: regex }, { address: regex }, { categories: regex }],
    }).limit(10),
    Product.find({
      $or: [{ name: regex }, { category: regex }, { description: regex }, { brand: regex }],
    })
      .populate('storeId', 'name slug deliveryTime')
      .limit(25),
  ]);

  return sendSuccess(res, {
    message: 'Search results retrieved',
    data: { stores, products },
  });
});

exports.getSearchHistory = asyncHandler(async (req, res) => {
  const history = await SearchHistory.findOne({ userId: req.user._id });
  return sendSuccess(res, {
    message: 'Search history retrieved',
    data: { queries: history?.queries || [] },
  });
});

exports.clearSearchHistory = asyncHandler(async (req, res) => {
  await SearchHistory.findOneAndUpdate(
    { userId: req.user._id },
    { queries: [] },
    { upsert: true }
  );
  return sendSuccess(res, { message: 'Search history cleared' });
});

// Wishlist controllers
exports.getWishlist = asyncHandler(async (req, res) => {
  const doc = await Wishlist.findOne({ userId: req.user._id }).populate({
    path: 'products',
    populate: { path: 'storeId', select: 'name slug isOpen' },
  });
  return sendSuccess(res, {
    message: 'Wishlist retrieved',
    data: { items: doc?.products || [] },
  });
});

exports.addToWishlist = asyncHandler(async (req, res) => {
  const product = await resolveProduct(req.params.productId);
  const doc = await Wishlist.findOneAndUpdate(
    { userId: req.user._id },
    { $addToSet: { products: product._id } },
    { upsert: true, new: true }
  ).populate('products');

  return sendSuccess(res, {
    message: 'Added to wishlist',
    data: { items: doc.products },
  });
});

exports.removeFromWishlist = asyncHandler(async (req, res) => {
  const product = await resolveProduct(req.params.productId);
  const doc = await Wishlist.findOneAndUpdate(
    { userId: req.user._id },
    { $pull: { products: product._id } },
    { new: true }
  ).populate('products');

  return sendSuccess(res, {
    message: 'Removed from wishlist',
    data: { items: doc?.products || [] },
  });
});

exports.clearWishlist = asyncHandler(async (req, res) => {
  await Wishlist.findOneAndUpdate(
    { userId: req.user._id },
    { products: [] },
    { upsert: true }
  );
  return sendSuccess(res, { message: 'Wishlist cleared' });
});
