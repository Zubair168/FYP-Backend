const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { ROLES } = require('../../constants/enums');
const { idOrFieldQuery } = require('../../utils/objectId');
const Product = require('../../models/Product');
const Store = require('../../models/Store');
const Order = require('../../models/Order');
const Wishlist = require('../../models/Wishlist');
const { runPythonAi } = require('./pythonRunner');
const { runJsAiFallback } = require('./jsFallbackEngine');

function serializeProductForMl(doc) {
  const storeObj =
    doc.storeId && typeof doc.storeId === 'object' && doc.storeId._id
      ? doc.storeId
      : null;
  return {
    id: doc._id.toString(),
    slug: doc.slug || '',
    storeId: storeObj ? storeObj._id.toString() : String(doc.storeId || ''),
    storeSlug: storeObj?.slug || doc.storeSlug || '',
    storeName: storeObj?.name || 'Partner Store',
    name: doc.name || '',
    brand: doc.brand || 'Local Brand',
    category: doc.category || 'Grocery',
    subcategory: doc.subcategory || 'All',
    description: String(doc.description || '').slice(0, 140),
    price: Number(doc.price || 0),
    originalPrice:
      doc.originalPrice != null && Number(doc.originalPrice) > Number(doc.price || 0)
        ? Number(doc.originalPrice)
        : null,
    unit: doc.unit || '1 unit',
    imageUrl: doc.imageUrl || '',
    barcode: doc.barcode || '',
    stock: Number(doc.stock || 0),
    isAvailable: Boolean(doc.isAvailable),
    rating: Number(doc.rating || 4.7),
    reviewCount: Number(doc.reviewCount || 0),
  };
}

function serializeOrderForMl(order) {
  return {
    id: order._id.toString(),
    status: order.status,
    total: Number(order.total || 0),
    createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : null,
    items: (order.items || []).map((item) => ({
      productId: item.productId ? String(item.productId) : '',
      productName: item.productName || '',
      price: Number(item.price || 0),
      quantity: Number(item.quantity || 1),
    })),
  };
}

async function loadCatalogProducts({ storeSlug = null, max = 500 } = {}) {
  const filter = { isAvailable: true, price: { $gt: 0 } };
  if (storeSlug && storeSlug !== 'all') {
    const store = await Store.findOne(idOrFieldQuery(storeSlug, 'slug')).select('_id').lean();
    if (store) {
      filter.storeId = store._id;
    }
  }
  const docs = await Product.find(filter)
    .populate('storeId', 'name slug isOpen')
    .limit(max)
    .lean();
  return docs.map(serializeProductForMl);
}

async function resolveShopkeeperStore(user, overrideStoreId = null) {
  let store = null;
  if (user.role === ROLES.ADMIN && overrideStoreId) {
    store = await Store.findOne(idOrFieldQuery(overrideStoreId, 'slug')).lean();
  } else if (user.storeId) {
    store = await Store.findById(user.storeId).lean();
  } else {
    store = await Store.findOne({ ownerId: user._id }).lean();
  }
  if (!store && user.role === ROLES.ADMIN) {
    store = await Store.findOne({ isActive: true }).sort({ rating: -1 }).lean();
  }
  if (!store) {
    throw new AppError('No store associated with this shopkeeper account', 404, 'STORE_NOT_FOUND');
  }
  return store;
}

const MODEL_FAILOVER_TIMEOUT_MS = 5000;

async function callCloudLlmWithTimeout(providerName, fetcher, timeoutMs = MODEL_FAILOVER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const text = await fetcher(controller.signal);
    clearTimeout(timer);
    if (!text) return { ok: false, model: providerName, elapsedMs: Date.now() - started };
    return { ok: true, model: providerName, text: String(text).trim(), elapsedMs: Date.now() - started };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      model: providerName,
      error: err?.name === 'AbortError' ? `Timed out after ${timeoutMs}ms` : err.message,
      elapsedMs: Date.now() - started,
    };
  }
}

