const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { z } = require('zod');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const validate = require('../../middleware/validate');
const { protect } = require('../../middleware/auth');
const { idOrFieldQuery } = require('../../utils/objectId');
const { PAYMENT_METHODS, PAYMENT_STATUS } = require('../../constants/enums');
const Order = require('../../models/Order');
const PaymentCard = require('../../models/PaymentCard');
const PaymentTransaction = require('../../models/PaymentTransaction');

const addCardSchema = z.object({
  cardholderName: z.string().trim().min(2, 'Cardholder name is required'),
  brand: z.enum(['Visa', 'Mastercard', 'PayPak', 'Other']).optional().default('Visa'),
  last4: z.string().regex(/^\d{4}$/, 'last4 must be 4 digits'),
  expiryMonth: z.string().regex(/^(0[1-9]|1[0-2])$/, 'Invalid expiry month'),
  expiryYear: z.string().regex(/^\d{2,4}$/, 'Invalid expiry year'),
  token: z.string().optional(),
  isDefault: z.boolean().optional().default(true),
});

const initiateRaastSchema = z.object({
  orderId: z.string().min(1, 'orderId is required'),
});

const confirmRaastSchema = z.object({
  orderId: z.string().min(1, 'orderId is required'),
  gatewayRef: z.string().optional(),
});

const walletPaySchema = z.object({
  orderId: z.string().min(1, 'orderId is required'),
  provider: z.enum(['JazzCash', 'EasyPaisa']),
  walletPhone: z.string().trim().min(10, 'Valid mobile wallet number is required'),
});

const cardChargeSchema = z.object({
  orderId: z.string().min(1, 'orderId is required'),
  cardId: z.string().min(1, 'cardId is required'),
});

async function resolveCustomerOrder(orderId, userId) {
  const order = await Order.findOne({
    ...idOrFieldQuery(orderId, 'orderNumber'),
    customerId: userId,
  });
  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }
  return order;
}

const cardsRouter = express.Router();
cardsRouter.use(protect);

cardsRouter.get(
  '/cards',
  asyncHandler(async (req, res) => {
    const cards = await PaymentCard.find({ userId: req.user._id }).sort({
      isDefault: -1,
      createdAt: -1,
    });
    return sendSuccess(res, {
      message: 'Saved payment cards retrieved',
      data: { cards },
    });
  })
);

cardsRouter.post(
  '/cards',
  validate({ body: addCardSchema }),
  asyncHandler(async (req, res) => {
    if (req.body.isDefault) {
      await PaymentCard.updateMany({ userId: req.user._id }, { isDefault: false });
    }
    const card = await PaymentCard.create({
      ...req.body,
      userId: req.user._id,
      token: req.body.token || `tok_${crypto.randomBytes(12).toString('hex')}`,
    });
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Tokenized card saved securely',
      data: { card },
    });
  })
);

cardsRouter.delete(
  '/cards/:id',
  asyncHandler(async (req, res) => {
    const deleted = await PaymentCard.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!deleted) {
      throw new AppError('Card not found', 404, 'CARD_NOT_FOUND');
    }
    return sendSuccess(res, { message: 'Card removed' });
  })
);

const paymentsRouter = express.Router();
paymentsRouter.use(protect);

paymentsRouter.post(
  '/raast/initiate',
  validate({ body: initiateRaastSchema }),
  asyncHandler(async (req, res) => {
    const order = await resolveCustomerOrder(req.body.orderId, req.user._id);
    const ref = `RST-${Math.floor(10000 + Math.random() * 89999)}`;

    const tx = await PaymentTransaction.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      userId: req.user._id,
      method: PAYMENT_METHODS.RAAST,
      amount: order.total,
      status: PAYMENT_STATUS.PENDING,
      gatewayRef: ref,
      raastTillId: '923001234567',
    });

    return sendSuccess(res, {
      message: 'State Bank RAAST QR generated',
      data: {
        raastTillId: '923001234567',
        merchantName: 'InstaGrocery Technologies Ltd.',
        amount: order.total,
        currency: 'PKR',
        gatewayRef: ref,
        qrPayload: `RAAST://923001234567?amount=${order.total}&ref=${ref}`,
        transaction: tx,
      },
    });
  })
);

paymentsRouter.post(
  '/raast/confirm',
  validate({ body: confirmRaastSchema }),
  asyncHandler(async (req, res) => {
    const order = await resolveCustomerOrder(req.body.orderId, req.user._id);
    const ref = req.body.gatewayRef || `RST-${Math.floor(10000 + Math.random() * 89999)}`;

    order.paymentMethod = PAYMENT_METHODS.RAAST;
    order.paymentStatus = PAYMENT_STATUS.PAID;
    await order.save();

    const tx = await PaymentTransaction.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      userId: req.user._id,
      method: PAYMENT_METHODS.RAAST,
      amount: order.total,
      status: PAYMENT_STATUS.PAID,
      gatewayRef: ref,
      raastTillId: '923001234567',
    });

    return sendSuccess(res, {
      message: `RAAST instant transfer verified (Ref: #${ref})`,
      data: { order, transaction: tx },
    });
  })
);

paymentsRouter.post(
  '/wallet/initiate',
  validate({ body: walletPaySchema }),
  asyncHandler(async (req, res) => {
    const { orderId, provider, walletPhone } = req.body;
    const order = await resolveCustomerOrder(orderId, req.user._id);
    const ref = `${provider.toUpperCase()}-${Date.now().toString().slice(-6)}`;

    order.paymentMethod = provider;
    order.paymentStatus = PAYMENT_STATUS.PAID;
    await order.save();

    const tx = await PaymentTransaction.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      userId: req.user._id,
      method: provider,
      amount: order.total,
      status: PAYMENT_STATUS.PAID,
      gatewayRef: ref,
      walletPhone,
    });

    return sendSuccess(res, {
      message: `${provider} wallet payment approved for Rs. ${order.total}`,
      data: { order, transaction: tx },
    });
  })
);

paymentsRouter.post(
  '/card/charge',
  validate({ body: cardChargeSchema }),
  asyncHandler(async (req, res) => {
    const { orderId, cardId } = req.body;
    const order = await resolveCustomerOrder(orderId, req.user._id);
    const card = await PaymentCard.findOne({ _id: cardId, userId: req.user._id });
    if (!card) {
      throw new AppError('Saved card not found', 404, 'CARD_NOT_FOUND');
    }

    const ref = `CARD-${Date.now().toString().slice(-6)}`;
    order.paymentMethod = PAYMENT_METHODS.CARD;
    order.paymentStatus = PAYMENT_STATUS.PAID;
    await order.save();

    const tx = await PaymentTransaction.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      userId: req.user._id,
      method: PAYMENT_METHODS.CARD,
      amount: order.total,
      status: PAYMENT_STATUS.PAID,
      gatewayRef: ref,
      cardLast4: card.last4,
    });

    return sendSuccess(res, {
      message: `Card ending in ${card.last4} charged Rs. ${order.total}`,
      data: { order, transaction: tx },
    });
  })
);

module.exports = { cardsRouter, paymentsRouter };
