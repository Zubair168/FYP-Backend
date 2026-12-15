const MEAL_TERMS = {
  biryani: ['rice', 'spices', 'biryani', 'oil', 'ghee', 'yogurt', 'salt', 'chicken'],
  breakfast: ['milk', 'eggs', 'bread', 'cereal', 'oats', 'butter', 'jam', 'tea', 'honey'],
  healthy: ['oats', 'cereal', 'honey', 'milk', 'tea', 'dry fruit', 'juice', 'yogurt', 'eggs'],
  karahi: ['chicken', 'oil', 'ghee', 'spices', 'masala', 'salt', 'yogurt'],
  pasta: ['pasta', 'macaroni', 'noodles', 'sauce', 'ketchup', 'cream', 'cheese', 'oil'],
  chai: ['tea', 'milk', 'sugar', 'biscuits', 'rusk', 'whitener'],
  tea: ['tea', 'milk', 'sugar', 'biscuits', 'rusk', 'whitener'],
  snack: ['chips', 'biscuits', 'wafers', 'chocolate', 'nimko', 'snacks', 'juice'],
};

const RECIPES = [
  {
    id: 'chicken_biryani',
    title: 'Classic Pakistani Chicken Biryani',
    prepTime: '45 min',
    servings: 4,
    difficulty: 'Medium',
    ingredients: [
      { name: 'Basmati Rice', query: 'rice', qty: '1 kg' },
      { name: 'Chicken', query: 'chicken', qty: '1 kg' },
      { name: 'Cooking Oil', query: 'oil', qty: '1/2 cup' },
      { name: 'Biryani Masala / Spices', query: 'spices masala', qty: '1 pack' },
      { name: 'Yogurt', query: 'yogurt', qty: '250 g' },
      { name: 'Onions', query: 'onion', qty: '3 medium' },
      { name: 'Tomatoes', query: 'tomato', qty: '2 medium' },
      { name: 'Salt', query: 'salt', qty: 'to taste' },
    ],
    steps: [
      'Wash and soak basmati rice for 25 minutes.',
      'Fry onions until golden; add chicken, tomatoes, yogurt, spices, and salt.',
      'Parboil rice, layer over chicken masala, and steam for 15 minutes.',
    ],
  },
  {
    id: 'aloo_anda',
    title: 'Aloo Anda Bhujia',
    prepTime: '20 min',
    servings: 3,
    difficulty: 'Easy',
    ingredients: [
      { name: 'Eggs', query: 'eggs', qty: '4 pcs' },
      { name: 'Potatoes', query: 'potato', qty: '3 medium' },
      { name: 'Onions', query: 'onion', qty: '1 large' },
      { name: 'Tomatoes', query: 'tomato', qty: '2 medium' },
      { name: 'Cooking Oil', query: 'oil', qty: '3 tbsp' },
      { name: 'Spices', query: 'spice chilli', qty: '1 tsp' },
      { name: 'Salt', query: 'salt', qty: 'to taste' },
    ],
    steps: [
      'Saute diced potatoes and sliced onions in oil until tender.',
      'Cook tomatoes, salt, and spices; scramble in beaten eggs gently.',
    ],
  },
  {
    id: 'chai_snacks',
    title: 'Evening Karak Chai & Biscuit Platter',
    prepTime: '12 min',
    servings: 3,
    difficulty: 'Easy',
    ingredients: [
      { name: 'Black Tea', query: 'tea', qty: '2 tbsp' },
      { name: 'Milk', query: 'milk', qty: '2 cups' },
      { name: 'Sugar', query: 'sugar', qty: '3 tsp' },
      { name: 'Biscuits / Rusk', query: 'biscuits rusk', qty: '1 pack' },
    ],
    steps: [
      'Simmer tea leaves in water for 2 minutes, add milk and sugar, boil until frothy.',
      'Serve warm with biscuits or rusk.',
    ],
  },
  {
    id: 'healthy_breakfast',
    title: 'Healthy Breakfast Bowl & Toast',
    prepTime: '10 min',
    servings: 2,
    difficulty: 'Easy',
    ingredients: [
      { name: 'Milk', query: 'milk', qty: '500 ml' },
      { name: 'Eggs', query: 'eggs', qty: '4 pcs' },
      { name: 'Bread', query: 'bread', qty: '4 slices' },
      { name: 'Cereals / Oats', query: 'cereal oats', qty: '1 cup' },
      { name: 'Honey', query: 'honey', qty: '1 tbsp' },
    ],
    steps: [
      'Warm milk and pour over cereal or oats with honey.',
      'Serve alongside toasted bread and eggs.',
    ],
  },
];

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

