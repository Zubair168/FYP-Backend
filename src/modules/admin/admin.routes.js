const express = require('express');
const { z } = require('zod');
const controller = require('./admin.controller');
const validate = require('../../middleware/validate');
const { protect, authorize } = require('../../middleware/auth');
const { ROLES, USER_STATUS } = require('../../constants/enums');

const userStatusSchema = z.object({
  status: z.enum([USER_STATUS.ACTIVE, USER_STATUS.SUSPENDED]),
});

const approvalSchema = z.object({
  status: z.enum(['approved', 'rejected', 'pending_review']),
});

const bannerSchema = z.object({
  title: z.string().trim().min(2),
  subtitle: z.string().trim().min(2),
  imageUrl: z.string().trim().optional(),
  tag: z.string().trim().optional(),
  targetType: z.enum(['category', 'store', 'coupon', 'all_stores', 'general']).optional(),
  targetValue: z.string().trim().optional(),
  isActive: z.boolean().optional(),
  priority: z.number().int().optional(),
});

const couponSchema = z.object({
  code: z.string().trim().min(2),
  title: z.string().trim().min(2).optional().default('Promo Discount'),
  description: z.string().trim().optional(),
  discountType: z.enum(['percentage', 'flat', 'free_delivery']),
  discountValue: z.number().min(0),
  maxDiscountCap: z.number().min(0).optional().nullable(),
  minOrderAmount: z.number().min(0).optional().default(0),
  applicableStoreName: z.string().optional().default('All Marts'),
  usageLimitType: z
    .enum([
      '1 Per Customer',
      'Unlimited Uses',
      'First 100 Customers Only',
      'First Order Only',
    ])
    .optional(),
  expiresAt: z.string().or(z.date()),
  isActive: z.boolean().optional().default(true),
});

const broadcastSchema = z.object({
  title: z.string().trim().min(2),
  body: z.string().trim().min(2),
  targetAudience: z.string().trim().min(2),
  deepLink: z.string().trim().optional(),
  sendImmediate: z.boolean().optional().default(true),
});

const router = express.Router();
router.use(protect, authorize(ROLES.ADMIN));

router.get('/dashboard', controller.getDashboard);

router.get('/users', controller.getUsers);
router.patch('/users/:id/status', validate({ body: userStatusSchema }), controller.updateUserStatus);

router.get('/sessions', controller.getActiveSessions);
router.delete('/sessions/:id', controller.revokeSession);

router.get('/approvals', controller.getApprovals);
router.get('/approvals/:type/:id', controller.getApprovalDossier);
router.patch('/approvals/:type/:id', validate({ body: approvalSchema }), controller.updateApprovalStatus);

router.get('/stores', controller.getAdminStores);
router.get('/stores/:id', controller.getAdminStoreDetails);
router.patch('/stores/:id/status', controller.toggleAdminStoreStatus);

router.get('/riders/:id', controller.getRiderDetails);
router.post('/riders/:id/settle-payout', controller.settleRiderPayout);

router.get('/orders', controller.getAdminOrders);
router.get('/orders/:id', controller.getAdminOrderDetails);
router.patch('/orders/:id/reassign', controller.reassignOrderRider);
router.patch('/orders/:id/force-deliver', controller.forceDeliverOrder);
router.patch('/orders/:id/cancel-refund', controller.cancelAndRefundOrder);

router.get('/receipts', controller.getReceiptAudits);
router.patch('/receipts/:orderId/approve', controller.approveReceiptAudit);

router.get('/cms/banners', controller.getAllBanners);
router.post('/cms/banners', validate({ body: bannerSchema }), controller.createBanner);
router.patch('/cms/banners/:id', validate({ body: bannerSchema.partial() }), controller.updateBanner);
router.patch('/cms/banners/:id/toggle', controller.toggleBanner);
router.delete('/cms/banners/:id', controller.deleteBanner);
router.post('/cms/banners/reorder', controller.reorderBanners);

router.get('/coupons', controller.getCoupons);
router.post('/coupons', validate({ body: couponSchema }), controller.createCoupon);
router.patch('/coupons/:id', validate({ body: couponSchema.partial() }), controller.updateCoupon);
router.delete('/coupons/:id', controller.deleteCoupon);

router.get('/config', controller.getPlatformConfig);
router.put('/config', controller.updatePlatformConfig);

router.get('/broadcasts', controller.getBroadcasts);
router.post('/broadcasts', validate({ body: broadcastSchema }), controller.sendBroadcast);

router.get('/reviews', controller.getAdminReviews);
router.patch('/reviews/:id/feature', controller.toggleFeaturedReview);

router.get('/audit-logs', controller.getAuditLogs);

module.exports = router;
