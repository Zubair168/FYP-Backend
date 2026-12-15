const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const { seedDatabase } = require('../src/seeds/seedData');
const User = require('../src/models/User');
const Order = require('../src/models/Order');
const Product = require('../src/models/Product');

const API = '/api/v1';

describe('InstaGrocery Complete Backend Integration Suite', () => {
  let customerToken;
  let shopkeeperToken;
  let riderToken;
  let adminToken;

  beforeAll(async () => {
    await seedDatabase({ silent: true });

    const [custLogin, shopLogin, riderLogin, adminLogin] = await Promise.all([
      request(app).post(`${API}/auth/login`).send({
        email: 'hamza@customer.com',
        password: 'customer123',
      }),
      request(app).post(`${API}/auth/login`).send({
        email: 'manager@imtiazsupermarket.com',
        password: 'shopkeeper123',
      }),
      request(app).post(`${API}/auth/login`).send({
        email: 'aliraza@expressrider.com',
        password: 'rider123',
      }),
      request(app).post(`${API}/auth/login`).send({
        email: 'admin@instagrocery.com',
        password: 'superadmin123',
      }),
    ]);

    customerToken = custLogin.body.data.accessToken;
    shopkeeperToken = shopLogin.body.data.accessToken;
    riderToken = riderLogin.body.data.accessToken;
    adminToken = adminLogin.body.data.accessToken;
  });

  // ---------------------------------------------------------------------------
  // 1. HEALTH & SWAGGER
  // ---------------------------------------------------------------------------
  describe('Health & OpenAPI Documentation', () => {
    test('GET /health returns 200 OK', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.service).toBe('InstaGrocery API');
    });

    test('GET /api-docs.json exposes OpenAPI 3.0 spec', async () => {
      const res = await request(app).get('/api-docs.json');
      expect(res.status).toBe(200);
      expect(res.body.openapi).toBe('3.0.3');
      expect(res.body.paths['/orders']).toBeDefined();
    });
  });

  // ---------------------------------------------------------------------------
  // 2. AUTHENTICATION, RBAC, OTP RESET & PROFILE
  // ---------------------------------------------------------------------------
  describe('Authentication, Password Reset & Profile', () => {
    test('blocks public admin registration without invite code', async () => {
      const res = await request(app).post(`${API}/auth/register`).send({
        displayName: 'Rogue Admin',
        email: 'rogue@example.com',
        password: 'password123',
        role: 'admin',
      });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('ADMIN_INVITE_REQUIRED');
    });

    test('registers new customer, supports forgot-password 4-digit OTP flow, and logout revokes token', async () => {
      const reg = await request(app).post(`${API}/auth/register`).send({
        displayName: 'Test Buyer',
        email: 'buyer.otp@example.com',
        phone: '+92 300 9998877',
        password: 'oldpassword1',
        role: 'customer',
      });
      expect(reg.status).toBe(201);
      expect(reg.body.data.user.role).toBe('customer');
      const token = reg.body.data.accessToken;

      const forgot = await request(app)
        .post(`${API}/auth/forgot-password`)
        .send({ email: 'buyer.otp@example.com' });
      expect(forgot.status).toBe(200);
      const otp = forgot.body.data.devOtp;
      expect(otp).toHaveLength(4);

      const verify = await request(app)
        .post(`${API}/auth/verify-otp`)
        .send({ email: 'buyer.otp@example.com', otp });
      expect(verify.status).toBe(200);
      const resetToken = verify.body.data.resetToken;

      const reset = await request(app).post(`${API}/auth/reset-password`).send({
        email: 'buyer.otp@example.com',
        resetToken,
        newPassword: 'newpassword2',
      });
      expect(reset.status).toBe(200);

      // Old session revoked on password reset
      const meAfterReset = await request(app)
        .get(`${API}/users/me`)
        .set('Authorization', `Bearer ${token}`);
      expect(meAfterReset.status).toBe(401);

      const relogin = await request(app).post(`${API}/auth/login`).send({
        email: 'buyer.otp@example.com',
        password: 'newpassword2',
      });
      expect(relogin.status).toBe(200);

      const logout = await request(app)
        .post(`${API}/auth/logout`)
        .set('Authorization', `Bearer ${relogin.body.data.accessToken}`);
      expect(logout.status).toBe(200);

      const meAfterLogout = await request(app)
        .get(`${API}/users/me`)
        .set('Authorization', `Bearer ${relogin.body.data.accessToken}`);
      expect(meAfterLogout.status).toBe(401);
    });

    test('validates inputs and prevents already signed-up user from signing up again', async () => {
      // Weak password and invalid phone should fail validation
      const invalidRes = await request(app).post(`${API}/auth/register`).send({
        displayName: 'New Buyer',
        email: 'valid.newbuyer@example.com',
        phone: '123',
        password: 'onlyletters',
      });
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.code).toBe('VALIDATION_ERROR');

      // Existing email cannot sign up again
      const dupEmailRes = await request(app).post(`${API}/auth/register`).send({
        displayName: 'Duplicate Email',
        email: 'HAMZA@customer.com',
        phone: '03009911223',
        password: 'password123',
      });
      expect(dupEmailRes.status).toBe(409);
      expect(dupEmailRes.body.code).toBe('EMAIL_EXISTS');

      // Existing normalized phone (+92 300 1234567 == 03001234567) cannot sign up again
      const dupPhoneRes = await request(app).post(`${API}/auth/register`).send({
        displayName: 'Duplicate Phone',
        email: 'brandnew.email@example.com',
        phone: '0300-1234567',
        password: 'password123',
      });
      expect(dupPhoneRes.status).toBe(409);
      expect(dupPhoneRes.body.code).toBe('PHONE_EXISTS');

      // Already authenticated user cannot register while signed in
      const activeSessionRes = await request(app)
        .post(`${API}/auth/register`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          displayName: 'SignedIn ReRegister',
          email: 'another.unique@example.com',
          phone: '03459988776',
          password: 'password123',
        });
      expect(activeSessionRes.status).toBe(409);
      expect(activeSessionRes.body.code).toBe('ALREADY_SIGNED_UP');
    });

    test('updates profile, preferences, and FCM token', async () => {
      const prefRes = await request(app)
        .patch(`${API}/users/me/preferences`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          substitutionPreference: 'Call Me Before Any Replacement',
          preferredDeliverySlot: 'Today Evening (06:00 PM - 08:00 PM)',
          requireHandoverOtp: true,
        });
      expect(prefRes.status).toBe(200);
      expect(prefRes.body.data.preferences.substitutionPreference).toBe(
        'Call Me Before Any Replacement'
      );

      const fcmRes = await request(app)
        .put(`${API}/users/me/fcm-token`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ fcmToken: 'fcm_device_token_abc123' });
      expect(fcmRes.status).toBe(200);

      const dashRes = await request(app)
        .get(`${API}/users/me/dashboard`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.stats.activeOrdersCount).toBeGreaterThanOrEqual(1);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. ADDRESSES, STORES, PRODUCTS, BARCODE, SEARCH & WISHLIST
  // ---------------------------------------------------------------------------
  describe('Catalog, Addresses, Search & Wishlist', () => {
    test('checks hyperlocal delivery zone and manages addresses', async () => {
      const zone = await request(app).get(
        `${API}/addresses/check-zone?lat=31.4705&lng=74.4098`
      );
      expect(zone.status).toBe(200);

      const searchGeo = await request(app).get(
        `${API}/addresses/geocode/search?q=Gulberg&limit=5`
      );
      expect(searchGeo.status).toBe(200);
      expect(Array.isArray(searchGeo.body.data.suggestions)).toBe(true);
      expect(searchGeo.body.data.suggestions.length).toBeGreaterThanOrEqual(1);
      expect(searchGeo.body.data.suggestions.length).toBeLessThanOrEqual(5);

      const reverseGeo = await request(app).get(
        `${API}/addresses/geocode/reverse?lat=31.4705&lng=74.4098`
      );
      expect(reverseGeo.status).toBe(200);
      expect(reverseGeo.body.data.fullAddress).toBeTruthy();
      expect(reverseGeo.body.data.zoneStatus).toBeTruthy();
      expect(zone.body.data.isServiceable).toBe(true);
      expect(zone.body.data.nearestStore).toBeDefined();

      const createAddr = await request(app)
        .post(`${API}/addresses`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          label: 'Office',
          streetLine1: 'Suite 201, Main Boulevard, Gulberg III',
          city: 'Lahore',
          isDefault: true,
        });
      expect(createAddr.status).toBe(201);
      expect(createAddr.body.data.address.isDefault).toBe(true);
    });

    test('lists stores, store catalog, barcode lookup, unified search & wishlist', async () => {
      const storesRes = await request(app).get(`${API}/stores?lat=31.4705&lng=74.4098`);
      expect(storesRes.status).toBe(200);
      expect(storesRes.body.data.stores.length).toBeGreaterThanOrEqual(6);

      const catalogRes = await request(app).get(`${API}/stores/store_imtiaz/catalog`);
      expect(catalogRes.status).toBe(200);
      expect(catalogRes.body.data.products.length).toBeGreaterThanOrEqual(5);

      const barcodeRes = await request(app).get(
        `${API}/products/lookup/barcode/896400010012`
      );
      expect(barcodeRes.status).toBe(200);
      expect(barcodeRes.body.data.product.slug).toBe('prod_olpers_1l');

      const searchRes = await request(app)
        .get(`${API}/search?q=Milk`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.products.length).toBeGreaterThanOrEqual(1);

      const wishRes = await request(app)
        .post(`${API}/wishlist/prod_dawn_bread`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(wishRes.status).toBe(200);
      expect(wishRes.body.data.items.length).toBeGreaterThanOrEqual(3);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. MULTI-VENDOR CART, RS. 500 MINIMUM LIMIT, CHECKOUT & DIGITAL PAYMENTS
  // ---------------------------------------------------------------------------
  describe('Multi-Vendor Cart, Minimum Rs. 500 Order & Batch Checkout', () => {
    test('allows multi-mart items in same cart, blocks < Rs. 500, and splits checkout into separate mart orders', async () => {
      await request(app)
        .delete(`${API}/cart`)
        .set('Authorization', `Bearer ${customerToken}`);

      // Add from Imtiaz (Rs. 285 * 1 = Rs. 285 < Rs. 500)
      const addImtiaz = await request(app)
        .post(`${API}/cart/items`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId: 'prod_olpers_1l', quantity: 1 });
      expect(addImtiaz.status).toBe(200);
      expect(addImtiaz.body.data.cart.storeGroups).toHaveLength(1);
      expect(addImtiaz.body.data.cart.allStoresMeetMinimum).toBe(false);
      expect(addImtiaz.body.data.cart.storeGroups[0].remainingForMin).toBe(215);

      // Add from Carrefour into SAME cart (multi-vendor cart!)
      const addCarrefour = await request(app)
        .post(`${API}/cart/items`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId: 'prod_carrefour_apples', quantity: 2 });
      expect(addCarrefour.status).toBe(200);
      expect(addCarrefour.body.data.cart.storeGroups).toHaveLength(2);

      // Attempting batch checkout when Imtiaz is < Rs. 500 must fail with MIN_ORDER_NOT_MET
      const blockedBatch = await request(app)
        .post(`${API}/orders/batch`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryAddress: 'House 42-B, DHA Phase 3, Lahore',
          paymentMethod: 'COD',
        });
      expect(blockedBatch.status).toBe(400);
      expect(blockedBatch.body.code).toBe('MIN_ORDER_NOT_MET');

      // Top up Imtiaz to >= Rs. 500 (add another Olper's -> 570)
      const topUp = await request(app)
        .post(`${API}/cart/items`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId: 'prod_olpers_1l', quantity: 1 });
      expect(topUp.status).toBe(200);
      expect(topUp.body.data.cart.allStoresMeetMinimum).toBe(true);

      // Multi-vendor batch checkout creates 2 separate mart orders and clears cart
      const batchRes = await request(app)
        .post(`${API}/orders/batch`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryAddress: 'House 42-B, DHA Phase 3, Lahore',
          paymentMethod: 'COD',
        });
      expect(batchRes.status).toBe(201);
      expect(batchRes.body.data.orderCount).toBe(2);
      expect(batchRes.body.data.orders).toHaveLength(2);
    });

    test('validates promo code, places order, processes RAAST QR & supports cancellation', async () => {
      // Switch back to Imtiaz
      await request(app)
        .post(`${API}/cart/items`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ productId: 'prod_olpers_1l', quantity: 2, replaceCart: true });

      const promoRes = await request(app)
        .post(`${API}/vouchers/validate`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ code: 'WELCOME50', subtotal: 570 });
      expect(promoRes.status).toBe(200);
      expect(promoRes.body.data.discountAmount).toBe(150);

      const quoteRes = await request(app)
        .post(`${API}/checkout/quote`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ promoCode: 'WELCOME50' });
      expect(quoteRes.status).toBe(200);
      expect(quoteRes.body.data.discount).toBe(150);

      const placeRes = await request(app)
        .post(`${API}/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryAddress: 'House 42-B, Sector Z, Phase 3, DHA, Lahore',
          promoCode: 'WELCOME50',
          paymentMethod: 'RAAST',
        });
      expect(placeRes.status).toBe(201);
      const orderId = placeRes.body.data.order._id;
      expect(placeRes.body.data.order.otpCode).toHaveLength(4);

      const raastInit = await request(app)
        .post(`${API}/payments/raast/initiate`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ orderId });
      expect(raastInit.status).toBe(200);
      expect(raastInit.body.data.raastTillId).toBe('923001234567');

      const raastConfirm = await request(app)
        .post(`${API}/payments/raast/confirm`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ orderId, gatewayRef: raastInit.body.data.gatewayRef });
      expect(raastConfirm.status).toBe(200);
      expect(raastConfirm.body.data.order.paymentStatus).toBe('Paid');

      // Cancel order and confirm stock restoration + refunded status
      const stockBeforeCancel = (await Product.findOne({ slug: 'prod_olpers_1l' })).stock;
      const cancelRes = await request(app)
        .post(`${API}/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ reason: 'Ordered by mistake' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.order.status).toBe('cancelled');
      expect(cancelRes.body.data.order.paymentStatus).toBe('Refunded');
      const stockAfterCancel = (await Product.findOne({ slug: 'prod_olpers_1l' })).stock;
      expect(stockAfterCancel).toBe(stockBeforeCancel + 2);
    });
  });

  // ---------------------------------------------------------------------------
  // 5. SHOPKEEPER PORTAL: CSV IMPORT, PACKING, ITEM EDIT & RECEIPT
  // ---------------------------------------------------------------------------
  describe('Shopkeeper Portal Lifecycle', () => {
    test('manages products, imports bulk CSV, modifies order items & issues receipt', async () => {
      const storeRes = await request(app)
        .get(`${API}/shopkeeper/store`)
        .set('Authorization', `Bearer ${shopkeeperToken}`);
      expect(storeRes.status).toBe(200);
      expect(storeRes.body.data.store.slug).toBe('store_imtiaz');

      const csvContent = [
        'title,category,price_pkr,unit,stock_qty,barcode,image_url',
        'Nurpur Pure Butter 200g,Dairy & Eggs,420,200g Pack,40,896400010099,https://example.com/butter.jpg',
        'National Pink Salt,"Rice, Flour & Pulses",70,800g,60,896400010112,https://example.com/salt.jpg',
      ].join('\n');

      const csvRes = await request(app)
        .post(`${API}/shopkeeper/products/bulk-csv`)
        .set('Authorization', `Bearer ${shopkeeperToken}`)
        .send({ csvText: csvContent });
      expect(csvRes.status).toBe(201);
      expect(csvRes.body.data.count).toBeGreaterThanOrEqual(1);

      // Customer places fresh COD order at Imtiaz
      const newOrderRes = await request(app)
        .post(`${API}/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          storeId: 'store_imtiaz',
          deliveryAddress: 'House 42-B, DHA Phase 3, Lahore',
          paymentMethod: 'COD',
          items: [
            { productId: 'prod_olpers_1l', quantity: 2 },
            { productId: 'prod_eggs_12', quantity: 1 },
          ],
        });
      expect(newOrderRes.status).toBe(201);
      const orderId = newOrderRes.body.data.order._id;

      // Shopkeeper scans item by barcode and generates store receipt
      const scanRes = await request(app)
        .patch(`${API}/shopkeeper/orders/${orderId}/scan-item`)
        .set('Authorization', `Bearer ${shopkeeperToken}`)
        .send({ barcode: '896400010012' });
      expect(scanRes.status).toBe(200);
      expect(scanRes.body.data.order.items[0].packedScanned).toBe(true);

      const receiptRes = await request(app)
        .post(`${API}/shopkeeper/orders/${orderId}/receipt`)
        .set('Authorization', `Bearer ${shopkeeperToken}`)
        .send({ registerAmount: 910 });
      expect(receiptRes.status).toBe(201);
      expect(receiptRes.body.data.order.status).toBe('ready_for_pickup');
    });
  });

  // ---------------------------------------------------------------------------
  // 6. RIDER PORTAL: KYC, ACCEPT, BARCODE, SUBSTITUTION, OTP & CASH LIMIT
  // ---------------------------------------------------------------------------
  describe('Rider Portal, Substitutions, OTP Handover & Rs. 5000 Cash Limit', () => {
    test('blocks unapproved rider until Admin approves KYC, then executes full delivery + tip + cash freeze', async () => {
      // Login pending rider Bilal
      const pendingLogin = await request(app).post(`${API}/auth/login`).send({
        email: 'bilal.hassan@grocergo.pk',
        password: 'rider123',
      });
      const bilalToken = pendingLogin.body.data.accessToken;
      const bilalId = pendingLogin.body.data.user._id;

      // Place order for rider workflow (>= Rs. 500 minimum)
      const orderRes = await request(app)
        .post(`${API}/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          storeId: 'store_imtiaz',
          deliveryAddress: 'Street 9, DHA Phase 3, Lahore',
          paymentMethod: 'COD',
          items: [{ productId: 'prod_olpers_1l', quantity: 2 }],
        });
      expect(orderRes.status).toBe(201);
      const orderId = orderRes.body.data.order._id;
      const secretOtp = orderRes.body.data.order.otpCode;

      // Pending rider blocked from accepting
      const blockedAccept = await request(app)
        .post(`${API}/rider/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${bilalToken}`);
      expect(blockedAccept.status).toBe(403);
      expect(blockedAccept.body.code).toBe('KYC_NOT_APPROVED');

      // Admin approves Bilal KYC
      const approveRes = await request(app)
        .patch(`${API}/admin/approvals/rider/${bilalId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'approved' });
      expect(approveRes.status).toBe(200);

      // Rider Ali submits counter-offer and accepts order; Bilal cannot double-claim
      const offerRes = await request(app)
        .post(`${API}/rider/orders/${orderId}/counter-offer`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ offeredPayout: 260 });
      expect(offerRes.status).toBe(201);

      const acceptRes = await request(app)
        .post(`${API}/rider/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${riderToken}`);
      expect(acceptRes.status).toBe(200);
      // Security check: Rider response must NOT leak customer handover OTP
      expect(acceptRes.body.data.order.otpCode).toBeUndefined();

      const doubleClaim = await request(app)
        .post(`${API}/rider/orders/${orderId}/accept`)
        .set('Authorization', `Bearer ${bilalToken}`);
      expect(doubleClaim.status).toBe(409);

      // Rider proposes substitution -> Customer approves
      const subRes = await request(app)
        .post(`${API}/rider/orders/${orderId}/substitutions`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({
          originalProductId: orderRes.body.data.order.items[0].productId,
          replacementProductId: 'prod_milkpak_1l',
        });
      expect(subRes.status).toBe(201);
      const subId = subRes.body.data.substitution._id;

      const custApproveSub = await request(app)
        .post(`${API}/orders/${orderId}/substitutions/${subId}/respond`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ action: 'approve' });
      expect(custApproveSub.status).toBe(200);
      expect(custApproveSub.body.data.order.subtotal).toBe(580);

      // Rider submits receipt & updates live location -> Customer tracks
      const receiptUp = await request(app)
        .post(`${API}/rider/orders/${orderId}/receipt`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ registerAmount: 580 });
      expect(receiptUp.status).toBe(200);
      expect(receiptUp.body.data.order.status).toBe('out_for_delivery');

      await request(app)
        .patch(`${API}/rider/orders/${orderId}/location`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ lat: 31.474, lng: 74.39 });

      const trackRes = await request(app)
        .get(`${API}/orders/${orderId}/track`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(trackRes.status).toBe(200);
      expect(trackRes.body.data.rider.location.lat).toBe(31.474);
      expect(trackRes.body.data.otpCode).toBe(secretOtp);

      // Wrong OTP fails; right OTP completes delivery
      const badOtp = await request(app)
        .post(`${API}/rider/orders/${orderId}/complete`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ otpCode: '0000' });
      expect(badOtp.status).toBe(400);
      expect(badOtp.body.code).toBe('INVALID_OTP');

      const goodOtp = await request(app)
        .post(`${API}/rider/orders/${orderId}/complete`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ otpCode: secretOtp });
      expect(goodOtp.status).toBe(200);
      expect(goodOtp.body.data.order.status).toBe('delivered');

      // Customer rates store + rider and gives Rs. 100 tip
      const reviewRes = await request(app)
        .post(`${API}/reviews/orders/${orderId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          storeRating: 5,
          riderRating: 5,
          tipAmount: 100,
          comment: 'Fast and courteous delivery!',
        });
      expect(reviewRes.status).toBe(201);

      // Enforce Rs. 5,000 Floating Cash Freeze & Deposit Recovery
      const ali = await User.findOne({ email: 'aliraza@expressrider.com' });
      ali.riderProfile.collectedCash = 5200;
      ali.riderProfile.isCashFrozen = true;
      await ali.save();

      const bigOrder = await request(app)
        .post(`${API}/orders`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          storeId: 'store_imtiaz',
          deliveryAddress: 'DHA Phase 3',
          paymentMethod: 'COD',
          items: [{ productId: 'prod_eggs_12', quantity: 2 }],
        });

      const frozenRes = await request(app)
        .post(`${API}/rider/orders/${bigOrder.body.data.order._id}/accept`)
        .set('Authorization', `Bearer ${riderToken}`);
      expect(frozenRes.status).toBe(403);
      expect(frozenRes.body.code).toBe('CASH_LIMIT_EXCEEDED');

      const depositRes = await request(app)
        .post(`${API}/rider/cash-deposit`)
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ amount: 5200 });
      expect(depositRes.status).toBe(200);
      expect(depositRes.body.data.isCashFrozen).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. ADMIN CONTROL CENTER, CMS, CONFIG, BROADCASTS & AUDIT LOGS
  // ---------------------------------------------------------------------------
  describe('Admin Control Center, CMS Banners & Governance', () => {
    test('protects admin from suspension and manages CMS, config, broadcasts & audit logs', async () => {
      const dash = await request(app)
        .get(`${API}/admin/dashboard`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(dash.status).toBe(200);
      expect(dash.body.data.kpis.totalUsers).toBeGreaterThanOrEqual(5);
      expect(dash.body.data.kpis.totalMartsCount).toBeGreaterThanOrEqual(2);
      expect(typeof dash.body.data.kpis.activeRidersCount).toBe('number');

      const adminUser = await User.findOne({ email: 'admin@instagrocery.com' });
      const suspendAdmin = await request(app)
        .patch(`${API}/admin/users/${adminUser._id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'suspended' });
      expect(suspendAdmin.status).toBe(403);

      // Create & track CMS Banner
      const createBanner = await request(app)
        .post(`${API}/admin/cms/banners`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Weekend Mega Savings',
          subtitle: 'Up to 30% OFF',
          tag: 'MEGA DEAL',
          targetType: 'category',
          targetValue: 'Dairy & Eggs',
          isActive: true,
        });
      expect(createBanner.status).toBe(201);
      const bannerId = createBanner.body.data.banner._id;

      const clickRes = await request(app).post(`${API}/cms/banners/${bannerId}/click`);
      expect(clickRes.status).toBe(200);
      expect(clickRes.body.data.clicksCount).toBe(1);

      // Update Platform Config
      const cfgRes = await request(app)
        .put(`${API}/admin/config`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ martCommissionRate: 6.5, baseDeliveryFee: 110 });
      expect(cfgRes.status).toBe(200);
      expect(cfgRes.body.data.config.martCommissionRate).toBe(6.5);

      // Broadcast campaign
      const castRes = await request(app)
        .post(`${API}/admin/broadcasts`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Flash Sale!',
          body: '25% OFF dairy today',
          targetAudience: 'All Registered Customers',
        });
      expect(castRes.status).toBe(201);
      expect(castRes.body.data.campaign.sentCount).toBeGreaterThanOrEqual(2);

      // Audit logs
      const logsRes = await request(app)
        .get(`${API}/admin/audit-logs`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(logsRes.status).toBe(200);
      expect(logsRes.body.data.logs.length).toBeGreaterThanOrEqual(3);
    });
  });
});
