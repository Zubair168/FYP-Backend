const request = require('supertest');
const app = require('../src/app');
const { seedDatabase } = require('../src/seeds/seedData');
const User = require('../src/models/User');
const Order = require('../src/models/Order');
const Review = require('../src/models/Review');

const API = '/api/v1';

describe('Extended Role Flows, Payments, Chat, Notifications & Uploads', () => {
  let customerToken;
  let shopkeeperToken;
  let riderToken;
  let adminToken;

  beforeAll(async () => {
    await seedDatabase({ silent: true });

    const [c, s, r, a] = await Promise.all([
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

    customerToken = c.body.data.accessToken;
    shopkeeperToken = s.body.data.accessToken;
    riderToken = r.body.data.accessToken;
    adminToken = a.body.data.accessToken;
  });

  test('supports tokenized card & JazzCash/EasyPaisa wallet payments, plus order receipt', async () => {
    const cardRes = await request(app)
      .post(`${API}/payment-methods/cards`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        cardholderName: 'Muhammad Hamza',
        brand: 'Visa',
        last4: '4242',
        expiryMonth: '12',
        expiryYear: '2028',
      });
    expect(cardRes.status).toBe(201);
    const cardId = cardRes.body.data.card._id;

    const orderRes = await request(app)
      .post(`${API}/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        storeId: 'store_imtiaz',
        deliveryAddress: 'Phase 3 DHA Lahore',
        paymentMethod: 'JazzCash',
        items: [{ productId: 'prod_dawn_bread', quantity: 4 }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.order._id;

    const walletPay = await request(app)
      .post(`${API}/payments/wallet/initiate`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        orderId,
        provider: 'JazzCash',
        walletPhone: '03001234567',
      });
    expect(walletPay.status).toBe(200);
    expect(walletPay.body.data.order.paymentStatus).toBe('Paid');

    const cardCharge = await request(app)
      .post(`${API}/payments/card/charge`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ orderId, cardId });
    expect(cardCharge.status).toBe(200);
    expect(cardCharge.body.data.transaction.cardLast4).toBe('4242');

    const receiptRes = await request(app)
      .get(`${API}/orders/${orderId}/receipt`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.data.orderNumber).toBeDefined();
  });

  test('supports shopkeeper item modification, payouts, and admin order/receipt controls', async () => {
    const orderRes = await request(app)
      .post(`${API}/orders`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        storeId: 'store_imtiaz',
        deliveryAddress: 'DHA Phase 3 Lahore',
        paymentMethod: 'COD',
        items: [{ productId: 'prod_olpers_1l', quantity: 2 }],
      });
    const orderId = orderRes.body.data.order._id;

    // Shopkeeper modifies items per customer chat request
    const modRes = await request(app)
      .patch(`${API}/shopkeeper/orders/${orderId}/items`)
      .set('Authorization', `Bearer ${shopkeeperToken}`)
      .send({
        items: [
          {
            productName: "Olper's Full Cream Milk",
            price: 285,
            quantity: 1,
            unit: '1 Litre',
          },
          {
            productName: 'Dawn Bran Bread Medium',
            price: 140,
            quantity: 1,
            unit: '1 Loaf',
          },
        ],
      });
    expect(modRes.status).toBe(200);
    expect(modRes.body.data.order.status).toBe('updated_store_mod');
    expect(modRes.body.data.order.subtotal).toBe(425);

    const shopPayouts = await request(app)
      .get(`${API}/shopkeeper/payouts`)
      .set('Authorization', `Bearer ${shopkeeperToken}`);
    expect(shopPayouts.status).toBe(200);

    // Admin reassigns rider & force delivers & approves receipt
    const ali = await User.findOne({ email: 'aliraza@expressrider.com' });
    const reassign = await request(app)
      .patch(`${API}/admin/orders/${orderId}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ riderId: ali._id.toString() });
    expect(reassign.status).toBe(200);

    await request(app)
      .post(`${API}/shopkeeper/orders/${orderId}/receipt`)
      .set('Authorization', `Bearer ${shopkeeperToken}`)
      .send({ registerAmount: 425 });

    const auditApprove = await request(app)
      .patch(`${API}/admin/receipts/${orderId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ auditStatus: 'approved' });
    expect(auditApprove.status).toBe(200);
    expect(auditApprove.body.data.order.receipt.auditStatus).toBe('approved');

    const forceDeliver = await request(app)
      .patch(`${API}/admin/orders/${orderId}/force-deliver`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(forceDeliver.status).toBe(200);
    expect(forceDeliver.body.data.order.status).toBe('delivered');
  });

  test('supports order chat, notifications, uploads fallback, FAQs, and app feedback', async () => {
    const activeOrder = await Order.findOne({ orderNumber: 'ORD-94821' });

    const chatSend = await request(app)
      .post(`${API}/orders/${activeOrder._id}/messages`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ text: 'Please check expiry date on milk' });
    expect(chatSend.status).toBe(201);

    const chatList = await request(app)
      .get(`${API}/orders/${activeOrder._id}/messages`)
      .set('Authorization', `Bearer ${riderToken}`);
    expect(chatList.status).toBe(200);
    expect(chatList.body.data.messages.length).toBeGreaterThanOrEqual(1);

    // Notifications read & delete
    const notifs = await request(app)
      .get(`${API}/notifications`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(notifs.status).toBe(200);
    expect(notifs.body.data.notifications.length).toBeGreaterThanOrEqual(1);

    const firstId = notifs.body.data.notifications[0]._id;
    const markRead = await request(app)
      .patch(`${API}/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(markRead.status).toBe(200);
    expect(markRead.body.data.notification.isRead).toBe(true);

    // Multipart upload local fallback (tiny 1x1 PNG buffer)
    const pngBuffer = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const upRes = await request(app)
      .post(`${API}/uploads/image`)
      .set('Authorization', `Bearer ${customerToken}`)
      .attach('file', pngBuffer, { filename: 'test.png', contentType: 'image/png' });
    expect(upRes.status).toBe(201);
    expect(upRes.body.data.secure_url).toContain('/uploads/');

    // Support & Feedback
    const faqRes = await request(app).get(`${API}/support/faqs`);
    expect(faqRes.status).toBe(200);
    expect(faqRes.body.data.faqs.length).toBeGreaterThanOrEqual(5);

    const fbRes = await request(app)
      .post(`${API}/reviews/feedback`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ rating: 5, comment: 'Smooth experience!' });
    expect(fbRes.status).toBe(201);
  });

  test('persists live support chat messages and updates real unread counts in /chat/summary', async () => {
    const uniqueText = 'Need help checking delivery slot without active order';
    const sendRes = await request(app)
      .post(`${API}/chat/support/messages`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ text: uniqueText });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.data.message.threadType).toBe('support');
    expect(sendRes.body.data.message.text).toBe(uniqueText);

    const summaryBefore = await request(app)
      .get(`${API}/chat/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryBefore.status).toBe(200);
    expect(summaryBefore.body.data.supportUnreadCount).toBeGreaterThanOrEqual(1);
    expect(summaryBefore.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    const adminList = await request(app)
      .get(`${API}/chat/support/messages`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    const saved = adminList.body.data.messages.find((m) => m.text === uniqueText);
    expect(saved).toBeDefined();

    const summaryAfter = await request(app)
      .get(`${API}/chat/summary`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryAfter.status).toBe(200);
    expect(summaryAfter.body.data.supportUnreadCount).toBe(0);

    const customerList = await request(app)
      .get(`${API}/chat/support/messages`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(customerList.status).toBe(200);
    expect(customerList.body.data.messages.some((m) => m.text === uniqueText)).toBe(true);
  });
});