async function maybeEnhanceReplyWithMultiModelLlms(promptText, products) {
  if (!products.length) return { reply: null, attempts: [] };
  const catalogContext = products
    .slice(0, 8)
    .map((p) => `- ${p.name} (${p.unit}, Rs. ${p.price}, ${p.storeName})`)
    .join('\n');
  const fullPrompt = `You are Insta Grocery's friendly Pakistani shopping assistant. Reply concisely (2-3 sentences max) using ONLY these real in-stock products:\n${catalogContext}\n\nCustomer request: ${promptText}`;

  const attempts = [];
  const providers = [];

  if (process.env.GEMINI_API_KEY) {
    const gemModels = [
      process.env.GEMINI_PRIMARY_MODEL || 'gemini-2.0-flash',
      process.env.GEMINI_BACKUP_MODEL || 'gemini-1.5-flash',
    ];
    for (const modelName of gemModels) {
      providers.push({
        name: `gemini:${modelName}`,
        run: async (signal) => {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
            {
              method: 'POST',
              signal,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contents: [{ parts: [{ text: fullPrompt }] }] }),
            }
          );
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const data = await resp.json();
          return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
        },
      });
    }
  }

  if (process.env.GROQ_API_KEY) {
    const groqModel = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    providers.push({
      name: `groq:${groqModel}`,
      run: async (signal) => {
        const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          },
          body: JSON.stringify({
            model: groqModel,
            max_tokens: 180,
            messages: [{ role: 'user', content: fullPrompt }],
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        return data?.choices?.[0]?.message?.content || null;
      },
    });
  }

  if (process.env.OPENAI_API_KEY) {
    const openaiModel = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    providers.push({
      name: `openai:${openaiModel}`,
      run: async (signal) => {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: openaiModel,
            max_tokens: 180,
            messages: [{ role: 'user', content: fullPrompt }],
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const data = await resp.json();
        return data?.choices?.[0]?.message?.content || null;
      },
    });
  }

  for (const p of providers) {
    const res = await callCloudLlmWithTimeout(p.name, p.run, MODEL_FAILOVER_TIMEOUT_MS);
    attempts.push({ model: res.model, ok: res.ok, elapsedMs: res.elapsedMs, ...(res.error ? { error: res.error } : {}) });
    if (res.ok && res.text) {
      return { reply: res.text, model: res.model, attempts };
    }
  }
  return { reply: null, attempts };
}

/**
 * Runs Primary Python Scikit-learn ML with strict 5s timeout; automatically fails over
 * to Backup Node NLP/Statistical Engine if primary times out or fails.
 */
async function executeWithMultiModelFallback(task, payload, { modelTimeoutMs = MODEL_FAILOVER_TIMEOUT_MS } = {}) {
  const modelAttempts = [];
  const t0 = Date.now();
  try {
    const data = await runPythonAi(task, payload, { timeoutMs: modelTimeoutMs });
    modelAttempts.push({ model: 'python:scikit-learn', ok: true, elapsedMs: Date.now() - t0 });
    return {
      ...data,
      modelUsed: 'python:scikit-learn',
      fallbackUsed: false,
      modelAttempts,
    };
  } catch (err) {
    modelAttempts.push({
      model: 'python:scikit-learn',
      ok: false,
      elapsedMs: Date.now() - t0,
      error: err.message,
    });
    const t1 = Date.now();
    const backup = runJsAiFallback(task, payload);
    modelAttempts.push({ model: 'node:ml-backup', ok: true, elapsedMs: Date.now() - t1 });
    return {
      ...backup,
      modelUsed: 'node:ml-backup',
      fallbackUsed: true,
      modelAttempts,
    };
  }
}

// 1. AI Grocery Shopping Assistant
exports.shoppingAssistant = asyncHandler(async (req, res) => {
  const { message, storeSlug, budget } = req.body;
  const products = await loadCatalogProducts({ storeSlug: storeSlug || 'all' });

  const result = await executeWithMultiModelFallback('assistant', {
    message,
    storeSlug: storeSlug || 'all',
    budget: budget ?? null,
    products,
  });

  const llmRes = await maybeEnhanceReplyWithMultiModelLlms(message, result.products || []);
  if (llmRes.attempts?.length) {
    result.modelAttempts.push(...llmRes.attempts);
  }
  if (llmRes.reply) {
    result.reply = llmRes.reply;
    result.engine = `${llmRes.model}+${result.engine}`;
    result.modelUsed = llmRes.model;
  }

  return sendSuccess(res, {
    message: 'AI assistant recommendations generated',
    data: result,
  });
});