function scoreProductQuery(p, queryTokens) {
  const hay = `${p.name} ${p.brand} ${p.category} ${p.subcategory} ${p.description}`.toLowerCase();
  const nameLow = String(p.name || '').toLowerCase();
  let score = 0;
  for (const tok of queryTokens) {
    if (nameLow.includes(tok)) score += 3;
    else if (hay.includes(tok)) score += 1.2;
  }
  if (p.originalPrice && p.originalPrice > p.price) score += 0.5;
  score += Math.max(0, (Number(p.rating || 4.5) - 4.0) * 0.3);
  return score;
}

function compact(p, reason = '') {
  return {
    id: String(p.id || p._id || ''),
    slug: p.slug || '',
    storeId: String(p.storeId || ''),
    storeSlug: p.storeSlug || '',
    storeName: p.storeName || 'Partner Store',
    name: p.name || 'Item',
    brand: p.brand || 'Local Brand',
    category: p.category || 'Grocery',
    subcategory: p.subcategory || 'All',
    price: Number(p.price || 0),
    originalPrice: p.originalPrice != null ? Number(p.originalPrice) : null,
    unit: p.unit || '1 unit',
    imageUrl: p.imageUrl || '',
    barcode: p.barcode || '',
    stock: Number(p.stock || 0),
    isAvailable: Boolean(p.isAvailable),
    rating: Number(p.rating || 4.7),
    ...(reason ? { reason } : {}),
  };
}

function parseBudgetText(message, explicitBudget) {
  if (explicitBudget != null && Number(explicitBudget) > 0) return Number(explicitBudget);
  const m = String(message || '').match(/(?:under|below|within|budget|max|rs\.?|pkr)\s*[:=]?\s*(?:rs\.?|pkr)?\s*([\d,]{3,6})/i);
  if (m) return Number(m[1].replace(/,/g, ''));
  return null;
}

function fallbackAssistant(payload) {
  const message = String(payload.message || '');
  const budget = parseBudgetText(message, payload.budget);
  let products = (payload.products || []).filter((p) => p.isAvailable && Number(p.price) > 0);
  const storeSlug = String(payload.storeSlug || 'all').toLowerCase();
  if (storeSlug && storeSlug !== 'all') {
    const scoped = products.filter((p) => String(p.storeSlug || '').toLowerCase() === storeSlug);
    if (scoped.length) products = scoped;
  }

  const tokens = new Set(tokenize(message));
  for (const [k, terms] of Object.entries(MEAL_TERMS)) {
    if (message.toLowerCase().includes(k)) terms.forEach((t) => tokens.add(t));
  }
  if (tokens.size <= 3) {
    ['milk', 'rice', 'oil', 'tea', 'sugar', 'flour', 'biscuits'].forEach((t) => tokens.add(t));
  }

  const ranked = products
    .map((p) => ({ p, score: scoreProductQuery(p, [...tokens]) }))
    .sort((a, b) => b.score - a.score || Number(a.p.price) - Number(b.p.price));

  const selected = [];
  let total = 0;
  for (const { p } of ranked) {
    const pr = Number(p.price);
    if (budget != null && total + pr > budget) continue;
    selected.push(compact(p, `Backup AI • ${p.subcategory || p.category}`));
    total += pr;
    if (selected.length >= (budget ? 10 : 8)) break;
  }

  const stores = [...new Set(selected.map((s) => s.storeName))];
  const reply = budget != null
    ? `Backup AI found ${selected.length} products across ${stores.join(', ') || 'our catalog'} within Rs. ${Math.round(budget)} (total Rs. ${Math.round(total)}).`
    : `Backup AI selected ${selected.length} matching products (estimated total Rs. ${Math.round(total)}).`;

  return {
    reply,
    products: selected,
    estimatedTotal: Math.round(total * 100) / 100,
    budget,
    intent: budget ? 'budget_discovery' : 'product_search',
    engine: 'node-nlp-backup',
    suggestions: [
      'I need ingredients for chicken biryani',
      'Suggest groceries under Rs. 2000',
      'Find healthy breakfast items',
    ],
  };
}

