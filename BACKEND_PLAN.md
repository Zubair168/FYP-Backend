# InstaGrocery — Backend Architecture & Development Plan

> Derived directly from a full inspection of the existing **InstaGrocery Flutter application** (`lib/models/`, `lib/providers/`, `lib/services/`, `lib/routes/`, and all 4 multi-role screen portals: Customer, Shopkeeper, Rider/Shopper, and Super Admin).

---

## 1. Flutter Frontend Audit Summary

### Existing Domain Models & State (`lib/models/`, `lib/providers/`, `lib/services/`)
- `StoreModel` (`lib/models/store_model.dart`): `id`, `name`, `logoUrl`, `coverUrl`, `address`, `rating`, `reviewCount`, `deliveryTime`, `deliveryFee`, `distance`, `isOpen`, `openingHours`, `categories`, `latitude`, `longitude`.
- `GroceryProductModel` (`lib/models/grocery_product_model.dart`): `id`, `storeId`, `name`, `category`, `imageUrl`, `description`, `price`, `originalPrice`, `unit`, `barcode`, `isAvailable`, `stock`, `rating`.
- `GroceryOrderModel` & `GroceryOrderItem` (`lib/models/grocery_order_model.dart`): `orderId`, `customerId`, `customerName`, `customerPhone`, `deliveryAddress`, `storeId`, `storeName`, `storeAddress`, `shopperId`, `shopperName`, `shopperPhone`, `items`, `status`, `otpCode`, `subtotal`, `deliveryFee`, `discount`, `total`, `paymentMethod`, `paymentStatus`, `receiptImageUrl`, `createdAt`.
- `SubstitutionModel` (`lib/models/substitution_model.dart`): `id`, `orderId`, `originalProductId`, `originalProductName`, `originalPrice`, `originalUnit`, `replacementProductId`, `replacementProductName`, `replacementPrice`, `replacementUnit`, `replacementImageUrl`, `status` (`pending`, `approved`, `rejected`).
- `CmsBannerModel` (`lib/models/cms_banner_model.dart`): `id`, `title`, `subtitle`, `imageUrl`, `tag`, `targetType` (`category`, `store`, `coupon`, `all_stores`, `general`), `targetValue`, `isActive`, `priority`, `clicksCount`.
- `CartProvider` (`lib/providers/cart_provider.dart`): Enforces the **Single-Mart Cart Isolation Rule** (a basket may contain items from only one store at a time; switching stores requires explicit replacement).

### Four-Role Ecosystem & Interaction Map
1. **Customer**:
   - Registers/logs in, resets password via 4-digit OTP, manages profile + avatar upload, delivery preferences (`substitutionPreference`, `preferredDeliverySlot`, `requireHandoverOtp`, notification toggles, language).
   - Manages delivery addresses & checks hyperlocal store distance/zone coverage via Haversine coordinates (`LocationPickerScreen`).
   - Discovers marts (`AllStoresScreen`, `HomeScreen`, `MartCatalogScreen`), searches products/stores (`SearchScreen`), scans package barcodes (`GroceryScannerScreen`), compares products, saves wishlist items.
   - Manages single-store cart, validates promo vouchers (`WELCOME50`, `EID2026`, `FREESHIP`, `FRESH20`, etc.), calculates checkout quote, pays via `COD`, `State Bank RAAST QR`, `JazzCash`, `EasyPaisa`, or tokenized `Card`.
   - Tracks live rider route (`OsmRouteMapWidget`), views confidential 4-digit **Delivery Handover OTP**, approves/declines rider **Item Substitutions**, chats in real-time with rider/support, confirms delivery, cancels or requests returns, views store thermal POS receipt, and rates Store + Rider + leaves 100% direct **Rider Tip**.
2. **Shopkeeper (Mart Partner)**:
   - Manages store open/closed status, operating hours, delivery radius, and RAAST ID.
   - Performs full inventory CRUD, inline stock/price updates, barcode generation, and **Bulk CSV Catalog Import** (`title, category, price_pkr, unit, stock_qty, barcode, image_url`).
   - Processes live store order queue: modifies items per customer chat request, scans item barcodes during packing, generates/uploads POS Sales Receipt, marks order `ready_for_pickup`, and hands over to rider.
   - Views gross sales, platform commission deduction (default 5%), and net mart payouts.
