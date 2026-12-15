const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const validate = require('../../middleware/validate');
const { protect } = require('../../middleware/auth');
const { idOrFieldQuery } = require('../../utils/objectId');
const { MIN_STORE_ORDER_AMOUNT } = require('../../constants/enums');
const Cart = require('../../models/Cart');
const Product = require('../../models/Product');
const Store = require('../../models/Store');

const addItemSchema = z.object({
  productId: z.string().min(1, 'productId is required'),
  quantity: z.number().int().min(1).max(99).optional().default(1),
  replaceCart: z.boolean().optional().default(false),
});

const updateItemSchema = z.object({
  quantity: z.number().int().min(0).max(99),
});

function formatCart(cart) {
  if (!cart || !cart.items || !cart.items.length) {
    return {
      storeId: null,
      storeSlug: null,
      storeName: null,
      storeGroups: [],
      minOrderAmount: MIN_STORE_ORDER_AMOUNT,
      allStoresMeetMinimum: false,
      items: [],
      itemCount: 0,
      totalQuantity: 0,
      totalAmount: 0,
    };
  }
  const groupMap = new Map();
  let totalQuantity = 0;
  let totalAmount = 0;

  for (const rawItem of cart.items) {
    const item = typeof rawItem.toObject === 'function' ? rawItem.toObject() : rawItem;
    const sId = (item.storeId || cart.storeId || '').toString();
    const sSlug = item.storeSlug || cart.storeSlug || '';
    const sName = item.storeName || cart.storeName || 'Partner Store';
    const qty = Number(item.quantity || 1);
    const lineTotal = Number(item.price || 0) * qty;
    totalQuantity += qty;
    totalAmount += lineTotal;

    if (!groupMap.has(sId)) {
      groupMap.set(sId, {
        storeId: sId,
        storeSlug: sSlug,
        storeName: sName,
        itemCount: 0,
        totalQuantity: 0,
        subtotal: 0,
        items: [],
      });
    }
    const g = groupMap.get(sId);
    g.itemCount += 1;
    g.totalQuantity += qty;
    g.subtotal += lineTotal;
    g.items.push({ ...item, storeId: sId, storeSlug: sSlug, storeName: sName });
  }

  const storeGroups = [...groupMap.values()].map((g) => ({
    ...g,
    minOrderAmount: MIN_STORE_ORDER_AMOUNT,
    remainingForMin: Math.max(0, MIN_STORE_ORDER_AMOUNT - g.subtotal),
    meetsMinimum: g.subtotal >= MIN_STORE_ORDER_AMOUNT,
  }));

  return {
    storeId: storeGroups.length === 1 ? storeGroups[0].storeId : cart.storeId,
    storeSlug: storeGroups.length === 1 ? storeGroups[0].storeSlug : cart.storeSlug,
    storeName: storeGroups.length === 1 ? storeGroups[0].storeName : cart.storeName,
    storeGroups,
    minOrderAmount: MIN_STORE_ORDER_AMOUNT,
    allStoresMeetMinimum: storeGroups.every((g) => g.meetsMinimum),
    items: cart.items,
    itemCount: cart.items.length,
    totalQuantity,
    totalAmount,
  };
}

const router = express.Router();
router.use(protect);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await Cart.findOne({ userId: req.user._id });
    return sendSuccess(res, {
      message: 'Cart retrieved',
      data: { cart: formatCart(cart) },
    });
  })
);

