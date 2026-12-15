const express = require('express');
const { z } = require('zod');
const controller = require('./rider.controller');
const validate = require('../../middleware/validate');
const { protect, authorize, requireApprovedRider } = require('../../middleware/auth');
const { uploadImage } = require('../../middleware/upload');
const { ROLES } = require('../../constants/enums');

const kycSchema = z.object({
  fullName: z.string().trim().min(2),
  phone: z.string().trim().min(6),
  cnic: z.string().trim().min(13, 'Valid 13-digit CNIC is required'),
  address: z.string().trim().min(5),
  vehicleType: z.string().trim().min(2),
  vehicleNumber: z.string().trim().min(2),
  licenseNumber: z.string().trim().min(2),
  guarantorName: z.string().trim().min(2),
  guarantorPhone: z.string().trim().min(6),
  agreedToCashLimit: z.union([z.boolean(), z.string()]).transform((v) => v === true || v === 'true'),
});

const availabilitySchema = z.object({
  isOnline: z.boolean().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const counterOfferSchema = z.object({
  offeredPayout: z.number().min(50, 'Counter-offer payout must be at least Rs. 50'),
});

const locationSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});

const scanChecklistSchema = z.object({
  itemId: z.string().optional(),
  barcode: z.string().optional(),
});

const substitutionSchema = z.object({
  originalProductId: z.string().min(1),
  replacementProductId: z.string().min(1),
});

const completeOtpSchema = z.object({
  otpCode: z.string().trim().length(4, '4-digit handover OTP is required'),
});

const router = express.Router();
router.use(protect, authorize(ROLES.RIDER, ROLES.ADMIN));

router.get('/dashboard', controller.getRiderDashboard);
router.get('/kyc', controller.getKycStatus);
router.post(
  '/kyc',
  uploadImage.fields([
    { name: 'cnicFront', maxCount: 1 },
    { name: 'cnicBack', maxCount: 1 },
    { name: 'licensePhoto', maxCount: 1 },
  ]),
  validate({ body: kycSchema }),
  controller.submitKyc
);

router.patch('/availability', validate({ body: availabilitySchema }), controller.updateAvailability);
router.get('/orders/available', controller.getAvailableOrders);
router.post('/orders/:id/accept', requireApprovedRider, controller.acceptOrder);
router.post('/orders/:id/reject', controller.rejectOrder);
router.post(
  '/orders/:id/counter-offer',
  validate({ body: counterOfferSchema }),
  controller.submitCounterOffer
);
router.patch(
  '/orders/:id/location',
  validate({ body: locationSchema }),
  controller.updateLiveLocation
);
router.patch(
  '/orders/:id/checklist/scan',
  validate({ body: scanChecklistSchema }),
  controller.scanChecklistItem
);
router.post(
  '/orders/:id/substitutions',
  validate({ body: substitutionSchema }),
  controller.proposeSubstitution
);
router.post(
  '/orders/:id/receipt',
  uploadImage.single('receiptImage'),
  controller.submitStoreReceipt
);
router.post(
  '/orders/:id/complete',
  validate({ body: completeOtpSchema }),
  controller.completeDeliveryWithOtp
);

router.get('/payouts', controller.getPayoutSummary);
router.post('/payouts/cashout', controller.requestInstantCashout);
router.post('/cash-deposit', controller.depositCollectedCash);

module.exports = router;
