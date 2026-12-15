const express = require('express');
const { z } = require('zod');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const validate = require('../../middleware/validate');
const { protect } = require('../../middleware/auth');
const { uploadImage } = require('../../middleware/upload');
const { uploadImageBuffer } = require('../../config/cloudinary');
const { dispatchNotification } = require('../../utils/notificationDispatcher');
const { idOrFieldQuery } = require('../../utils/objectId');
const { ROLES } = require('../../constants/enums');
const ChatMessage = require('../../models/ChatMessage');
const Order = require('../../models/Order');
const User = require('../../models/User');

const sendMessageSchema = z.object({
  text: z.string().trim().min(1, 'Message text cannot be empty').optional(),
  imageUrl: z.string().trim().optional(),
  userId: z.string().trim().optional(),
});

async function resolveChatOrder(orderId, user) {
  const order = await Order.findOne(idOrFieldQuery(orderId, 'orderNumber'));
  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }
  const allowed =
    order.customerId.toString() === user._id.toString() ||
    (order.riderId && order.riderId.toString() === user._id.toString()) ||
    user.role === ROLES.ADMIN ||
    (user.role === ROLES.SHOPKEEPER && user.storeId?.toString() === order.storeId.toString());
  if (!allowed) {
    throw new AppError('Not authorized for this order chat', 403, 'FORBIDDEN');
  }
  return order;
}

const router = express.Router();
router.use(protect);

router.get(
  '/:orderId/messages',
  asyncHandler(async (req, res) => {
    const order = await resolveChatOrder(req.params.orderId, req.user);
    await ChatMessage.updateMany(
      { orderId: order._id, senderId: { $ne: req.user._id }, isRead: false },
      { $set: { isRead: true } }
    );
    const messages = await ChatMessage.find({ orderId: order._id }).sort({ createdAt: 1 });
    return sendSuccess(res, {
      message: 'Chat messages retrieved',
      data: {
        orderId: order._id,
        orderNumber: order.orderNumber,
        messages,
      },
    });
  })
);

router.post(
  '/:orderId/messages',
  uploadImage.single('image'),
  validate({ body: sendMessageSchema }),
  asyncHandler(async (req, res) => {
    const order = await resolveChatOrder(req.params.orderId, req.user);
    let imageUrl = req.body.imageUrl || null;

    if (req.file) {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const uploaded = await uploadImageBuffer(req.file.buffer, {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        folder: 'chat',
        baseUrl,
      });
      imageUrl = uploaded.url;
    }

    const text = req.body.text || (imageUrl ? 'Sent photo attachment' : '');
    if (!text) {
      throw new AppError('Message text or image is required', 400, 'EMPTY_MESSAGE');
    }

    const message = await ChatMessage.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      threadType: 'order',
      userId: order.customerId,
      senderId: req.user._id,
      senderName: req.user.displayName,
      senderRole: req.user.role,
      text,
      imageUrl,
    });

    const recipientId =
      req.user._id.toString() === order.customerId.toString()
        ? order.riderId
        : order.customerId;
    if (recipientId) {
      await dispatchNotification({
        userId: recipientId,
        title: `Message from ${req.user.displayName}`,
        body: text,
        type: 'chat',
        orderId: order._id,
      });
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Message sent',
      data: { message },
    });
  })
);

const supportChatRouter = express.Router();
supportChatRouter.use(protect);

supportChatRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    let orderIds = [];
    if (req.user.role === ROLES.ADMIN) {
      const orders = await Order.find({}, '_id').limit(200);
      orderIds = orders.map((o) => o._id);
    } else if (req.user.role === ROLES.RIDER) {
      const orders = await Order.find({ riderId: req.user._id }, '_id').limit(100);
      orderIds = orders.map((o) => o._id);
    } else if (req.user.role === ROLES.SHOPKEEPER && req.user.storeId) {
      const orders = await Order.find({ storeId: req.user.storeId }, '_id').limit(100);
      orderIds = orders.map((o) => o._id);
    } else {
      const orders = await Order.find({ customerId: req.user._id }, '_id').limit(100);
      orderIds = orders.map((o) => o._id);
    }

    const orderUnreadCount = orderIds.length
      ? await ChatMessage.countDocuments({
          orderId: { $in: orderIds },
          senderId: { $ne: req.user._id },
          isRead: false,
        })
      : 0;

    const supportFilter =
      req.user.role === ROLES.ADMIN
        ? { threadType: 'support', senderId: { $ne: req.user._id }, isRead: false }
        : { threadType: 'support', userId: req.user._id, senderId: { $ne: req.user._id }, isRead: false };
    const supportUnreadCount = await ChatMessage.countDocuments(supportFilter);

    return sendSuccess(res, {
      message: 'Chat summary retrieved',
      data: {
        unreadCount: orderUnreadCount + supportUnreadCount,
        orderUnreadCount,
        supportUnreadCount,
      },
    });
  })
);

supportChatRouter.get(
  '/support/messages',
  asyncHandler(async (req, res) => {
    const filter =
      req.user.role === ROLES.ADMIN && !req.query.userId
        ? { threadType: 'support' }
        : { threadType: 'support', userId: req.query.userId || req.user._id };

    await ChatMessage.updateMany(
      { ...filter, senderId: { $ne: req.user._id }, isRead: false },
      { $set: { isRead: true } }
    );

    const messages = await ChatMessage.find(filter).sort({ createdAt: 1 }).limit(200);
    return sendSuccess(res, {
      message: 'Support chat messages retrieved',
      data: {
        threadType: 'support',
        messages,
      },
    });
  })
);

supportChatRouter.post(
  '/support/messages',
  uploadImage.single('image'),
  validate({ body: sendMessageSchema }),
  asyncHandler(async (req, res) => {
    let imageUrl = req.body.imageUrl || null;
    if (req.file) {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const uploaded = await uploadImageBuffer(req.file.buffer, {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        folder: 'chat',
        baseUrl,
      });
      imageUrl = uploaded.url;
    }

    const text = req.body.text || (imageUrl ? 'Sent photo attachment' : '');
    if (!text) {
      throw new AppError('Message text or image is required', 400, 'EMPTY_MESSAGE');
    }

    const targetThreadUserId =
      req.user.role === ROLES.ADMIN && req.body.userId ? req.body.userId : req.user._id;

    const message = await ChatMessage.create({
      orderId: null,
      orderNumber: 'SUPPORT',
      threadType: 'support',
      userId: targetThreadUserId,
      senderId: req.user._id,
      senderName: req.user.displayName,
      senderRole: req.user.role,
      text,
      imageUrl,
    });

    if (req.user.role === ROLES.ADMIN && targetThreadUserId.toString() !== req.user._id.toString()) {
      await dispatchNotification({
        userId: targetThreadUserId,
        title: 'Support Reply',
        body: text,
        type: 'chat',
      });
    } else {
      const admins = await User.find({ role: ROLES.ADMIN }, '_id').limit(5);
      await Promise.all(
        admins.map((admin) =>
          dispatchNotification({
            userId: admin._id,
            title: `Live Support Message from ${req.user.displayName}`,
            body: text,
            type: 'chat',
          })
        )
      );
    }

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Support message saved',
      data: { message },
    });
  })
);

router.supportChatRouter = supportChatRouter;
module.exports = router;