router.post(
  '/items',
  validate({ body: addItemSchema }),
  asyncHandler(async (req, res) => {
    const { productId, quantity, replaceCart } = req.body;
    const product = await Product.findOne(idOrFieldQuery(productId, 'slug'));
    if (!product) {
      throw new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
    }
    if (!product.isAvailable || product.stock < quantity) {
      throw new AppError(
        `"${product.name}" is out of stock or has insufficient inventory`,
        400,
        'OUT_OF_STOCK'
      );
    }

    const store = await Store.findById(product.storeId);
    if (!store) {
      throw new AppError('Store not found', 404, 'STORE_NOT_FOUND');
    }

    let cart = await Cart.findOne({ userId: req.user._id });
    if (!cart) {
      cart = await Cart.create({
        userId: req.user._id,
        storeId: store._id,
        storeSlug: store.slug,
        storeName: store.name,
        items: [],
      });
    }

    // Multi-Vendor Cart: items from multiple malls can coexist in the same cart.
    // Respect replaceCart=true only if explicitly requested by caller.
    if (replaceCart) {
      cart.items = [];
      cart.storeId = store._id;
      cart.storeSlug = store.slug;
      cart.storeName = store.name;
    } else if (!cart.storeId || cart.items.length === 0) {
      cart.storeId = store._id;
      cart.storeSlug = store.slug;
      cart.storeName = store.name;
    }

    const existingIdx = cart.items.findIndex(
      (item) => item.productId.toString() === product._id.toString()
    );
    if (existingIdx >= 0) {
      const newQty = cart.items[existingIdx].quantity + quantity;
      if (newQty > product.stock) {
        throw new AppError(`Only ${product.stock} units available in stock`, 400, 'INSUFFICIENT_STOCK');
      }
      cart.items[existingIdx].quantity = newQty;
      cart.items[existingIdx].price = product.price;
      cart.items[existingIdx].storeId = store._id;
      cart.items[existingIdx].storeSlug = store.slug;
      cart.items[existingIdx].storeName = store.name;
    } else {
      cart.items.push({
        productId: product._id,
        productSlug: product.slug,
        storeId: store._id,
        storeSlug: store.slug,
        storeName: store.name,
        title: product.name,
        category: product.category,
        price: product.price,
        quantity,
        image: product.imageUrl,
        unit: product.unit,
      });
    }

    await cart.save();
    return sendSuccess(res, {
      message: 'Item added to cart',
      data: { cart: formatCart(cart) },
    });
  })
);

router.patch(
  '/items/:productId',
  validate({ body: updateItemSchema }),
  asyncHandler(async (req, res) => {
    const { quantity } = req.body;
    const cart = await Cart.findOne({ userId: req.user._id });
    if (!cart) {
      throw new AppError('Cart not found', 404, 'CART_NOT_FOUND');
    }

    const idx = cart.items.findIndex(
      (i) => i.productId.toString() === req.params.productId || i.productSlug === req.params.productId
    );
    if (idx === -1) {
      throw new AppError('Item not found in cart', 404, 'CART_ITEM_NOT_FOUND');
    }

    if (quantity === 0) {
      cart.items.splice(idx, 1);
    } else {
      const product = await Product.findById(cart.items[idx].productId);
      if (product && quantity > product.stock) {
        throw new AppError(`Only ${product.stock} units available`, 400, 'INSUFFICIENT_STOCK');
      }
      cart.items[idx].quantity = quantity;
    }

    if (cart.items.length === 0) {
      cart.storeId = null;
      cart.storeSlug = null;
      cart.storeName = null;
    } else {
      cart.storeId = cart.items[0].storeId || cart.storeId;
      cart.storeSlug = cart.items[0].storeSlug || cart.storeSlug;
      cart.storeName = cart.items[0].storeName || cart.storeName;
    }

    await cart.save();
    return sendSuccess(res, {
      message: 'Cart updated',
      data: { cart: formatCart(cart) },
    });
  })
);

router.delete(
  '/items/:productId',
  asyncHandler(async (req, res) => {
    const cart = await Cart.findOne({ userId: req.user._id });
    if (!cart) {
      return sendSuccess(res, { message: 'Cart already empty', data: { cart: formatCart(null) } });
    }

    cart.items = cart.items.filter(
      (i) => i.productId.toString() !== req.params.productId && i.productSlug !== req.params.productId
    );
    if (cart.items.length === 0) {
      cart.storeId = null;
      cart.storeSlug = null;
      cart.storeName = null;
    } else {
      cart.storeId = cart.items[0].storeId || cart.storeId;
      cart.storeSlug = cart.items[0].storeSlug || cart.storeSlug;
      cart.storeName = cart.items[0].storeName || cart.storeName;
    }

    await cart.save();
    return sendSuccess(res, {
      message: 'Item removed from cart',
      data: { cart: formatCart(cart) },
    });
  })
);

router.delete(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await Cart.findOneAndUpdate(
      { userId: req.user._id },
      { storeId: null, storeSlug: null, storeName: null, items: [] },
      { new: true }
    );
    return sendSuccess(res, {
      message: 'Cart cleared',
      data: { cart: formatCart(cart) },
    });
  })
);

module.exports = router;
