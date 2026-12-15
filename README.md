# InstaGrocery Backend (Node.js + Express.js + MongoDB)

Production-quality REST API backend built specifically for the **InstaGrocery Flutter application** across all 4 roles: **Customer**, **Shopkeeper (Mart Partner)**, **Rider**, and **Admin**.

## Quick Start

### 1. Configure Environment
```bash
cp .env.example .env
```
Update `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and optionally `CLOUDINARY_*` keys in `.env`.

### 2. Install Dependencies
```bash
npm install
```

### 3. Seed Demo Data (Optional — Dev Mode Auto-Seeds Empty DB)
```bash
npm run seed
```
Seeded demo accounts matching Flutter `LoginScreen`:
- **Customer**: `hamza@customer.com` / `customer123`
- **Rider**: `aliraza@expressrider.com` / `rider123`
- **Shopkeeper**: `manager@imtiazsupermarket.com` / `shopkeeper123`
- **Admin**: `admin@instagrocery.com` / `superadmin123`

### 4. Start Server
```bash
npm run dev    # development with nodemon
npm start      # production
```
- API Base URL: `http://localhost:5000/api/v1`
- Swagger / OpenAPI UI: `http://localhost:5000/api-docs`
- OpenAPI JSON: `http://localhost:5000/api-docs.json`
- Health Check: `http://localhost:5000/health`

### 5. Run Automated Tests
```bash
npm test
```

## Connecting the Flutter Frontend
From the `frontend/` directory, pass your running backend URL when launching Flutter without modifying any Flutter source files:
```bash
cd ../frontend
flutter run --dart-define=API_URL=http://10.0.2.2:5000
```
(Use `http://localhost:5000` for Chrome/Desktop or your LAN IP for physical devices.)

## Postman Collection
Import `postman/InstaGrocery_Backend.postman_collection.json` into Postman to test all four roles end-to-end.

## Architecture & Plan
See [BACKEND_PLAN.md](./BACKEND_PLAN.md) for the full Flutter inspection summary, MongoDB collections inventory, and documented architectural assumptions.