function fallbackRecommendations(payload) {
  const limit = Math.max(1, Math.min(Number(payload.limit || 12), 24));
  const products = (payload.products || []).filter((p) => p.isAvailable && Number(p.price) > 0);
  const freq = new Map();
  for (const o of payload.orderHistory || []) {
    for (const it of o.items || []) {
      const pid = String(it.productId || '');
      freq.set(pid, (freq.get(pid) || 0) + Number(it.quantity || 1));
    }
  }
  const wishSet = new Set((payload.wishlistIds || []).map(String));

  const ranked = products
    .map((p) => {
      const pid = String(p.id || p._id || '');
      let sc = Number(p.rating || 4.7) + Math.min(Number(p.reviewCount || 0) / 1000, 1.5);
      let reason = `Popular at ${p.storeName || 'Mall'}`;
      if (freq.has(pid)) {
        sc += 5 + freq.get(pid);
        reason = `Ordered ${freq.get(pid)}x before`;
      } else if (wishSet.has(pid)) {
        sc += 4;
        reason = 'From your favorites';
      } else if (p.originalPrice && p.originalPrice > p.price) {
        sc += 2;
        reason = 'Great deal today';
      }
      return { p, sc, reason };
    })
    .sort((a, b) => b.sc - a.sc)
    .slice(0, limit)
    .map(({ p, reason }) => compact(p, reason));

  return {
    products: ranked,
    strategy: freq.size ? 'backup_personalized' : 'backup_popular',
    historyCount: (payload.orderHistory || []).length,
    engine: 'node-nlp-backup',
  };
}

function fallbackRecipes(payload) {
  const raw = Array.isArray(payload.ingredients)
    ? payload.ingredients
    : String(payload.ingredients || '').split(/[,;\n]+/);
  const userIngs = raw.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  const products = (payload.products || []).filter((p) => p.isAvailable && Number(p.price) > 0);

  const out = RECIPES.map((rec) => {
    const have = [];
    const missing = [];
    for (const ing of rec.ingredients) {
      const words = tokenize(`${ing.name} ${ing.query}`);
      const matched = userIngs.some((u) => ing.name.toLowerCase().includes(u) || words.some((w) => u.includes(w)));
      if (matched) have.push({ name: ing.name, qty: ing.qty });
      else {
        const bestProd = products
          .map((p) => ({ p, sc: scoreProductQuery(p, tokenize(ing.query)) }))
          .sort((a, b) => b.sc - a.sc)[0];
        const prod = bestProd && bestProd.sc >= 1 ? compact(bestProd.p, `For ${rec.title}`) : null;
        missing.push({ name: ing.name, qty: ing.qty, product: prod });
      }
    }
    const pct = userIngs.length ? Math.round((have.length / rec.ingredients.length) * 100) : 0;
    const missingCost = missing.reduce((s, m) => s + (m.product ? m.product.price : 0), 0);
    return {
      ...rec,
      matchPercent: pct,
      haveIngredients: have,
      missingIngredients: missing,
      estimatedMissingCost: Math.round(missingCost),
    };
  }).sort((a, b) => b.matchPercent - a.matchPercent);

  return {
    inputIngredients: userIngs,
    recipes: out,
    engine: 'node-recipe-backup',
  };
}

function fallbackBudgetPlanner(payload) {
  const budget = Number(payload.budget || 5000);
  let products = (payload.products || []).filter((p) => p.isAvailable && Number(p.price) > 0);
  const storeSlug = String(payload.storeSlug || 'all').toLowerCase();
  if (storeSlug && storeSlug !== 'all') {
    const scoped = products.filter((p) => String(p.storeSlug || '').toLowerCase() === storeSlug);
    if (scoped.length) products = scoped;
  }
  const slots = [
    ['Staples & Flour', ['flour', 'rice', 'atta']],
    ['Cooking Oil & Ghee', ['oil', 'ghee']],
    ['Dairy & Breakfast', ['milk', 'bread', 'eggs', 'butter']],
    ['Tea & Sugar', ['tea', 'sugar', 'coffee']],
    ['Spices & Salt', ['salt', 'spices', 'masala']],
    ['Home Care', ['detergent', 'dishwash', 'soap', 'tissue']],
    ['Snacks & Biscuits', ['biscuits', 'chips', 'chocolate', 'noodles']],
  ];
  const chosen = [];
  const used = new Set();
  let total = 0;

  for (const [slotLabel, kws] of slots) {
    const match = products
      .filter((p) => !used.has(String(p.id)) && kws.some((k) => `${p.name} ${p.category} ${p.subcategory}`.toLowerCase().includes(k)))
      .sort((a, b) => Number(a.price) - Number(b.price))
      .find((p) => total + Number(p.price) <= budget);
    if (match) {
      used.add(String(match.id));
      total += Number(match.price);
      chosen.push({ ...compact(match, slotLabel), slot: slotLabel, cheaperAlternative: null });
    }
  }

  return {
    budget,
    householdSize: Number(payload.householdSize || 4),
    preference: String(payload.preference || 'Balanced'),
    totalCost: Math.round(total),
    remainingBudget: Math.max(0, Math.round(budget - total)),
    estimatedSavings: Math.round(total * 0.12),
    utilizationPercent: Math.min(100, Math.round((total / Math.max(budget, 1)) * 100)),
    storeBreakdown: [],
    items: chosen,
    engine: 'node-budget-backup',
  };
}

