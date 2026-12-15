const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../src/config/db');
const Store = require('../src/models/Store');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');

const ICON_MAP = {
  grocery: '🛒',
  'edible grocery': '🛒',
  'health-beauty': '💄',
  'health & beauty': '💄',
  household: '🧴',
  'home care': '🧴',
  'baby-products': '🍼',
  'sweets & confectioneries': '🍫',
  'snacks & confectionary': '🍪',
  'frozen-food': '🧊',
  beverages: '🥤',
  'breakfast-dairy': '🥛',
  dairy: '🥛',
  'tea & coffee': '☕',
  fresh: '🥬',
  cosmetics: '✨',
  'personal care': '🧼',
  stationery: '✏️',
  'dry fruit': '🥜',
  'mobile accessories': '📱',
};

function slugifyCategory(name) {
  return (
    'cat_' +
    String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
  );
}

function normalizeStoreCatalog(rawStore) {
  const products = Array.isArray(rawStore.products) ? rawStore.products : [];

  // Choose canonical casing for subcategories that differ only by capitalization
  const subCasingCounts = new Map();
  for (const p of products) {
    const rawSub = String(p.subcategory || '').trim();
    if (!rawSub || rawSub === 'All') continue;
    const key = rawSub.toLowerCase();
    if (!subCasingCounts.has(key)) subCasingCounts.set(key, new Map());
    const variants = subCasingCounts.get(key);
    variants.set(rawSub, (variants.get(rawSub) || 0) + 1);
  }
  const canonicalSub = new Map();
  for (const [key, variants] of subCasingCounts.entries()) {
    // Prefer higher count, then prefer label with more uppercase word starts (Title Case)
    const best = [...variants.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const upperA = (a[0].match(/\b[A-Z]/g) || []).length;
      const upperB = (b[0].match(/\b[A-Z]/g) || []).length;
      return upperB - upperA;
    })[0][0];
    canonicalSub.set(key, best);
  }

  const normalizedProducts = products.map((p) => {
    const rawSub = String(p.subcategory || '').trim();
    const sub =
      rawSub && rawSub !== 'All'
        ? canonicalSub.get(rawSub.toLowerCase()) || rawSub
        : 'All';
    const cat = String(p.category || 'Grocery').trim();
    return {
      ...p,
      category: cat,
      subcategory: sub,
      shelfLocation: sub && sub !== 'All' ? `${cat} • ${sub}` : cat,
    };
  });

  // Compute exact department order & nested subcategory layout from normalized items
  const catCounts = new Map();
  const catSubs = new Map();
  for (const p of normalizedProducts) {
    catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    if (!catSubs.has(p.category)) catSubs.set(p.category, new Set());
    if (p.subcategory && p.subcategory !== 'All') {
      catSubs.get(p.category).add(p.subcategory);
    }
  }

  const orderedCategories = [...catCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);

  const categoryLayout = orderedCategories.map((name) => ({
    name,
    count: catCounts.get(name) || 0,
    subcategories: [...(catSubs.get(name) || [])].sort((a, b) => a.localeCompare(b)),
  }));

  return {
    normalizedProducts,
    orderedCategories,
    categoryLayout,
  };
}