3. **Rider / Shopper**:
   - Submits legal **KYC** (13-digit CNIC, CNIC front/back, driving license, bike registration, guarantor/Zamin details, and signs **Rs. 5,000 Anti-Theft Floating Cash Limit Policy**).
   - Toggles Online/Offline availability & streams GPS location.
   - Views radar pool of incoming orders (with base pay, surge bonus, weight, distance, 60s dispatch timer), submits **inDrive-style Fare Counter-Offers**, or accepts/rejects dispatches.
   - Completes store shopping checklist via barcode scanner verification (`BarcodeScannerScreen`), sends out-of-stock **Substitution Proposals** to customer, submits store register receipt, navigates delivery route, verifies 4-digit **Delivery Handover OTP**, collects COD cash (tracked against Rs. 5,000 auto-freeze threshold), deposits cash, and requests instant **Raast / Wallet / Bank Payouts**.
4. **Admin / Super Admin**:
   - Monitors live platform KPIs, reconciled revenue, COD vs RAAST ledger, and settled commissions.
   - Reviews & approves/rejects/revokes Rider & Store **KYC** dossiers.
   - Suspends/reactivates users (protecting Super Admin accounts), inspects & revokes **Active Login Sessions**.
   - Audits live & settled orders, reassigns riders, force-delivers, cancels & refunds, and audits/approves store register receipts & payouts.
   - Manages **CMS Promo Banners** (create/edit/toggle/reorder/reset/CTR clicks), **Discount Coupons**, **Commission & Delivery Pricing & Floating Cash Rules**, **Runtime Settings** (maintenance mode, auto-dispatch, search radius), **FCM Push Broadcast Campaigns**, **Featured Platform Reviews**, and immutable **Security Audit Logs**.

---

## 2. Backend Module Architecture (`backend/src/`)

```text
backend/
├── src/
│   ├── config/          # env validation, db connection, cloudinary & swagger config
│   ├── constants/       # roles, order statuses, payment methods, error codes
│   ├── docs/            # OpenAPI 3.0 specification builder & Postman collection generator
│   ├── middleware/      # auth (JWT + RBAC), validate (Zod), rateLimiter, upload (Multer), errorHandler
│   ├── models/          # 19 Mongoose ODM schemas & indexes
│   ├── modules/         # Clean modular domain controllers + routes + validators + services
│   │   ├── admin/       # KPI dashboard, KYC approvals, users, sessions, receipts, config, broadcasts, audit logs
│   │   ├── addresses/   # Address CRUD + Haversine delivery zone check
│   │   ├── auth/        # Register, login, refresh, logout, forgot/verify/reset password, profile & preferences
│   │   ├── cart/        # Single-mart isolated cart operations
│   │   ├── catalog/     # Categories, stores, products, search, barcode lookup, compare, wishlist
│   │   ├── chat/        # Order-scoped messaging + quick photo support
│   │   ├── cms/         # Public active CMS banners + CTR tracking + admin CMS management
│   │   ├── notifications/ # Inbox, unread count, read/delete, internal push/notification dispatcher
│   │   ├── orders/      # Customer checkout quote, place order, track, substitution respond, cancel, return, confirm
│   │   ├── payments/    # RAAST QR initiate/confirm, JazzCash/EasyPaisa MPIN wallet, tokenized card management
│   │   ├── reviews/     # Product reviews, Order store+rider reviews with tip crediting, app feedback
│   │   ├── rider/       # KYC, availability/GPS, radar pool, accept/reject/counter-offer, checklist scan, OTP delivery, payouts, cash deposit
│   │   ├── shopkeeper/  # Store profile/toggle, product CRUD, bulk CSV upload, packing scan, edit items, receipt, payouts
│   │   ├── support/     # FAQs, Terms of Service & Privacy Policy
│   │   ├── uploads/     # Cloudinary-ready / local fallback image upload endpoint
│   │   └── vouchers/    # Voucher listing & promo code validation
│   ├── seeds/           # Idempotent demo seeder matching Flutter MockGroceryData & credentials
│   ├── utils/           # AppError, asyncHandler, haversine, csvParser, otpGenerator, auditLogger
│   ├── app.js           # Express application wiring (Helmet, CORS, Rate Limit, Swagger, routes)
│   └── server.js        # Entry point (DB connect + HTTP listen + graceful shutdown)
├── tests/               # Jest + Supertest + mongodb-memory-server integration test suite
└── postman/             # Importable Postman Collection v2.1 JSON
```

---

