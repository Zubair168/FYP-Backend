const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const swaggerUi = require('swagger-ui-express');

const env = require('./config/env');
const { LOCAL_UPLOAD_DIR } = require('./config/cloudinary');
const { apiLimiter } = require('./middleware/rateLimiter');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const swaggerSpec = require('./docs/swagger');

const { authRouter, usersRouter } = require('./modules/auth/auth.routes');
const addressRouter = require('./modules/addresses/address.routes');
const {
  categoriesRouter,
  storesRouter,
  productsRouter,
  searchRouter,
  wishlistRouter,
} = require('./modules/catalog/catalog.routes');
const cartRouter = require('./modules/cart/cart.routes');
const voucherRouter = require('./modules/vouchers/voucher.routes');
const { checkoutRouter, ordersRouter } = require('./modules/orders/order.routes');
const { cardsRouter, paymentsRouter } = require('./modules/payments/payment.routes');
const shopkeeperRouter = require('./modules/shopkeeper/shopkeeper.routes');
const riderRouter = require('./modules/rider/rider.routes');
const adminRouter = require('./modules/admin/admin.routes');
const reviewRouter = require('./modules/reviews/review.routes');
const chatRouter = require('./modules/chat/chat.routes');
const notificationRouter = require('./modules/notifications/notification.routes');
const supportRouter = require('./modules/support/support.routes');
const cmsRouter = require('./modules/cms/cms.routes');
const uploadRouter = require('./modules/uploads/upload.routes');
const aiRouter = require('./modules/ai/ai.routes');

const app = express();

// Security & Core Middleware
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: env.corsOrigin === '*' ? '*' : env.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true,
  })
);
if (!env.isTest) {
  app.use(morgan('dev'));
}
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use('/uploads', express.static(LOCAL_UPLOAD_DIR));

// Allowlisted HTTPS image proxy for Flutter Web (CanvasKit CORS) on real mall CDNs
const ALLOWED_IMAGE_HOSTS = new Set([
  'g-cdn.blinkco.io',
  'imtiaz-i-new.s3.ap-southeast-1.amazonaws.com',
]);
app.get('/media/image-proxy', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    return res.status(400).json({ success: false, message: 'Invalid image URL' });
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
    return res.status(403).json({ success: false, message: 'Image host not allowed' });
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(parsed.toString(), {
      redirect: 'error',
      signal: controller.signal,
      headers: { 'User-Agent': 'InstaGroceryMediaProxy/1.0' },
    });
    clearTimeout(timer);
    if (!upstream.ok) {
      return res.status(502).end();
    }
    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return res.status(415).end();
    }
    const len = Number(upstream.headers.get('content-length') || 0);
    if (len > 5 * 1024 * 1024) {
      return res.status(413).end();
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) {
      return res.status(413).end();
    }
    res.set('Content-Type', contentType);
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.set('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(buf);
  } catch (_) {
    return res.status(502).end();
  }
});

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    service: 'InstaGrocery API',
    version: '1.0.0',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
  });
});

// Swagger / OpenAPI Docs
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));

// Rate Limiting & API v1 Routes
const api = env.apiPrefix;
app.use(api, apiLimiter);

app.use(`${api}/auth`, authRouter);
app.use(`${api}/users`, usersRouter);
app.use(`${api}/addresses`, addressRouter);
app.use(`${api}/categories`, categoriesRouter);
app.use(`${api}/stores`, storesRouter);
app.use(`${api}/products`, productsRouter);
app.use(`${api}/search`, searchRouter);
app.use(`${api}/wishlist`, wishlistRouter);
app.use(`${api}/cart`, cartRouter);
app.use(`${api}/vouchers`, voucherRouter);
app.use(`${api}/checkout`, checkoutRouter);
app.use(`${api}/orders`, ordersRouter);
app.use(`${api}/orders`, chatRouter);
app.use(`${api}/chat`, chatRouter.supportChatRouter);
app.use(`${api}/payment-methods`, cardsRouter);
app.use(`${api}/payments`, paymentsRouter);
app.use(`${api}/shopkeeper`, shopkeeperRouter);
app.use(`${api}/rider`, riderRouter);
app.use(`${api}/admin`, adminRouter);
app.use(`${api}/reviews`, reviewRouter);
app.use(`${api}/notifications`, notificationRouter);
app.use(`${api}/support`, supportRouter);
app.use(`${api}/cms`, cmsRouter);
app.use(`${api}/uploads`, uploadRouter);
app.use(`${api}/ai`, aiRouter);

// Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
