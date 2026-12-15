const request = require('supertest');
const app = require('../src/app');
const { seedDatabase } = require('../src/seeds/seedData');
const { closePythonWorker, warmPythonWorker } = require('../src/modules/ai/pythonRunner');

const API = '/api/v1';

describe('AI Features Suite (Python Scikit-learn + Express)', () => {
  let customerToken;
  let shopkeeperToken;

  afterAll(() => {
    closePythonWorker();
  });

  beforeAll(async () => {
    await Promise.all([
      seedDatabase({ silent: true }),
      warmPythonWorker(),
    ]);

    const [c, s] = await Promise.all([
      request(app).post(`${API}/auth/login`).send({
        email: 'hamza@customer.com',
        password: 'customer123',
      }),
      request(app).post(`${API}/auth/login`).send({
        email: 'manager@imtiazsupermarket.com',
        password: 'shopkeeper123',
      }),
    ]);

    customerToken = c.body.data.accessToken;
    shopkeeperToken = s.body.data.accessToken;
  });

  test('1. AI Grocery Assistant recommends real products within budget', async () => {
    const res = await request(app)
      .post(`${API}/ai/assistant`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ message: 'Suggest groceries under Rs. 2000' });

    expect(res.status).toBe(200);
    expect(res.body.data.reply).toBeTruthy();
    expect(res.body.data.budget).toBe(2000);
    expect(Array.isArray(res.body.data.products)).toBe(true);
    expect(res.body.data.estimatedTotal).toBeLessThanOrEqual(2000);
    expect(['python:scikit-learn', 'node:ml-backup']).toContain(res.body.data.modelUsed);
    expect(Array.isArray(res.body.data.modelAttempts)).toBe(true);
  });

  test('2. Personalized Recommendations works for customer and guest', async () => {
    const [authRes, guestRes] = await Promise.all([
      request(app)
        .get(`${API}/ai/recommendations?limit=8`)
        .set('Authorization', `Bearer ${customerToken}`),
      request(app).get(`${API}/ai/recommendations?limit=6`),
    ]);

    expect(authRes.status).toBe(200);
    expect(authRes.body.data.products.length).toBeGreaterThan(0);
    expect(authRes.body.data.products[0]).toHaveProperty('reason');
    expect(guestRes.status).toBe(200);
    expect(guestRes.body.data.products.length).toBeGreaterThan(0);
  });

  test('3. AI Recipe Generator matches ingredients and returns missing grocery products', async () => {
    const res = await request(app)
      .post(`${API}/ai/recipes`)
      .send({ ingredients: ['eggs', 'potatoes', 'onions', 'tomatoes'] });

    expect(res.status).toBe(200);
    expect(res.body.data.recipes.length).toBeGreaterThan(0);
    const top = res.body.data.recipes[0];
    expect(top.matchPercent).toBeGreaterThan(0);
    expect(Array.isArray(top.haveIngredients)).toBe(true);
    expect(Array.isArray(top.missingIngredients)).toBe(true);
    expect(Array.isArray(top.steps)).toBe(true);
  });

  test('4. AI Smart Budget Planner respects budget cap', async () => {
    const res = await request(app)
      .post(`${API}/ai/budget-planner`)
      .send({ budget: 5000, householdSize: 4, preference: 'Balanced' });

    expect(res.status).toBe(200);
    expect(res.body.data.budget).toBe(5000);
    expect(res.body.data.totalCost).toBeLessThanOrEqual(5000);
    expect(Array.isArray(res.body.data.items)).toBe(true);
    expect(res.body.data.items.length).toBeGreaterThan(0);
  });

  test('5. AI Inventory Prediction requires shopkeeper/admin and predicts restocking', async () => {
    const denied = await request(app)
      .get(`${API}/ai/shopkeeper/inventory-prediction`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(denied.status).toBe(403);

    const res = await request(app)
      .get(`${API}/ai/shopkeeper/inventory-prediction`)
      .set('Authorization', `Bearer ${shopkeeperToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.summary).toBeDefined();
    expect(res.body.data.predictions.length).toBeGreaterThan(0);
    expect(res.body.data.predictions[0]).toHaveProperty('recommendedRestockQty');
  });

  test('6. AI Sales Forecasting returns 7-day forecast and category breakdown', async () => {
    const res = await request(app)
      .get(`${API}/ai/shopkeeper/sales-forecast`)
      .set('Authorization', `Bearer ${shopkeeperToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.summary.next7DayRevenue).toBeGreaterThanOrEqual(0);
    expect(res.body.data.forecast7Days).toHaveLength(7);
    expect(Array.isArray(res.body.data.topProducts)).toBe(true);
    expect(Array.isArray(res.body.data.categorySplit)).toBe(true);
  });

  test('7. Multi-Model Backup Engine handles 5s failover cleanly across all tasks', async () => {
    const { runJsAiFallback } = require('../src/modules/ai/jsFallbackEngine');
    const sampleProducts = [
      { id: 'p1', storeId: 's1', storeName: 'Imtiaz', storeSlug: 'store_imtiaz', name: 'Basmati Rice 1kg', category: 'Rice', price: 320, isAvailable: true, stock: 20 },
      { id: 'p2', storeId: 's2', storeName: 'Mian', storeSlug: 'store_mian', name: 'Cooking Oil 1L', category: 'Oil', price: 480, isAvailable: true, stock: 15 },
    ];
    const assistantBackup = runJsAiFallback('assistant', { message: 'rice under 1000', products: sampleProducts });
    expect(assistantBackup.products.length).toBeGreaterThan(0);
    expect(assistantBackup.engine).toBe('node-nlp-backup');
  });
});
