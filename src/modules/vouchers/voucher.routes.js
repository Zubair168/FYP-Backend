const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const validate = require('../../middleware/validate');
const { protect, optionalAuth } = require('../../middleware/auth');
const Voucher = require('../../models/Voucher');
const Order = require('../../models/Order');

const validateVoucherSchema = z.object({
  code: z.string().trim().min(2, 'Promo code is required'),
  subtotal: z.number().min(0),
  deliveryFee: z.number().min(0).optional().default(120),
  storeId: z.string().optional().nullable(),
});

async function computeVoucherDiscount({ code, subtotal, deliveryFee = 120, storeId = null, userId = null }) {
  const normalized = code.trim().toUpperCase();
  const voucher = await Voucher.findOne({ code: normalized, isActive: true });

  if (!voucher) {
    throw new AppError(`Invalid promo code "${normalized}"`, 404, 'INVALID_VOUCHER');
  }
  if (voucher.expiresAt && voucher.expiresAt < new Date()) {
    throw new AppError('This promo code has expired', 400, 'VOUCHER_EXPIRED');
  }
  if (voucher.maxTotalUses && voucher.usedCount >= voucher.maxTotalUses) {
    throw new AppError('This promo code has reached its redemption limit', 400, 'VOUCHER_EXHAUSTED');
  }
  if (subtotal < voucher.minOrderAmount) {
    throw new AppError(
      `Minimum order of Rs. ${voucher.minOrderAmount} required for code ${normalized}`,
      400,
      'MIN_ORDER_NOT_MET'
    );
  }
  if (
    voucher.applicableStoreId &&
    storeId &&
    voucher.applicableStoreId.toString() !== storeId.toString()
  ) {
    throw new AppError(
      `Code ${normalized} is only valid at ${voucher.applicableStoreName}`,
      400,
      'STORE_NOT_ELIGIBLE'
    );
  }
  if (userId) {
    if (
      voucher.usageLimitType === '1 Per Customer' &&
      voucher.usedByUsers.some((id) => id.toString() === userId.toString())
    ) {
      throw new AppError('You have already redeemed this promo code', 400, 'ALREADY_REDEEMED');
    }
    if (voucher.usageLimitType === 'First Order Only') {
      const priorOrders = await Order.countDocuments({ customerId: userId });
      if (priorOrders > 0) {
        throw new AppError('This promo code is valid for first-time orders only', 400, 'FIRST_ORDER_ONLY');
      }
    }
  }

  let discount = 0;
  if (voucher.discountType === 'flat') {
    discount = Math.min(subtotal, voucher.discountValue);
  } else if (voucher.discountType === 'percentage') {
    discount = Math.round((subtotal * voucher.discountValue) / 100);
    if (voucher.maxDiscountCap) {
      discount = Math.min(discount, voucher.maxDiscountCap);
    }
  } else if (voucher.discountType === 'free_delivery') {
    discount = deliveryFee;
  }

  return { voucher, discount };
}

const router = express.Router();

router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const filter = {
      isActive: true,
      expiresAt: { $gt: new Date() },
    };
    if (q) {
      filter.$or = [{ code: new RegExp(q, 'i') }, { title: new RegExp(q, 'i') }];
    }
    const vouchers = await Voucher.find(filter).sort({ createdAt: -1 });
    return sendSuccess(res, {
      message: 'Available vouchers retrieved',
      data: { vouchers },
    });
  })
);

router.post(
  '/validate',
  protect,
  validate({ body: validateVoucherSchema }),
  asyncHandler(async (req, res) => {
    const { code, subtotal, deliveryFee, storeId } = req.body;
    const { voucher, discount } = await computeVoucherDiscount({
      code,
      subtotal,
      deliveryFee,
      storeId,
      userId: req.user._id,
    });

    return sendSuccess(res, {
      message: `Promo code "${voucher.code}" applied! Rs. ${discount} discount added.`,
      data: {
        code: voucher.code,
        discountType: voucher.discountType,
        discountAmount: discount,
        voucher,
      },
    });
  })
);

module.exports = router;
module.exports.computeVoucherDiscount = computeVoucherDiscount;
