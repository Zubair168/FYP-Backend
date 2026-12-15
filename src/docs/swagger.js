const env = require('../config/env');

const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'InstaGrocery Multi-Vendor Grocery Delivery API',
    version: '1.0.0',
    description:
      'Production REST API for the InstaGrocery Flutter application supporting Customer, Shopkeeper (Mart Manager), Rider, and Admin portals.',
  },
  servers: [
    {
      url: `http://localhost:${env.port}${env.apiPrefix}`,
      description: 'Local Development Server',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ApiSuccess: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string' },
          data: { type: 'object' },
        },
      },
      ApiError: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          code: { type: 'string', example: 'VALIDATION_ERROR' },
          message: { type: 'string' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'hamza@customer.com' },
          password: { type: 'string', example: 'customer123' },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['displayName', 'email', 'password'],
        properties: {
          displayName: { type: 'string', example: 'Ahsan Ali' },
          email: { type: 'string', format: 'email', example: 'ahsan@example.com' },
          phone: { type: 'string', example: '+92 300 1122334' },
          password: { type: 'string', example: 'secret123' },
          role: {
            type: 'string',
            enum: ['customer', 'rider', 'shopkeeper', 'admin'],
            default: 'customer',
          },
          storeName: { type: 'string', example: 'Al-Madina Mart' },
          adminInviteCode: { type: 'string' },
        },
      },
      PlaceOrderRequest: {
        type: 'object',
        required: ['deliveryAddress'],
        properties: {
          storeId: { type: 'string', example: 'store_imtiaz' },
          deliveryAddress: {
            type: 'string',
            example: 'House 42-B, Sector Z, Phase 3, DHA, Lahore',
          },
          deliverySlot: { type: 'string', example: 'Instant Delivery (25-35 mins)' },
          deliveryNotes: { type: 'string', example: 'Ring bell twice' },
          promoCode: { type: 'string', example: 'WELCOME50' },
          paymentMethod: {
            type: 'string',
            enum: ['COD', 'RAAST', 'JazzCash', 'EasyPaisa', 'Card'],
            default: 'COD',
          },
        },
      },
    },
  },
  tags: [
    { name: 'Auth & Profile' },
    { name: 'Addresses & Zones' },
    { name: 'Catalog, Stores & Search' },
    { name: 'Cart, Vouchers & Checkout' },
    { name: 'Orders & Payments' },
    { name: 'Shopkeeper Portal' },
    { name: 'Rider Portal' },
    { name: 'Admin Control Center' },
    { name: 'Reviews, Chat, Notifications & Uploads' },
  ],
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth & Profile'],
        summary: 'Register Customer, Rider, Shopkeeper, or invited Admin',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RegisterRequest' } },
          },
        },
        responses: { 201: { description: 'Registered with JWT access & refresh tokens' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth & Profile'],
        summary: 'Login and obtain JWT tokens',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } },
          },
        },
        responses: { 200: { description: 'Authenticated' } },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth & Profile'],
        summary: 'Rotate refresh token and issue new JWT pair',
        responses: { 200: { description: 'Tokens refreshed' } },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth & Profile'],
        security: [{ bearerAuth: [] }],
        summary: 'Revoke active login session',
        responses: { 200: { description: 'Logged out' } },
      },
    },
    '/auth/forgot-password': {
      post: {
        tags: ['Auth & Profile'],
        summary: 'Send 4-digit password reset OTP',
        responses: { 200: { description: 'OTP issued' } },
      },
    },
    '/auth/verify-otp': {
      post: {
        tags: ['Auth & Profile'],
        summary: 'Verify 4-digit reset OTP and receive resetToken',
        responses: { 200: { description: 'OTP verified' } },
      },
    },
    '/auth/reset-password': {
      post: {
        tags: ['Auth & Profile'],
        summary: 'Reset password using resetToken',
        responses: { 200: { description: 'Password updated' } },
      },
    },
    '/users/me': {
      get: {
        tags: ['Auth & Profile'],
        security: [{ bearerAuth: [] }],
        summary: 'Get authenticated user profile',
        responses: { 200: { description: 'User profile' } },
      },
      patch: {
        tags: ['Auth & Profile'],
        security: [{ bearerAuth: [] }],
        summary: 'Update user profile (supports multipart avatar upload)',
        responses: { 200: { description: 'Profile updated' } },
      },
    },
    '/users/me/change-password': {
      patch: {
        tags: ['Auth & Profile'],
        security: [{ bearerAuth: [] }],
        summary: 'Change current password',
        responses: { 200: { description: 'Password changed' } },
      },
    },
    '/users/me/preferences': {
      patch: {
        tags: ['Auth & Profile'],
        security: [{ bearerAuth: [] }],
        summary: 'Update substitution preference, delivery slot, OTP requirement & alerts',
        responses: { 200: { description: 'Preferences saved' } },
      },
    },
    '/users/me/dashboard': {
      get: {
        tags: ['Auth & Profile'],
        security: [{ bearerAuth: [] }],
        summary: 'Customer dashboard counters and active orders',
        responses: { 200: { description: 'Dashboard data' } },
      },
    },
    '/addresses': {
      get: {
        tags: ['Addresses & Zones'],
        security: [{ bearerAuth: [] }],
        summary: 'List saved delivery addresses',
        responses: { 200: { description: 'Addresses list' } },
      },
      post: {
        tags: ['Addresses & Zones'],
        security: [{ bearerAuth: [] }],
        summary: 'Add new delivery address',
        responses: { 201: { description: 'Address saved' } },
      },
    },
    '/addresses/check-zone': {
      get: {
        tags: ['Addresses & Zones'],
        summary: 'Check hyperlocal store coverage using lat/lng coordinates',
        parameters: [
          { name: 'lat', in: 'query', required: true, schema: { type: 'number', example: 31.4705 } },
          { name: 'lng', in: 'query', required: true, schema: { type: 'number', example: 74.4098 } },
        ],
        responses: { 200: { description: 'Zone serviceability & nearest store' } },
      },
    },
    '/categories': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'List all grocery categories with item counts',
        responses: { 200: { description: 'Categories list' } },
      },
    },
    '/stores': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Discover partner marts/stores with filters and Haversine distance',
        responses: { 200: { description: 'Stores list' } },
      },
    },
    '/stores/{id}': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Get partner store profile & follower count',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Store profile' } },
      },
    },
    '/stores/{id}/catalog': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Browse store-isolated products',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Store catalog' } },
      },
    },
    '/products': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Filter, sort, and paginate grocery products',
        responses: { 200: { description: 'Products list' } },
      },
    },
    '/products/lookup/barcode/{barcode}': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Lookup shelf product by EAN/UPC barcode',
        parameters: [{ name: 'barcode', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Matched product' } },
      },
    },
    '/products/compare': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Compare multiple products side by side',
        parameters: [{ name: 'ids', in: 'query', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Comparison list' } },
      },
    },
    '/search': {
      get: {
        tags: ['Catalog, Stores & Search'],
        summary: 'Unified search across stores and grocery products',
        parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Search results' } },
      },
    },
    '/wishlist': {
      get: {
        tags: ['Catalog, Stores & Search'],
        security: [{ bearerAuth: [] }],
        summary: 'List saved wishlist products',
        responses: { 200: { description: 'Wishlist' } },
      },
    },
    '/cart': {
      get: {
        tags: ['Cart, Vouchers & Checkout'],
        security: [{ bearerAuth: [] }],
        summary: 'Get active single-mart shopping cart',
        responses: { 200: { description: 'Cart' } },
      },
      delete: {
        tags: ['Cart, Vouchers & Checkout'],
        security: [{ bearerAuth: [] }],
        summary: 'Clear shopping cart',
        responses: { 200: { description: 'Cleared' } },
      },
    },
    '/cart/items': {
      post: {
        tags: ['Cart, Vouchers & Checkout'],
        security: [{ bearerAuth: [] }],
        summary: 'Add item to cart (enforces Single-Mart Cart Isolation Rule)',
        responses: {
          200: { description: 'Cart updated' },
          409: { description: 'STORE_MISMATCH unless replaceCart=true' },
        },
      },
    },
    '/vouchers': {
      get: {
        tags: ['Cart, Vouchers & Checkout'],
        summary: 'List available active vouchers',
        responses: { 200: { description: 'Vouchers' } },
      },
    },
    '/vouchers/validate': {
      post: {
        tags: ['Cart, Vouchers & Checkout'],
        security: [{ bearerAuth: [] }],
        summary: 'Validate promo voucher code and compute discount',
        responses: { 200: { description: 'Promo discount computed' } },
      },
    },
    '/checkout/quote': {
      post: {
        tags: ['Cart, Vouchers & Checkout'],
        security: [{ bearerAuth: [] }],
        summary: 'Compute checkout bill summary & delivery slots',
        responses: { 200: { description: 'Quote calculated' } },
      },
    },
    '/orders': {
      get: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Get customer order history (tab=active|past)',
        responses: { 200: { description: 'Orders list' } },
      },
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Place grocery order and generate 4-digit handover OTP',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/PlaceOrderRequest' } },
          },
        },
        responses: { 201: { description: 'Order created' } },
      },
    },
    '/orders/{id}/track': {
      get: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Live tracking coordinates, ETA, OTP & pending substitutions',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Tracking details' } },
      },
    },
    '/orders/{id}/receipt': {
      get: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Get digital POS sales receipt for order',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Receipt payload' } },
      },
    },
    '/orders/{id}/substitutions/{subId}/respond': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Approve or decline rider out-of-stock substitution',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'subId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: { 200: { description: 'Substitution updated' } },
      },
    },
    '/orders/{id}/cancel': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Cancel eligible order and restore inventory',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Order cancelled' } },
      },
    },
    '/orders/{id}/return': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Submit return & refund request for delivered order',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Return submitted' } },
      },
    },
    '/payment-methods/cards': {
      get: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'List tokenized cards',
        responses: { 200: { description: 'Cards' } },
      },
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Save tokenized card metadata',
        responses: { 201: { description: 'Card saved' } },
      },
    },
    '/payments/raast/initiate': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Generate State Bank RAAST P2M QR payment payload',
        responses: { 200: { description: 'RAAST QR payload' } },
      },
    },
    '/payments/raast/confirm': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Confirm RAAST payment for an order',
        responses: { 200: { description: 'Payment settled' } },
      },
    },
    '/payments/wallet/initiate': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Pay via JazzCash or EasyPaisa mobile wallet',
        responses: { 200: { description: 'Wallet payment settled' } },
      },
    },
    '/payments/card/charge': {
      post: {
        tags: ['Orders & Payments'],
        security: [{ bearerAuth: [] }],
        summary: 'Charge tokenized card for an order',
        responses: { 200: { description: 'Card charged' } },
      },
    },
    '/shopkeeper/store': {
      get: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Get shopkeeper store profile & metrics',
        responses: { 200: { description: 'Store overview' } },
      },
      patch: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Update store operating hours, radius & RAAST ID',
        responses: { 200: { description: 'Updated' } },
      },
    },
    '/shopkeeper/store/status': {
      patch: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Toggle store Open / Closed',
        responses: { 200: { description: 'Status toggled' } },
      },
    },
    '/shopkeeper/products': {
      get: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'List store inventory',
        responses: { 200: { description: 'Inventory' } },
      },
      post: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Create new product in store inventory',
        responses: { 201: { description: 'Product created' } },
      },
    },
    '/shopkeeper/products/bulk-csv': {
      post: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Bulk import store catalog via CSV file or JSON rows',
        responses: { 201: { description: 'Products imported' } },
      },
    },
    '/shopkeeper/orders': {
      get: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'List store order queue',
        responses: { 200: { description: 'Orders' } },
      },
    },
    '/shopkeeper/orders/{id}/items': {
      patch: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Modify order items per customer request and recalculate total',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Order items modified' } },
      },
    },
    '/shopkeeper/orders/{id}/scan-item': {
      patch: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Scan/verify packed item barcode or verify all',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Packed status updated' } },
      },
    },
    '/shopkeeper/orders/{id}/receipt': {
      post: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Generate store register POS receipt and mark ready for pickup',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Receipt generated' } },
      },
    },
    '/shopkeeper/payouts': {
      get: {
        tags: ['Shopkeeper Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Store gross sales, 5% platform commission & net payouts',
        responses: { 200: { description: 'Payouts' } },
      },
    },
    '/rider/dashboard': {
      get: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Get rider online state, cash limit, earnings & active batch',
        responses: { 200: { description: 'Rider dashboard' } },
      },
    },
    '/rider/kyc': {
      get: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Get rider KYC status',
        responses: { 200: { description: 'KYC dossier' } },
      },
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Submit Rider KYC application and floating cash limit agreement',
        responses: { 201: { description: 'KYC submitted' } },
      },
    },
    '/rider/availability': {
      patch: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Toggle rider online/offline and update GPS coordinates',
        responses: { 200: { description: 'Updated' } },
      },
    },
    '/rider/orders/available': {
      get: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Get nearby available orders radar pool',
        responses: { 200: { description: 'Orders pool' } },
      },
    },
    '/rider/orders/{id}/accept': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Accept dispatch (enforces KYC approval & Rs. 5000 cash limit)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Order claimed' } },
      },
    },
    '/rider/orders/{id}/counter-offer': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Send inDrive-style fare counter-offer',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Counter-offer sent' } },
      },
    },
    '/rider/orders/{id}/checklist/scan': {
      patch: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Verify product barcode on rider shopping checklist',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Item verified' } },
      },
    },
    '/rider/orders/{id}/substitutions': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Suggest replacement item when original SKU is out of stock',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Substitution sent to customer' } },
      },
    },
    '/rider/orders/{id}/receipt': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Upload store register receipt & mark out for delivery',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Out for delivery' } },
      },
    },
    '/rider/orders/{id}/complete': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Verify 4-digit handover OTP & complete delivery',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Delivered' } },
      },
    },
    '/rider/payouts': {
      get: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Get rider earnings, tips & payout history',
        responses: { 200: { description: 'Payouts' } },
      },
    },
    '/rider/payouts/cashout': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Instant Raast/wallet payout withdrawal',
        responses: { 201: { description: 'Payout processed' } },
      },
    },
    '/rider/cash-deposit': {
      post: {
        tags: ['Rider Portal'],
        security: [{ bearerAuth: [] }],
        summary: 'Deposit collected COD cash and unfreeze rider wallet',
        responses: { 200: { description: 'Cash deposited' } },
      },
    },
    '/admin/dashboard': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Platform-wide KPIs, COD/RAAST ledger & settled orders',
        responses: { 200: { description: 'Admin KPIs' } },
      },
    },
    '/admin/users': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'List all platform users across roles',
        responses: { 200: { description: 'Users' } },
      },
    },
    '/admin/sessions': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Inspect active logins & device sessions',
        responses: { 200: { description: 'Sessions' } },
      },
    },
    '/admin/approvals': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'List pending and approved Rider & Store KYC applications',
        responses: { 200: { description: 'Approvals' } },
      },
    },
    '/admin/approvals/{type}/{id}': {
      patch: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Approve, reject, or revoke Rider/Store KYC',
        parameters: [
          { name: 'type', in: 'path', required: true, schema: { type: 'string', enum: ['rider', 'store'] } },
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: { 200: { description: 'KYC status updated' } },
      },
    },
    '/admin/orders/{id}/reassign': {
      patch: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Reassign order to another rider',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Reassigned' } },
      },
    },
    '/admin/receipts/{orderId}/approve': {
      patch: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Audit & approve store register receipt payout',
        parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Approved' } },
      },
    },
    '/admin/cms/banners': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'List all CMS banners (active & drafts)',
        responses: { 200: { description: 'Banners' } },
      },
      post: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Create new CMS promotional banner',
        responses: { 201: { description: 'Created' } },
      },
    },
    '/admin/coupons': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'List all promo coupons',
        responses: { 200: { description: 'Coupons' } },
      },
      post: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Create & publish promo coupon',
        responses: { 201: { description: 'Published' } },
      },
    },
    '/admin/config': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Get commission, delivery fee, floating cash limit & runtime config',
        responses: { 200: { description: 'Config' } },
      },
      put: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Update commission, pricing & runtime config',
        responses: { 200: { description: 'Updated config' } },
      },
    },
    '/admin/broadcasts': {
      post: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Dispatch push notification broadcast campaign',
        responses: { 201: { description: 'Broadcast sent' } },
      },
    },
    '/admin/audit-logs': {
      get: {
        tags: ['Admin Control Center'],
        security: [{ bearerAuth: [] }],
        summary: 'Query security & operational audit trail',
        responses: { 200: { description: 'Audit logs' } },
      },
    },
    '/cms/banners': {
      get: {
        tags: ['Reviews, Chat, Notifications & Uploads'],
        summary: 'Get active Home CMS banners sorted by priority',
        responses: { 200: { description: 'Active banners' } },
      },
    },
    '/reviews/orders/{orderId}': {
      post: {
        tags: ['Reviews, Chat, Notifications & Uploads'],
        security: [{ bearerAuth: [] }],
        summary: 'Submit store rating, rider rating & 100% rider tip',
        parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Review & tip saved' } },
      },
    },
    '/orders/{orderId}/messages': {
      get: {
        tags: ['Reviews, Chat, Notifications & Uploads'],
        security: [{ bearerAuth: [] }],
        summary: 'Fetch order chat messages',
        parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Messages' } },
      },
      post: {
        tags: ['Reviews, Chat, Notifications & Uploads'],
        security: [{ bearerAuth: [] }],
        summary: 'Send chat message or photo in order thread',
        parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 201: { description: 'Message sent' } },
      },
    },
    '/notifications': {
      get: {
        tags: ['Reviews, Chat, Notifications & Uploads'],
        security: [{ bearerAuth: [] }],
        summary: 'Get user notifications inbox & unread count',
        responses: { 200: { description: 'Notifications' } },
      },
    },
    '/uploads/image': {
      post: {
        tags: ['Reviews, Chat, Notifications & Uploads'],
        security: [{ bearerAuth: [] }],
        summary: 'Upload image (Cloudinary when configured, local fallback otherwise)',
        responses: { 201: { description: 'Uploaded URL returned' } },
      },
    },
  },
};

module.exports = swaggerSpec;