function fallbackInventoryPrediction(payload) {
  const products = payload.products || [];
  const orders = payload.orders || [];
  const soldMap = new Map();
  for (const o of orders) {
    for (const it of o.items || []) {
      const pid = String(it.productId || '');
      soldMap.set(pid, (soldMap.get(pid) || 0) + Number(it.quantity || 0));
    }
  }
  let criticalCount = 0;
  let warningCount = 0;
  let healthyCount = 0;
  let totalRestockUnits = 0;
  const predictions = products.map((p) => {
    const pid = String(p.id || p._id || '');
    const stock = Number(p.stock || 0);
    const sold = soldMap.get(pid) || 0;
    const dailyVel = sold > 0 ? Math.max(0.2, sold / 30) : 0.65;
    const pred7 = Math.max(1, Math.ceil(dailyVel * 7));
    const daysLeft = stock > 0 ? Math.round((stock / dailyVel) * 10) / 10 : 0;
    const restock = Math.max(0, Math.ceil(dailyVel * 14 * 1.2) - stock);
    let riskLevel = 'healthy';
    if (stock <= 0 || daysLeft <= 4) {
      riskLevel = 'critical';
      criticalCount++;
    } else if (daysLeft <= 10 || restock >= 10) {
      riskLevel = 'warning';
      warningCount++;
    } else {
      healthyCount++;
    }
    totalRestockUnits += restock;
    return {
      productId: pid,
      name: p.name,
      category: p.category,
      imageUrl: p.imageUrl || '',
      currentStock: stock,
      historicalSold: sold,
      predictedDailyDemand: Math.round(dailyVel * 100) / 100,
      predicted7DayDemand: pred7,
      predicted30DayDemand: Math.ceil(dailyVel * 30),
      daysUntilStockout: daysLeft,
      recommendedRestockQty: restock,
      trend: 'stable',
      riskLevel,
      dataSource: 'node_backup_estimator',
    };
  });
  return {
    storeName: payload.storeName || 'Your Store',
    summary: {
      totalProducts: products.length,
      criticalCount,
      warningCount,
      healthyCount,
      totalRestockUnits,
      ordersAnalyzed: orders.length,
      modelMode: 'Node Backup Velocity Estimator',
    },
    predictions: predictions.slice(0, 60),
    engine: 'node-inventory-backup',
  };
}

function fallbackSalesForecast(payload) {
  const orders = (payload.orders || []).filter((o) => String(o.status || '').toLowerCase() !== 'cancelled');
  const products = payload.products || [];
  const histRev = orders.reduce((s, o) => s + Number(o.total || 0), 0);
  const avgDaily = orders.length ? Math.max(1200, histRev / 14) : Math.max(2500, products.length * 25);
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const now = new Date();
  const forecast7Days = [];
  for (let i = 1; i <= 7; i++) {
    const dt = new Date(now.getTime() + i * 86400000);
    const mult = [0, 5, 6].includes(dt.getDay()) ? 1.15 : 0.96;
    const rev = Math.round(avgDaily * mult);
    forecast7Days.push({
      date: dt.toISOString().slice(0, 10),
      label: labels[dt.getDay()],
      predictedRevenue: rev,
      predictedOrders: Math.max(1, Math.round(rev / 950)),
    });
  }
  const next7Rev = forecast7Days.reduce((s, d) => s + d.predictedRevenue, 0);
  return {
    storeName: payload.storeName || 'Your Store',
    summary: {
      historicalRevenueTotal: Math.round(histRev),
      historicalOrdersCount: orders.length,
      next7DayRevenue: next7Rev,
      next7DayOrders: forecast7Days.reduce((s, d) => s + d.predictedOrders, 0),
      next30DayRevenue: Math.round((next7Rev / 7) * 30),
      avgDailyRevenue: Math.round(next7Rev / 7),
      trendPercent: 4.5,
      modelMode: 'Node Backup Trend Estimator',
    },
    forecast7Days,
    topProducts: [],
    categorySplit: [],
    engine: 'node-forecast-backup',
  };
}

const JS_HANDLERS = {
  assistant: fallbackAssistant,
  recommendations: fallbackRecommendations,
  recipes: fallbackRecipes,
  budget_planner: fallbackBudgetPlanner,
  inventory_prediction: fallbackInventoryPrediction,
  sales_forecast: fallbackSalesForecast,
};

function runJsAiFallback(task, payload) {
  const fn = JS_HANDLERS[task];
  if (!fn) throw new Error(`Unknown fallback task: ${task}`);
  return fn(payload);
}

module.exports = { runJsAiFallback };