async function main() {
  const inputPath = path.resolve(__dirname, '../src/seeds/scraped_malls_catalog.json');
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Scraped catalog JSON not found at ${inputPath}`);
  }
  const catalogData = JSON.parse(fs.readFileSync(inputPath, 'utf-8'));

  await connectDB();

  let maxOrderDoc = await Category.findOne({}).sort({ displayOrder: -1 }).lean();
  let nextDisplayOrder = (maxOrderDoc?.displayOrder || 0) + 1;
  const existingCats = await Category.find({}).lean();
  const existingCatNames = new Set(existingCats.map((c) => c.name.trim().toLowerCase()));
  const existingCatSlugs = new Set(existingCats.map((c) => c.slug));

  for (const [storeSlug, rawStore] of Object.entries(catalogData)) {
    const store = await Store.findOne({ slug: storeSlug });
    if (!store) {
      console.warn(`[Import] WARNING: Store "${storeSlug}" not found in MongoDB. Skipping.`);
      continue;
    }

    const { normalizedProducts, orderedCategories, categoryLayout } =
      normalizeStoreCatalog(rawStore);

    store.categories = orderedCategories;
    store.categoryLayout = categoryLayout;
    await store.save();

    // Upsert each real department name into Category collection if missing
    for (const catName of orderedCategories) {
      const lowerName = catName.toLowerCase();
      const catSlug = slugifyCategory(catName);
      if (existingCatNames.has(lowerName) || existingCatSlugs.has(catSlug)) {
        continue;
      }
      await Category.create({
        slug: catSlug,
        name: catName,
        icon: ICON_MAP[lowerName] || '🛒',
        description: `Imported mall department (${catName})`,
        displayOrder: nextDisplayOrder++,
        isActive: true,
      });
      existingCatNames.add(lowerName);
      existingCatSlugs.add(catSlug);
    }

    // Bulk upsert scraped products keyed by unique slug; keep legacy seeded order products intact
    const ops = normalizedProducts.map((p) => ({
      updateOne: {
        filter: { slug: p.slug },
        update: {
          $set: {
            slug: p.slug,
            storeId: store._id,
            storeSlug,
            name: p.name,
            nameLower: String(p.name || '').toLowerCase(),
            brand: p.brand || 'Local Brand',
            category: p.category,
            subcategory: p.subcategory || 'All',
            imageUrl: p.imageUrl,
            images: p.imageUrl ? [p.imageUrl] : [],
            description: p.description || p.name,
            price: Number(p.price),
            originalPrice:
              p.originalPrice != null && Number(p.originalPrice) > Number(p.price)
                ? Number(p.originalPrice)
                : null,
            unit: p.unit || '1 Piece',
            barcode: p.barcode || '',
            shelfLocation: p.shelfLocation || p.category,
            isAvailable: Boolean(p.isAvailable),
            stock: Number.isFinite(Number(p.stock)) ? Number(p.stock) : 25,
            rating: Number.isFinite(Number(p.rating)) ? Number(p.rating) : 4.7,
            reviewCount: Number.isFinite(Number(p.reviewCount)) ? Number(p.reviewCount) : 0,
            specifications: {
              sourceHost: rawStore.sourceHost || '',
              sourceUrl: p.sourceUrl || '',
              externalId: p.externalId || '',
              subSubCategory: p.subSubCategory || '',
            },
          },
        },
        upsert: true,
      },
    }));

    const bulkRes = await Product.bulkWrite(ops, { ordered: false });
    const totalInStore = await Product.countDocuments({ storeId: store._id });
    const legacyCount = totalInStore - normalizedProducts.length;

    console.log(`\n[Import] === ${store.name} (${storeSlug}) ===`);
    console.log(
      `  Upserted: ${bulkRes.upsertedCount} new, ${bulkRes.modifiedCount} updated, ${bulkRes.matchedCount} matched`
    );
    console.log(
      `  Store totals: ${totalInStore} total (${normalizedProducts.length} scraped + ${legacyCount} legacy seeded)`
    );
    console.log(`  Categories (${orderedCategories.length}): ${orderedCategories.join(' | ')}`);
    for (const entry of categoryLayout) {
      console.log(
        `    - ${entry.name} (${entry.count}) -> ${entry.subcategories.length} subcats: ${entry.subcategories.join(', ')}`
      );
    }
  }

  const totalProducts = await Product.countDocuments({});
  const totalCats = await Category.countDocuments({});
  console.log(`\n[Import] DONE! Atlas now has ${totalProducts} total products and ${totalCats} categories.`);
  await disconnectDB();
}

main().catch(async (err) => {
  console.error('[Import] FAILED:', err);
  try {
    await disconnectDB();
  } catch (_) {}
  process.exit(1);
});
