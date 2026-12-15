const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const validate = require('../../middleware/validate');
const { protect } = require('../../middleware/auth');
const { idOrFieldQuery } = require('../../utils/objectId');
const Review = require('../../models/Review');
const Feedback = require('../../models/Feedback');
const Product = require('../../models/Product');
const Order = require('../../models/Order');
const Store = require('../../models/Store');
const User = require('../../models/User');
const RiderPayout = require('../../models/RiderPayout');

const productReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(2, 'Please write a review comment'),
});

const orderReviewSchema = z.object({
  storeRating: z.number().int().min(1).max(5),
  riderRating: z.number().int().min(1).max(5),
  tipAmount: z.number().min(0).max(5000).optional().default(0),
  comment: z.string().trim().optional().default(''),
});

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().optional().default(''),
  appVersion: z.string().optional().default('2.0'),
});

const router = express.Router();

router.get(
  '/products/:productId',
  asyncHandler(async (req, res) => {
    const product = await Product.findOne(idOrFieldQuery(req.params.productId, 'slug'));
    if (!product) {
      throw new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
    }
    const reviews = await Review.find({ productId: product._id }).sort({ createdAt: -1 });
    return sendSuccess(res, {
      message: 'Product reviews retrieved',
      data: { reviews },
    });
  })
);

router.post(
  '/products/:productId',
  protect,
  validate({ body: productReviewSchema }),
  asyncHandler(async (req, res) => {
    const product = await Product.findOne(idOrFieldQuery(req.params.productId, 'slug'));
    if (!product) {
      throw new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
    }

    const review = await Review.create({
      userId: req.user._id,
      userName: req.user.displayName,
      productId: product._id,
      storeId: product.storeId,
      rating: req.body.rating,
      comment: req.body.comment,
    });

    const stats = await Review.aggregate([
      { $match: { productId: product._id } },
      { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]);
    if (stats[0]) {
      product.rating = Number(stats[0].avg.toFixed(1));
      product.reviewCount = stats[0].count;
      await product.save();
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Product review submitted',
      data: { review },
    });
  })
);

router.post(
  '/orders/:orderId',
  protect,
  validate({ body: orderReviewSchema }),
  asyncHandler(async (req, res) => {
    const { storeRating, riderRating, tipAmount, comment } = req.body;
    const order = await Order.findOne({
      ...idOrFieldQuery(req.params.orderId, 'orderNumber'),
      customerId: req.user._id,
    });
    if (!order) {
      throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
    }

    const review = await Review.create({
      userId: req.user._id,
      userName: req.user.displayName,
      orderId: order._id,
      storeId: order.storeId,
      riderId: order.riderId,
      rating: Math.round((storeRating + riderRating) / 2),
      storeRating,
      riderRating,
      riderTipAmount: tipAmount,
      comment,
    });

    if (tipAmount > 0 && order.riderId) {
      order.riderTip = (order.riderTip || 0) + tipAmount;
      await order.save();

      await User.findByIdAndUpdate(order.riderId, {
        $inc: {
          'riderProfile.pendingPayoutBalance': tipAmount,
          'riderProfile.totalEarnings': tipAmount,
        },
      });

      await RiderPayout.create({
        riderId: order.riderId,
        type: 'tip',
        amount: tipAmount,
        method: 'Customer Direct Tip (100%)',
        orderId: order._id,
        notes: `100% tip from ${req.user.displayName} on #${order.orderNumber}`,
      });
    }

    const storeStats = await Review.aggregate([
      { $match: { storeId: order.storeId, storeRating: { $ne: null } } },
      { $group: { _id: null, avg: { $avg: '$storeRating' }, count: { $sum: 1 } } },
    ]);
    if (storeStats[0]) {
      await Store.findByIdAndUpdate(order.storeId, {
        rating: Number(storeStats[0].avg.toFixed(1)),
      });
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: `Thank you! Review submitted with Rs. ${tipAmount} rider tip.`,
      data: { review },
    });
  })
);

router.post(
  '/feedback',
  protect,
  validate({ body: feedbackSchema }),
  asyncHandler(async (req, res) => {
    const fb = await Feedback.create({
      userId: req.user._id,
      userName: req.user.displayName,
      ...req.body,
    });
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Feedback submitted! Thank you for helping us improve.',
      data: { feedback: fb },
    });
  })
);

module.exports = router;
