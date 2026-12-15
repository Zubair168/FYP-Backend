const express = require('express');
const { z } = require('zod');
const controller = require('./shopkeeper.controller');
const validate = require('../../middleware/validate');
const { protect, authorize } = require('../../middleware/auth');
const { uploadImage, uploadCsv } = require('../../middleware/upload');
const { ROLES } = require('../../constants/enums');

const storeStatusSchema = z.object({
  isOpen: z.boolean().optional(),
  storeId: z.string().optional(),
});

const storeProfileSchema = z.object({
  openingHours: z.string().trim().optional(),
  deliveryRadiusKm: z.number().min(1).max(50).optional(),
  phone: z.string().trim().optional(),
  raastId: z.string().trim().optional(),
  deliveryFee: z.number().min(0).optional(),
  deliveryTime: z.string().trim().optional(),
  categories: z.array(z.string()).optional(),
});

const productBodySchema = z.object({
  name: z.string().trim().min(2, 'Product title is required'),
  category: z.string().trim().min(2, 'Category is required'),
  subcategory: z.string().trim().optional(),
  brand: z.string().trim().optional(),
  price: z.union([z.number(), z.string()]).transform((v) => Number(v)),
  originalPrice: z.union([z.number(), z.string()]).optional().nullable(),
  unit: z.string().trim().min(1, 'Unit is required'),
  stock: z.union([z.number(), z.string()]).optional(),
  isAvailable: z.union([z.boolean(), z.string()]).optional(),
  barcode: z.string().trim().optional(),
  imageUrl: z.string().trim().optional(),
  description: z.string().trim().optional(),
  shelfLocation: z.string().trim().optional(),
});

const modifyItemsSchema = z.object({
  items: z.array(
    z.object({
      productId: z.string().optional(),
      productName: z.string().optional(),
      unit: z.string().optional(),
      price: z.number().optional(),
      quantity: z.number().int().min(0),
      imageUrl: z.string().optional(),
      barcode: z.string().optional(),
      isFound: z.boolean().optional(),
      packedScanned: z.boolean().optional(),
    })
  ),
});

const scanItemSchema = z.object({
  barcode: z.string().optional(),
  itemId: z.string().optional(),
  verifyAll: z.boolean().optional(),
});

const receiptSchema = z.object({
  receiptNumber: z.string().optional(),
  cashierName: z.string().optional(),
  registerAmount: z.union([z.number(), z.string()]).optional(),
  imageUrl: z.string().optional(),
});

const router = express.Router();
router.use(protect, authorize(ROLES.SHOPKEEPER, ROLES.ADMIN));

router.get('/store', controller.getMyStore);
router.patch('/store/status', validate({ body: storeStatusSchema }), controller.toggleStoreStatus);
router.patch('/store', validate({ body: storeProfileSchema }), controller.updateStoreProfile);

router.get('/products', controller.getStoreProducts);
router.post(
  '/products',
  uploadImage.single('image'),
  validate({ body: productBodySchema }),
  controller.createProduct
);
router.post('/products/bulk-csv', uploadCsv.single('file'), controller.bulkCsvUpload);
router.patch(
  '/products/:id',
  uploadImage.single('image'),
  validate({ body: productBodySchema.partial() }),
  controller.updateProduct
);
router.delete('/products/:id', controller.deleteProduct);

router.get('/orders', controller.getStoreOrders);
router.get('/orders/:id', controller.getStoreOrderDetails);
router.patch(
  '/orders/:id/items',
  validate({ body: modifyItemsSchema }),
  controller.modifyOrderItems
);
router.patch(
  '/orders/:id/scan-item',
  validate({ body: scanItemSchema }),
  controller.scanPackingItem
);
router.post(
  '/orders/:id/receipt',
  uploadImage.single('receiptImage'),
  validate({ body: receiptSchema }),
  controller.generateStoreReceipt
);
router.patch('/orders/:id/status', controller.updateStoreOrderStatus);

router.get('/payouts', controller.getStorePayouts);

module.exports = router;