// 2. Personalized Product Recommendations
exports.getRecommendations = asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 24);
  const storeSlug = req.query.storeSlug ? String(req.query.storeSlug) : 'all';

  const [products, orderDocs, wishlistDoc] = await Promise.all([
    loadCatalogProducts({ storeSlug }),
    req.user
      ? Order.find({ customerId: req.user._id }).sort({ createdAt: -1 }).limit(25).lean()
      : Promise.resolve([]),
    req.user
      ? Wishlist.findOne({ userId: req.user._id }).lean()
      : Promise.resolve(null),
  ]);

  const result = await executeWithMultiModelFallback('recommendations', {
    limit,
    products,
    orderHistory: orderDocs.map(serializeOrderForMl),
    wishlistIds: (wishlistDoc?.products || []).map((id) => id.toString()),
  });

  return sendSuccess(res, {
    message: 'Personalized recommendations generated',
    data: result,
  });
});

// 3. AI Recipe Generator
exports.generateRecipes = asyncHandler(async (req, res) => {
  const { ingredients } = req.body;
  const products = await loadCatalogProducts({ storeSlug: 'all' });

  const result = await executeWithMultiModelFallback('recipes', {
    ingredients,
    products,
  });

  return sendSuccess(res, {
    message: 'AI recipes generated',
    data: result,
  });
});

// 4. AI Smart Budget Planner
exports.planBudget = asyncHandler(async (req, res) => {
  const { budget, householdSize = 4, preference = 'Balanced', storeSlug = 'all' } = req.body;
  const products = await loadCatalogProducts({ storeSlug: 'all' });

  const result = await executeWithMultiModelFallback('budget_planner', {
    budget: Number(budget),
    householdSize: Number(householdSize),
    preference,
    storeSlug,
    products,
  });

  return sendSuccess(res, {
    message: 'Smart budget grocery plan generated',
    data: result,
  });
});

// 5. AI Inventory Prediction (Shopkeeper & Admin)
exports.getInventoryPrediction = asyncHandler(async (req, res) => {
  const store = await resolveShopkeeperStore(req.user, req.query.storeId);
  const sinceDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

  const [productDocs, orderDocs] = await Promise.all([
    Product.find({ storeId: store._id }).lean(),
    Order.find({ storeId: store._id, createdAt: { $gte: sinceDate } })
      .sort({ createdAt: -1 })
      .limit(300)
      .lean(),
  ]);

  const result = await executeWithMultiModelFallback('inventory_prediction', {
    storeName: store.name,
    products: productDocs.map((d) => ({
      ...serializeProductForMl(d),
      storeName: store.name,
    })),
    orders: orderDocs.map(serializeOrderForMl),
  });

  return sendSuccess(res, {
    message: 'AI inventory predictions generated',
    data: result,
  });
});

// 6. AI Sales Forecasting (Shopkeeper & Admin)
exports.getSalesForecast = asyncHandler(async (req, res) => {
  const store = await resolveShopkeeperStore(req.user, req.query.storeId);
  const sinceDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

  const [productDocs, orderDocs] = await Promise.all([
    Product.find({ storeId: store._id }).lean(),
    Order.find({ storeId: store._id, createdAt: { $gte: sinceDate } })
      .sort({ createdAt: -1 })
      .limit(500)
      .lean(),
  ]);

  const result = await executeWithMultiModelFallback('sales_forecast', {
    storeName: store.name,
    products: productDocs.map((d) => ({
      ...serializeProductForMl(d),
      storeName: store.name,
    })),
    orders: orderDocs.map(serializeOrderForMl),
  });

  return sendSuccess(res, {
    message: 'AI sales forecast generated',
    data: result,
  });
});