## 3. MongoDB Data Model Inventory (19 Collections)
1. `users` — multi-role accounts (`customer`, `shopkeeper`, `rider`, `admin`), auth credentials, preferences, loyalty tier, rider KYC/cash/payout balances, FCM tokens.
2. `sessions` — active login tracking (`deviceInfo`, `ipAddress`, `isOnline`, `refreshTokenHash`, `revokedAt`).
3. `otp_tokens` — hashed 4-digit password reset OTPs with TTL expiration.
4. `addresses` — customer delivery addresses with Geo/lat-lng coordinates and `isDefault`.
5. `stores` — partner supermarkets/marts, geo-coordinates, delivery fee/time, categories, commission override, KYC docs & approval status, follower list.
6. `categories` — grocery categories (`slug`, `name`, `icon`, `displayOrder`).
7. `products` — store-isolated SKUs with `barcode`, `unit`, `price`, `originalPrice`, `stock`, `shelfLocation`, `specifications`.
8. `wishlists` — per-user saved product IDs.
9. `carts` — per-user single-mart basket (`storeId`, `items`).
10. `vouchers` — promo codes (`percentage`, `flat`, `free_delivery`), store scoping, usage limits, expiry.
11. `payment_cards` — tokenized card metadata (`brand`, `last4`, `expiryMonth`, `expiryYear`, `token` — zero raw PAN/CVV).
12. `payment_transactions` — immutable payment & refund ledger (`COD`, `RAAST`, `JazzCash`, `EasyPaisa`, `Card`).
13. `orders` — complete order lifecycle, items, substitutions, packing scan flags, 4-digit `otpCode`, financial split, POS receipt & audit status, rider counter-offers, cancellation/return metadata, timeline events.
14. `rider_payouts` — rider earnings withdrawals (`Raast`, `EasyPaisa`, `JazzCash`, `Bank Transfer`) and cash deposits.
15. `reviews` — product reviews, store+rider delivery ratings, rider tips, `isFeatured` flag.
16. `feedbacks` — general app feedback submissions.
17. `chat_messages` — order-scoped buyer/rider/support conversation thread.
18. `notifications` — per-user inbox alerts & broadcast deliveries.
19. `cms_banners`, `broadcast_campaigns`, `platform_configs`, `audit_logs`, `search_histories` — CMS carousels, push broadcasts, runtime/commission singleton, security audit trail, recent searches.

---

## 4. Documented Architectural Assumptions
1. **Flutter Login Demo Credentials & Role Aliases**: Flutter `LoginScreen` uses role names `customer`, `rider`, `shopkeeper`, `admin` (and `AdminUsersScreen` uses `SHOPPER`, `STORE_OWNER`, `SUPER ADMIN`). The backend normalizes role aliases (`shopper -> rider`, `store_owner -> shopkeeper`) and seeds the exact credentials from `LoginScreen` (`hamza@customer.com`, `aliraza@expressrider.com`, `manager@imtiazsupermarket.com`, `admin@instagrocery.com`) plus `AdminUsersScreen` (`faaizahmed418@gmail.com`, `zain1@gmail.com`).
2. **Admin Self-Registration Guard**: Public `POST /auth/register` allows `customer`, `rider`, and `shopkeeper` freely; registering as `admin` requires an `adminInviteCode` matching `process.env.ADMIN_INVITE_CODE` (default documented in `.env.example`) to prevent privilege escalation in production.
3. **Payment Gateway & RAAST Simulation**: RAAST P2M, JazzCash, EasyPaisa, and Card gateways expose clean adapter endpoints (`/payments/raast/*`, `/payments/wallet/*`, `/payments/card/*`) ready for live provider webhook credentials without handling raw card PAN/CVV on the backend.
4. **Cloudinary Storage Adapter**: When `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` are configured in `.env`, Multer uploads stream directly to Cloudinary; otherwise uploads are stored safely under `backend/uploads/` and served over `/uploads/...` so local testing works out of the box.
5. **Password Hashing (`bcryptjs`)**: Uses `bcryptjs` (pure-JS implementation of standard OpenBSD bcrypt `$2a$`/`$2b$` format) to ensure zero native C++ build friction across Node v20–v24 environments on Windows/Linux while remaining 100% bcrypt-compatible.
6. **Legacy E-Commerce Screens**: Flutter screens with legacy electronics/fashion mock data (`FilterScreen`, `CompareProductsScreen`, `CancelRequestScreen`, `ReturnRequestScreen`, `VendorProfileScreen`) are fully supported through grocery-compatible APIs (`GET /products` filtering, `GET /products/compare`, `POST /orders/:id/cancel`, `POST /orders/:id/return`, `GET /stores/:id`).
