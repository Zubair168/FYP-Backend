const express = require('express');
const { z } = require('zod');
const controller = require('./order.controller');
const validate = require('../../middleware/validate');
const { protect, authorize } = require('../../middleware/auth');
const { PAYMENT_METHODS, ROLES } = require('../../constants/enums');

const checkoutQuoteSchema = z.object({
  storeId: z.string().optional(),
  promoCode: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  applySurge: z.boolean().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        price: z.number(),
        quantity: z.number().int().min(1),
      })
    )
    .optional(),
});

const placeOrderSchema = z.object({
  storeId: z.string().optional(),
  deliveryAddress: z.string().trim().min(5, 'Delivery address is required'),
  deliveryCoordinates: z
    .object({
      lat: z.number(),
      lng: z.number(),
    })
    .optional(),
  deliverySlot: z.string().trim().optional(),
  deliveryNotes: z.string().trim().optional(),
  promoCode: z.string().trim().optional().nullable(),
  paymentMethod: z.enum(Object.values(PAYMENT_METHODS)).optional().default(PAYMENT_METHODS.COD),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().min(1),
      })
    )
    .optional(),
});

const substitutionRespondSchema = z.object({
  action: z.enum(['approve', 'decline']),
});

const cancelOrderSchema = z.object({
  reason: z.string().trim().min(2, 'Cancellation reason is required'),
  comment: z.string().trim().optional(),
});

const returnRequestSchema = z.object({
  itemIds: z.array(z.string()).optional(),
  reason: z.string().trim().min(2, 'Return reason is required'),
  refundMethod: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  photoUrls: z.array(z.string()).optional(),
});

const checkoutRouter = express.Router();
checkoutRouter.post(
  '/quote',
  protect,
  validate({ body: checkoutQuoteSchema }),
  controller.getCheckoutQuote
);

const ordersRouter = express.Router();
ordersRouter.use(protect);
ordersRouter.post(
  '/',
  authorize(ROLES.CUSTOMER, ROLES.ADMIN),
  validate({ body: placeOrderSchema }),
  controller.placeOrder
);
ordersRouter.post(
  '/batch',
  authorize(ROLES.CUSTOMER, ROLES.ADMIN),
  validate({ body: placeOrderSchema }),
  controller.placeBatchOrders
);
ordersRouter.get('/', controller.getMyOrders);
ordersRouter.get('/:id', controller.getOrderById);
ordersRouter.get('/:id/track', controller.trackOrder);
ordersRouter.get('/:id/receipt', controller.getOrderReceipt);
ordersRouter.post(
  '/:id/substitutions/:subId/respond',
  validate({ body: substitutionRespondSchema }),
  controller.respondToSubstitution
);
ordersRouter.post('/:id/confirm-delivery', controller.confirmDelivery);
ordersRouter.post(
  '/:id/cancel',
  validate({ body: cancelOrderSchema }),
  controller.cancelOrder
);
ordersRouter.post(
  '/:id/return',
  validate({ body: returnRequestSchema }),
  controller.requestReturn
);

module.exports = { checkoutRouter, ordersRouter };
