#!/usr/bin/env python3
"""
Insta Grocery Python ML Engine (Scikit-learn)
Powers all 6 FYP AI features using real MongoDB Atlas data passed via stdin JSON:
  1. assistant             - Intent + TF-IDF cosine similarity shopping assistant
  2. recommendations       - Personalized hybrid TF-IDF + order/wishlist recommendations
  3. recipes               - Ingredient-to-recipe matching + real missing-item lookup
  4. budget_planner        - Constrained budget optimizer + cross-mall price comparison
  5. inventory_prediction  - Velocity + LinearRegression demand & restock forecasting
  6. sales_forecast        - Daily revenue LinearRegression 7d/30d sales forecasting
"""

import datetime
import json
import math
import re
import sys
from collections import Counter, defaultdict

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LinearRegression
from sklearn.metrics.pairwise import cosine_similarity

RECIPES_DB = [
    {
        'id': 'chicken_biryani',
        'title': 'Classic Pakistani Chicken Biryani',
        'prepTime': '45 min',
        'servings': 4,
        'difficulty': 'Medium',
        'keywords': ['biryani', 'rice', 'chicken', 'dawat', 'dinner', 'spicy'],
        'ingredients': [
            {'name': 'Basmati Rice', 'query': 'basmati rice', 'qty': '1 kg'},
            {'name': 'Chicken', 'query': 'chicken', 'qty': '1 kg'},
            {'name': 'Cooking Oil', 'query': 'cooking oil', 'qty': '1/2 cup'},
            {'name': 'Biryani Masala / Spices', 'query': 'biryani masala spice', 'qty': '1 pack'},
            {'name': 'Yogurt', 'query': 'yogurt', 'qty': '250 g'},
            {'name': 'Onions', 'query': 'onion', 'qty': '3 medium'},
            {'name': 'Tomatoes', 'query': 'tomato', 'qty': '2 medium'},
            {'name': 'Salt', 'query': 'salt', 'qty': 'to taste'},
        ],
        'steps': [
            'Wash and soak basmati rice for 25 minutes.',
            'Saute sliced onions in oil until golden brown; add chicken, tomatoes, yogurt, biryani masala, and salt.',
            'Simmer chicken masala until tender and oil separates.',
            'Parboil rice with salt until 70% cooked and layer over the chicken masala.',
            'Cover tightly and steam (dum) on low heat for 15 minutes before serving.',
        ],
    },
    {
        'id': 'egg_curry',
        'title': 'Anda Masala (Egg Curry)',
        'prepTime': '25 min',
        'servings': 3,
        'difficulty': 'Easy',
        'keywords': ['egg', 'eggs', 'anda', 'curry', 'onion', 'tomato', 'potato'],
        'ingredients': [
            {'name': 'Eggs', 'query': 'eggs', 'qty': '6 pcs'},
            {'name': 'Onions', 'query': 'onion', 'qty': '2 medium'},
            {'name': 'Tomatoes', 'query': 'tomato', 'qty': '2 medium'},
            {'name': 'Cooking Oil', 'query': 'cooking oil', 'qty': '3 tbsp'},
            {'name': 'Red Chilli / Spices', 'query': 'chilli masala spice', 'qty': '1 tbsp'},
            {'name': 'Salt', 'query': 'salt', 'qty': 'to taste'},
            {'name': 'Yogurt', 'query': 'yogurt', 'qty': '1/2 cup'},
        ],
        'steps': [
            'Hard-boil eggs, peel, and lightly prick them.',
            'Fry sliced onions in cooking oil until golden; blend or mash with tomatoes.',
            'Cook spices, salt, and yogurt on medium heat until glossy.',
            'Add boiled eggs and a splash of water; simmer for 8 minutes.',
        ],
    },
    {
        'id': 'aloo_anda',
        'title': 'Aloo Anda Bhujia',
        'prepTime': '20 min',
        'servings': 3,
        'difficulty': 'Easy',
        'keywords': ['egg', 'eggs', 'potato', 'potatoes', 'aloo', 'onion', 'tomato', 'breakfast'],
        'ingredients': [
            {'name': 'Eggs', 'query': 'eggs', 'qty': '4 pcs'},
            {'name': 'Potatoes', 'query': 'potato', 'qty': '3 medium'},
            {'name': 'Onions', 'query': 'onion', 'qty': '1 large'},
            {'name': 'Tomatoes', 'query': 'tomato', 'qty': '2 medium'},
            {'name': 'Cooking Oil', 'query': 'cooking oil', 'qty': '3 tbsp'},
            {'name': 'Turmeric / Spices', 'query': 'turmeric chilli spice', 'qty': '1 tsp'},
            {'name': 'Salt', 'query': 'salt', 'qty': 'to taste'},
        ],
        'steps': [
            'Dice potatoes small and saute with sliced onion in oil for 6 minutes.',
            'Add chopped tomatoes, salt, and spices; cover until potatoes are fork-tender.',
            'Crack eggs over the pan and scramble gently until set.',
        ],
    },
    {
        'id': 'healthy_breakfast',
        'title': 'Healthy Breakfast Bowl & Toast',
        'prepTime': '10 min',
        'servings': 2,
        'difficulty': 'Easy',
        'keywords': ['breakfast', 'healthy', 'milk', 'bread', 'eggs', 'oats', 'cereal', 'honey', 'tea'],
        'ingredients': [
            {'name': 'Milk', 'query': 'milk', 'qty': '500 ml'},
            {'name': 'Eggs', 'query': 'eggs', 'qty': '4 pcs'},
            {'name': 'Bread', 'query': 'bread', 'qty': '4 slices'},
            {'name': 'Cereals / Oats', 'query': 'cereal oats', 'qty': '1 cup'},
            {'name': 'Honey', 'query': 'honey', 'qty': '1 tbsp'},
            {'name': 'Tea', 'query': 'tea', 'qty': '2 cups'},
        ],
        'steps': [
            'Warm milk and pour over oats or wholegrain cereal; drizzle with honey.',
            'Poach or soft-scramble eggs with a pinch of salt and pepper.',
            'Toast bread slices lightly and serve with hot brewed tea.',
        ],
    },
    {
        'id': 'chicken_karahi',
        'title': 'Desi Chicken Karahi',
        'prepTime': '35 min',
        'servings': 4,
        'difficulty': 'Medium',
        'keywords': ['karahi', 'chicken', 'tomato', 'ginger', 'dinner', 'garlic', 'oil'],
        'ingredients': [
            {'name': 'Chicken', 'query': 'chicken', 'qty': '1 kg'},
            {'name': 'Tomatoes', 'query': 'tomato', 'qty': '500 g'},
            {'name': 'Cooking Oil / Ghee', 'query': 'cooking oil ghee', 'qty': '1/2 cup'},
            {'name': 'Karahi Masala / Spices', 'query': 'karahi masala spice', 'qty': '1 pack'},
            {'name': 'Yogurt', 'query': 'yogurt', 'qty': '1/2 cup'},
            {'name': 'Salt', 'query': 'salt', 'qty': 'to taste'},
        ],
        'steps': [
            'Heat oil or ghee in a wok (karahi) and sear chicken on high heat until color changes.',
            'Add halved tomatoes and salt; cover until skins soften and blend down.',
            'Stir in karahi masala and yogurt; reduce on high heat until thick and sizzling.',
        ],
    },
    {
        'id': 'masala_pasta',
        'title': 'Creamy Masala Pasta',
        'prepTime': '25 min',
        'servings': 3,
        'difficulty': 'Easy',
        'keywords': ['pasta', 'macaroni', 'noodles', 'sauce', 'ketchup', 'cheese', 'cream'],
        'ingredients': [
            {'name': 'Pasta / Macaroni', 'query': 'pasta macaroni', 'qty': '400 g'},
            {'name': 'Tomato Ketchup / Sauce', 'query': 'ketchup sauce', 'qty': '1/2 cup'},
            {'name': 'Cream / Cheese', 'query': 'cream cheese', 'qty': '100 ml'},
            {'name': 'Cooking Oil', 'query': 'cooking oil', 'qty': '2 tbsp'},
            {'name': 'Spices / Black Pepper', 'query': 'spice pepper chat masala', 'qty': '1 tsp'},
            {'name': 'Salt', 'query': 'salt', 'qty': 'to taste'},
        ],
        'steps': [
            'Boil pasta/macaroni in salted water until al dente, then drain.',
            'Warm oil in a pan; stir in ketchup/tomato sauce, spices, and cream or cheese.',
            'Toss pasta in the creamy masala sauce for 2 minutes and serve hot.',
        ],
    },
    {
        'id': 'masala_noodles',
        'title': 'Street-Style Masala Noodles',
        'prepTime': '12 min',
        'servings': 2,
        'difficulty': 'Easy',
        'keywords': ['noodles', 'snack', 'quick', 'egg', 'ketchup', 'spicy'],
        'ingredients': [
            {'name': 'Instant Noodles', 'query': 'noodles', 'qty': '2 packs'},
            {'name': 'Eggs', 'query': 'eggs', 'qty': '1 pc'},
            {'name': 'Tomato Ketchup', 'query': 'ketchup', 'qty': '1 tbsp'},
            {'name': 'Spices / Chat Masala', 'query': 'chat masala spice', 'qty': '1/2 tsp'},
        ],
        'steps': [
            'Boil noodles with their seasoning packet in 2 cups water.',
            'Stir in tomato ketchup and a pinch of chat masala.',
            'Top with a fried egg for extra protein.',
        ],
    },
    {
        'id': 'dal_chawal',
        'title': 'Comfort Dal Chawal',
        'prepTime': '35 min',
        'servings': 4,
        'difficulty': 'Easy',
        'keywords': ['dal', 'daal', 'pulses', 'rice', 'lentils', 'chawal', 'budget'],
        'ingredients': [
            {'name': 'Pulses / Daal', 'query': 'pulses daal lentil', 'qty': '250 g'},
            {'name': 'Rice', 'query': 'rice', 'qty': '500 g'},
            {'name': 'Cooking Oil / Ghee', 'query': 'oil ghee', 'qty': '3 tbsp'},
            {'name': 'Salt', 'query': 'salt', 'qty': 'to taste'},
            {'name': 'Spices / Chilli', 'query': 'chilli turmeric spice', 'qty': '1 tbsp'},
            {'name': 'Pickle (Achar)', 'query': 'pickle achar', 'qty': 'to serve'},
        ],
        'steps': [
            'Rinse lentils and simmer with water, salt, and turmeric until creamy.',
            'Prepare a quick tarka in hot oil/ghee with spices and pour over the dal.',
            'Serve over steamed rice with pickle on the side.',
        ],
    },
    {
        'id': 'chai_snacks',
        'title': 'Evening Karak Chai & Biscuit Platter',
        'prepTime': '12 min',
        'servings': 3,
        'difficulty': 'Easy',
        'keywords': ['tea', 'chai', 'milk', 'sugar', 'biscuits', 'snack', 'evening', 'rusk'],
        'ingredients': [
            {'name': 'Black Tea', 'query': 'tea danedar tapal lipton', 'qty': '2 tbsp'},
            {'name': 'Milk', 'query': 'milk', 'qty': '2 cups'},
            {'name': 'Sugar', 'query': 'sugar', 'qty': '3 tsp'},
            {'name': 'Biscuits / Rusk', 'query': 'biscuits rusk cake', 'qty': '1 pack'},
        ],
        'steps': [
            'Boil water with tea leaves for 2 minutes until deep amber.',
            'Pour in milk and sugar; simmer until frothy and rich.',
            'Strain into cups and serve warm alongside biscuits or rusk.',
        ],
    },
    {
        'id': 'sweet_dessert_bowl',
        'title': 'Instant Pakistani Kheer / Dessert',
        'prepTime': '25 min',
        'servings': 4,
        'difficulty': 'Easy',
        'keywords': ['dessert', 'sweet', 'milk', 'sugar', 'kheer', 'custard', 'jelly', 'dry fruit'],
        'ingredients': [
            {'name': 'Milk', 'query': 'milk', 'qty': '1 litre'},
            {'name': 'Sugar', 'query': 'sugar', 'qty': '1/2 cup'},
            {'name': 'Dessert Mix / Custard', 'query': 'kheer custard dessert jelly', 'qty': '1 pack'},
            {'name': 'Dry Fruits / Nuts', 'query': 'almond dry fruit pistachio', 'qty': '30 g'},
        ],
        'steps': [
            'Bring milk to a gentle boil and whisk in the dessert or kheer mix.',
            'Add sugar and simmer on low heat while stirring until thickened.',
            'Chill for 1 hour and garnish with crushed dry fruits.',
        ],
    },
    {
        'id': 'french_toast',
        'title': 'Sweet Cardamom French Toast',
        'prepTime': '12 min',
        'servings': 2,
        'difficulty': 'Easy',
        'keywords': ['bread', 'milk', 'egg', 'eggs', 'sugar', 'butter', 'breakfast', 'sweet'],
        'ingredients': [
            {'name': 'Bread', 'query': 'bread', 'qty': '4 slices'},
            {'name': 'Eggs', 'query': 'eggs', 'qty': '2 pcs'},
            {'name': 'Milk', 'query': 'milk', 'qty': '1/2 cup'},
            {'name': 'Sugar', 'query': 'sugar', 'qty': '2 tbsp'},
            {'name': 'Butter / Oil', 'query': 'butter oil', 'qty': '1 tbsp'},
            {'name': 'Honey / Jam', 'query': 'honey jam', 'qty': 'to serve'},
        ],
        'steps': [
            'Whisk eggs, milk, and sugar in a shallow bowl.',
            'Dip bread slices briefly on both sides.',
            'Pan-fry in butter until golden; serve warm with honey or jam.',
        ],
    },
    {
        'id': 'paratha_breakfast',
        'title': 'Crispy Aloo / Plain Paratha & Tea',
        'prepTime': '25 min',
        'servings': 3,
        'difficulty': 'Medium',
        'keywords': ['flour', 'atta', 'potato', 'oil', 'ghee', 'breakfast', 'paratha', 'tea'],
        'ingredients': [
            {'name': 'Wheat Flour (Atta)', 'query': 'flour atta', 'qty': '2 cups'},
            {'name': 'Cooking Oil / Ghee', 'query': 'ghee oil', 'qty': '3 tbsp'},
            {'name': 'Salt', 'query': 'salt', 'qty': '1/2 tsp'},
            {'name': 'Tea', 'query': 'tea', 'qty': '2 cups'},
            {'name': 'Jam / Butter', 'query': 'butter jam', 'qty': 'optional'},
        ],
        'steps': [
            'Knead flour, salt, and water into a soft dough; rest 15 minutes.',
            'Roll out with a thin layer of ghee/oil and fold to create flaky layers.',
            'Cook on a hot griddle until golden and crisp; serve with hot tea.',
        ],
    },
    {
        'id': 'movie_night_snacks',
        'title': 'Quick Movie-Night Snack Box',
        'prepTime': '5 min',
        'servings': 4,
        'difficulty': 'Easy',
        'keywords': ['chips', 'snack', 'snacks', 'chocolate', 'biscuits', 'juice', 'soft drink', 'party'],
        'ingredients': [
            {'name': 'Chips / Nimko', 'query': 'chips nimko snacks', 'qty': '2 packs'},
            {'name': 'Biscuits / Wafers', 'query': 'biscuits wafers', 'qty': '1 pack'},
            {'name': 'Chocolates', 'query': 'chocolate', 'qty': '1 bar'},
            {'name': 'Juice / Soft Drink', 'query': 'juice soft drink pepsi coke', 'qty': '1 bottle'},
        ],
        'steps': [
            'Chill the juice or soft drink for 20 minutes.',
            'Arrange chips, nimko, biscuits, and chocolate squares in a sharing bowl.',
        ],
    },
]

MEAL_QUERY_MAP = {
    'biryani': ['rice', 'spices', 'biryani', 'oil', 'ghee', 'yogurt', 'salt', 'chicken'],
    'breakfast': ['milk', 'eggs', 'bread', 'cereal', 'oats', 'butter', 'jam', 'tea', 'honey'],
    'healthy': ['oats', 'cereal', 'honey', 'milk', 'tea', 'dry fruit', 'juice', 'yogurt', 'eggs'],
    'karahi': ['chicken', 'oil', 'ghee', 'spices', 'masala', 'salt', 'yogurt'],
    'pasta': ['pasta', 'macaroni', 'noodles', 'sauce', 'ketchup', 'cream', 'cheese', 'oil'],
    'chai': ['tea', 'milk', 'sugar', 'biscuits', 'rusk', 'whitener'],
    'tea': ['tea', 'milk', 'sugar', 'biscuits', 'rusk', 'whitener'],
    'snack': ['chips', 'biscuits', 'wafers', 'chocolate', 'nimko', 'snacks', 'juice'],
    'snacks': ['chips', 'biscuits', 'wafers', 'chocolate', 'nimko', 'snacks', 'juice'],
    'baby': ['baby', 'diaper', 'cerelac', 'lotion', 'wipes', 'feeder'],
    'cleaning': ['detergent', 'dishwash', 'cleaner', 'tissue', 'soap', 'laundry', 'wipes'],
    'household': ['detergent', 'dishwash', 'cleaner', 'tissue', 'laundry', 'pest', 'freshener'],
    'ramadan': ['dates', 'rice', 'flour', 'oil', 'sugar', 'pulses', 'juice', 'spices'],
    'monthly': ['flour', 'rice', 'oil', 'ghee', 'sugar', 'pulses', 'tea', 'salt', 'detergent', 'soap'],
}

BUDGET_SLOTS = {
    'balanced': [
        ('Staple Flour / Rice', ['flour', 'atta', 'rice'], 1.0),
        ('Cooking Oil / Ghee', ['oil', 'ghee'], 1.0),
        ('Pulses / Noodles / Pasta', ['pulses', 'daal', 'noodles', 'pasta', 'macaroni'], 1.0),
        ('Spices & Salt', ['spices', 'masala', 'salt', 'chilli'], 1.0),
        ('Dairy & Breakfast', ['milk', 'butter', 'cheese', 'bread', 'cereal', 'eggs'], 1.0),
        ('Tea / Beverages', ['tea', 'coffee', 'juice', 'drink'], 1.0),
        ('Snacks & Biscuits', ['biscuits', 'chips', 'chocolate', 'wafers', 'snacks'], 0.8),
        ('Home Care / Cleaning', ['detergent', 'dishwash', 'cleaner', 'tissue', 'laundry'], 0.8),
        ('Personal Care', ['soap', 'shampoo', 'toothpaste', 'hand wash'], 0.8),
    ],
    'monthly essentials': [
        ('Flour / Atta', ['flour', 'atta'], 1.0),
        ('Rice', ['rice'], 1.0),
        ('Cooking Oil / Ghee', ['oil', 'ghee'], 1.0),
        ('Sugar', ['sugar'], 1.0),
        ('Tea & Whitener', ['tea', 'whitener'], 1.0),
        ('Salt & Spices', ['salt', 'spices', 'masala'], 1.0),
        ('Pulses & Pasta', ['pulses', 'pasta', 'noodles'], 1.0),
        ('Detergent / Laundry', ['detergent', 'laundry', 'fabric'], 1.0),
        ('Dishwash & Surface Care', ['dishwash', 'cleaner', 'phenyle'], 1.0),
        ('Bath Soap & Oral Care', ['soap', 'toothpaste', 'shampoo'], 1.0),
    ],
    'breakfast & dairy': [
        ('Milk', ['milk', 'flavour milk'], 1.2),
        ('Bread / Rusk', ['bread', 'rusk', 'cake'], 1.0),
        ('Eggs', ['eggs'], 1.0),
        ('Butter & Cheese', ['butter', 'cheese', 'cream'], 1.0),
        ('Cereals & Oats', ['cereal', 'oats'], 1.0),
        ('Jam / Honey', ['jam', 'honey', 'spread'], 1.0),
        ('Tea & Coffee', ['tea', 'coffee', 'whitener'], 1.0),
    ],
    'snacks & drinks': [
        ('Chips & Nimko', ['chips', 'nimko', 'snacks'], 1.0),
        ('Biscuits & Wafers', ['biscuits', 'wafers', 'cookies'], 1.0),
        ('Chocolates & Candies', ['chocolate', 'candy', 'gum', 'jelly'], 1.0),
        ('Juices & Soft Drinks', ['juice', 'soft drink', 'pepsi', 'coke', 'nectar'], 1.2),
        ('Instant Noodles', ['noodles', 'pasta'], 0.8),
        ('Cakes', ['cake', 'cupcake'], 0.8),
    ],
    'household & care': [
        ('Laundry Detergent', ['detergent', 'laundry', 'surf', 'aerial'], 1.2),
        ('Dishwash', ['dishwash', 'liquid', 'sponge'], 1.0),
        ('Surface Cleaner', ['cleaner', 'phenyle', 'cleaning'], 1.0),
        ('Tissues & Disposable', ['tissue', 'roll', 'disposable', 'wipes'], 1.0),
        ('Air Freshener / Pest', ['freshener', 'insecticide', 'pest'], 0.8),
        ('Shampoo & Soap', ['shampoo', 'soap', 'body wash', 'hand wash'], 1.0),
        ('Oral Care', ['tooth', 'paste', 'brush'], 0.8),
    ],
}


def product_text(p):
    return ' '.join([
        str(p.get('name', '')),
        str(p.get('brand', '')),
        str(p.get('category', '')),
        str(p.get('subcategory', '')),
        str(p.get('description', '')),
        str(p.get('storeName', '')),
    ]).lower()


def compact_product(p, reason='', extra=None):
    out = {
        'id': str(p.get('id', p.get('_id', ''))),
        'slug': p.get('slug', ''),
        'storeId': str(p.get('storeId', '')),
        'storeSlug': p.get('storeSlug', ''),
        'storeName': p.get('storeName', 'Partner Store'),
        'name': p.get('name', 'Item'),
        'brand': p.get('brand', 'Local Brand'),
        'category': p.get('category', 'Grocery'),
        'subcategory': p.get('subcategory', 'All'),
        'price': float(p.get('price', 0)),
        'originalPrice': float(p['originalPrice']) if p.get('originalPrice') else None,
        'unit': p.get('unit', '1 unit'),
        'imageUrl': p.get('imageUrl', ''),
        'barcode': p.get('barcode', ''),
        'stock': int(p.get('stock', 0)),
        'isAvailable': bool(p.get('isAvailable', True)),
        'rating': float(p.get('rating', 4.7)),
    }
    if reason:
        out['reason'] = reason
    if extra:
        out.update(extra)
    return out


def build_tfidf(products):
    corpus = [product_text(p) for p in products]
    if not corpus:
        return None, None
    vec = TfidfVectorizer(ngram_range=(1, 2), min_df=1, stop_words='english', sublinear_tf=True)
    mat = vec.fit_transform(corpus)
    return vec, mat


def parse_budget(message, explicit_budget=None):
    if explicit_budget is not None:
        try:
            b = float(explicit_budget)
            if b > 0:
                return b
        except (TypeError, ValueError):
            pass
    m = re.search(r'(?:under|below|within|budget|max|rs\.?|pkr)\s*[:=]?\s*(?:rs\.?|pkr)?\s*([\d,]{3,6})', message, re.I)
    if m:
        return float(m.group(1).replace(',', ''))
    m2 = re.search(r'\b([\d,]{3,6})\s*(?:rs|pkr|rupees)\b', message, re.I)
    if m2:
        return float(m2.group(1).replace(',', ''))
    return None


def handle_assistant(payload):
    message = str(payload.get('message', '')).strip()
    products = [p for p in payload.get('products', []) if p.get('isAvailable', True) and float(p.get('price', 0)) > 0]
    store_filter = str(payload.get('storeSlug', '')).strip().lower()
    if store_filter and store_filter != 'all':
        scoped = [p for p in products if str(p.get('storeSlug', '')).lower() == store_filter]
        if scoped:
            products = scoped

    if not products:
        return {
            'reply': 'No available products found right now. Please try again shortly.',
            'products': [],
            'estimatedTotal': 0,
            'budget': None,
            'intent': 'general',
            'suggestions': ['Ingredients for chicken biryani', 'Groceries under Rs. 2000', 'Healthy breakfast items'],
        }

    msg_lower = message.lower()
    budget = parse_budget(message, payload.get('budget'))
    expanded_terms = [msg_lower]
    detected_intent = 'product_search'
    for trigger, terms in MEAL_QUERY_MAP.items():
        if trigger in msg_lower:
            expanded_terms.extend(terms)
            detected_intent = f'bundle_{trigger}'

    if budget and detected_intent == 'product_search':
        detected_intent = 'budget_discovery'

    # If user just asks generally for budget items ("groceries under Rs 2000"), blend essential terms
    if detected_intent == 'budget_discovery' and len(msg_lower.split()) <= 6:
        expanded_terms.extend(['milk', 'oil', 'rice', 'flour', 'tea', 'sugar', 'biscuits', 'soap', 'spices'])

    query_text = ' '.join(expanded_terms)
    vec, mat = build_tfidf(products)
    q_vec = vec.transform([query_text])
    scores = cosine_similarity(q_vec, mat).flatten()

    # Keyword bonus for direct substring hits in product name/category
    tokens = [t for t in re.findall(r'[a-z]{3,}', query_text) if t not in {'need', 'want', 'find', 'suggest', 'under', 'for', 'with', 'items', 'groceries', 'some', 'good', 'cheap', 'best', 'pkr', 'give', 'list', 'show', 'ingredients', 'make', 'buy'}]
    for i, p in enumerate(products):
        nm = str(p.get('name', '')).lower()
        cat = str(p.get('category', '')).lower() + ' ' + str(p.get('subcategory', '')).lower()
        bonus = 0.0
        for tok in set(tokens):
            if tok in nm:
                bonus += 0.25
            elif tok in cat:
                bonus += 0.12
        scores[i] += bonus
        # Slight boost for discounted real items when user mentions budget/deal
        if (budget or 'deal' in msg_lower or 'discount' in msg_lower or 'cheap' in msg_lower) and p.get('originalPrice') and float(p['originalPrice']) > float(p['price']):
            scores[i] += 0.12

    ranked_indices = np.argsort(-scores)
    selected = []
    running_total = 0.0
    used_cats = Counter()

    for idx in ranked_indices:
        p = products[int(idx)]
        price = float(p.get('price', 0))
        sc = float(scores[int(idx)])
        if sc <= 0.02 and len(selected) >= 4:
            continue
        if budget is not None:
            if running_total + price > budget:
                continue
            # Promote category variety for bundle/budget queries
            cat_key = str(p.get('subcategory') or p.get('category') or 'Other').lower()
            if used_cats[cat_key] >= 2 and len(selected) < 6:
                continue
            used_cats[cat_key] += 1
        selected.append(compact_product(
            p,
            reason='On Sale' if (p.get('originalPrice') and float(p['originalPrice']) > price) else f"Match • {p.get('subcategory') or p.get('category')}",
            extra={'score': round(sc, 3)},
        ))
        running_total += price
        if len(selected) >= (10 if budget else 8):
            break

    # Fallback top affordable picks if budget was very tight
    if not selected and budget is not None:
        cheapest = sorted(products, key=lambda x: float(x['price']))
        for p in cheapest:
            pr = float(p['price'])
            if running_total + pr <= budget:
                selected.append(compact_product(p, reason='Budget Pick'))
                running_total += pr
            if len(selected) >= 6:
                break

    stores_found = sorted({s['storeName'] for s in selected})
    store_phrase = f" across {', '.join(stores_found)}" if stores_found else ''
    if budget is not None:
        reply = (
            f"I found {len(selected)} real grocery items{store_phrase} that fit within your Rs. {int(budget):,} budget "
            f"(total Rs. {int(round(running_total)):,}, leaving Rs. {int(round(budget - running_total)):,} remaining)."
        )
    elif detected_intent.startswith('bundle_'):
        label = detected_intent.replace('bundle_', '').title()
        reply = (
            f"Here are {len(selected)} recommended {label} products from our live catalog{store_phrase}. "
            f"Estimated basket total: Rs. {int(round(running_total)):,}."
        )
    elif selected:
        reply = (
            f"Here are the top {len(selected)} matches for \"{message}\"{store_phrase} ranked by TF-IDF relevance "
            f"(estimated total Rs. {int(round(running_total)):,})."
        )
    else:
        reply = f"I couldn't find an exact match for \"{message}\" under those constraints. Try a broader term or higher budget."

    # Also compute a compact mall comparison tip when multiple malls match
    comparison_tip = None
    if len(stores_found) >= 2:
        by_store = defaultdict(list)
        for s in selected:
            by_store[s['storeName']].append(s['price'])
        parts = [f"{st}: {len(prs)} items (avg Rs. {int(sum(prs)/len(prs))})" for st, prs in by_store.items()]
        comparison_tip = ' • '.join(parts)

    return {
        'reply': reply,
        'comparisonTip': comparison_tip,
        'products': selected,
        'estimatedTotal': round(running_total, 2),
        'budget': budget,
        'intent': detected_intent,
        'engine': 'scikit-learn-tfidf',
        'suggestions': [
            'I need ingredients for chicken biryani',
            'Suggest groceries under Rs. 2000',
            'Find healthy breakfast items',
            'Evening chai and biscuits',
        ],
    }


def handle_recommendations(payload):
    products = [p for p in payload.get('products', []) if p.get('isAvailable', True) and float(p.get('price', 0)) > 0]
    order_history = payload.get('orderHistory', [])
    wishlist_ids = {str(x) for x in payload.get('wishlistIds', [])}
    limit = max(1, min(int(payload.get('limit', 12)), 24))

    if not products:
        return {'products': [], 'strategy': 'empty', 'historyCount': 0}

    freq = Counter()
    fav_cats = Counter()
    fav_brands = Counter()
    liked_texts = []
    prod_by_id = {str(p.get('id', '')): p for p in products}

    for order in order_history:
        for item in order.get('items', []):
            pid = str(item.get('productId', ''))
            qty = int(item.get('quantity', 1) or 1)
            freq[pid] += qty
            if pid in prod_by_id:
                p = prod_by_id[pid]
                fav_cats[str(p.get('category', '')).lower()] += qty
                fav_cats[str(p.get('subcategory', '')).lower()] += qty
                fav_brands[str(p.get('brand', '')).lower()] += qty
                liked_texts.append(product_text(p))

    for wid in wishlist_ids:
        if wid in prod_by_id:
            p = prod_by_id[wid]
            fav_cats[str(p.get('category', '')).lower()] += 2
            liked_texts.append(product_text(p))

    vec, mat = build_tfidf(products)
    sim_scores = np.zeros(len(products))
    if liked_texts and vec is not None:
        user_profile_vec = vec.transform([' '.join(liked_texts)])
        sim_scores = cosine_similarity(user_profile_vec, mat).flatten()

    scored = []
    for i, p in enumerate(products):
        pid = str(p.get('id', ''))
        cat = str(p.get('category', '')).lower()
        sub = str(p.get('subcategory', '')).lower()
        brand = str(p.get('brand', '')).lower()
        rating = float(p.get('rating', 4.7))
        reviews = min(int(p.get('reviewCount', 0) or 0), 2000) / 2000.0
        has_disc = bool(p.get('originalPrice') and float(p['originalPrice']) > float(p['price']))

        score = 0.0
        reason = 'Popular pick'

        if freq[pid] > 0:
            score += 1.6 + min(freq[pid] * 0.25, 1.0)
            reason = f'Ordered {freq[pid]}x before'
        elif pid in wishlist_ids:
            score += 1.35
            reason = 'From your favorites'
        elif liked_texts and sim_scores[i] > 0.08:
            score += float(sim_scores[i]) * 2.2
            reason = 'Based on your taste'

        if fav_cats[cat] > 0 or fav_cats[sub] > 0:
            score += min((fav_cats[cat] + fav_cats[sub]) * 0.12, 0.7)
            if reason == 'Popular pick':
                reason = f"Because you shop {p.get('category', 'Grocery')}"
        if fav_brands[brand] > 0 and brand != 'local brand':
            score += 0.35
            if reason == 'Popular pick':
                reason = f"More from {p.get('brand')}"

        score += (rating - 4.0) * 0.28 + reviews * 0.35 + (0.22 if has_disc else 0.0)
        if reason == 'Popular pick' and has_disc:
            disc_pct = int(round((float(p['originalPrice']) - float(p['price'])) / float(p['originalPrice']) * 100))
            reason = f'{disc_pct}% off today'
        elif reason == 'Popular pick':
            short_store = 'Imtiaz' if 'imtiaz' in str(p.get('storeName', '')).lower() else ('Mian C&C' if 'mian' in str(p.get('storeName', '')).lower() else p.get('storeName', 'Mall'))
            reason = f'Trending at {short_store}'

        scored.append((score, reason, p))

    scored.sort(key=lambda x: -x[0])

    # Balance variety across categories & stores in top recommendations
    results = []
    seen_cats = Counter()
    for sc, reason, p in scored:
        ck = str(p.get('category', '')).lower()
        if seen_cats[ck] >= 3 and len(results) < limit - 2:
            continue
        seen_cats[ck] += 1
        results.append(compact_product(p, reason=reason, extra={'matchScore': round(sc, 3)}))
        if len(results) >= limit:
            break

    strategy = 'personalized_tfidf_hybrid' if liked_texts else 'popular_and_discounted'
    return {
        'products': results,
        'strategy': strategy,
        'historyCount': len(order_history),
        'wishlistCount': len(wishlist_ids),
        'engine': 'scikit-learn-hybrid',
    }


def find_best_product_for_query(query, products, vec, mat):
    if not products or vec is None:
        return None
    q_low = query.lower()
    q_vec = vec.transform([q_low])
    sims = cosine_similarity(q_vec, mat).flatten()
    tokens = [t for t in re.findall(r'[a-z]{2,}', q_low) if t not in {'and', 'or', 'to', 'of', 'the'}]

    best_idx = -1
    best_score = 0.0
    for i, p in enumerate(products):
        if not p.get('isAvailable', True) or float(p.get('price', 0)) <= 0:
            continue
        sc = float(sims[i])
        nm = str(p.get('name', '')).lower()
        sub = str(p.get('subcategory', '')).lower()
        for tok in tokens:
            if tok in nm:
                sc += 0.35
            elif tok in sub:
                sc += 0.18
        if sc > best_score:
            best_score = sc
            best_idx = i
    if best_idx >= 0 and best_score >= 0.25:
        return products[best_idx]
    return None


def handle_recipes(payload):
    raw_ingredients = payload.get('ingredients', [])
    if isinstance(raw_ingredients, str):
        raw_ingredients = [s.strip() for s in re.split(r'[,;\n]+', raw_ingredients) if s.strip()]
    user_ings = [str(x).strip().lower() for x in raw_ingredients if str(x).strip()]

    products = [p for p in payload.get('products', []) if p.get('isAvailable', True) and float(p.get('price', 0)) > 0]
    vec, mat = build_tfidf(products)

    scored_recipes = []
    for rec in RECIPES_DB:
        matched_ings = []
        missing_ings = []

        for ing in rec['ingredients']:
            ing_words = set(re.findall(r'[a-z]{3,}', (ing['name'] + ' ' + ing['query']).lower()))
            is_have = False
            for u in user_ings:
                u_words = set(re.findall(r'[a-z]{3,}', u))
                if u in ing['name'].lower() or u in ing['query'].lower() or (ing_words & u_words):
                    is_have = True
                    break
            if is_have:
                matched_ings.append(ing)
            else:
                missing_ings.append(ing)

        # Keyword boost when user mentions recipe keywords directly
        kw_hits = sum(1 for u in user_ings if any(u in kw or kw in u for kw in rec['keywords']))
        ratio = len(matched_ings) / max(len(rec['ingredients']), 1)
        score = ratio * 3.0 + kw_hits * 0.45
        if not user_ings:
            score = 1.0  # return popular recipes cleanly when blank
        scored_recipes.append((score, ratio, rec, matched_ings, missing_ings))

    scored_recipes.sort(key=lambda x: (-x[0], len(x[4])))
    top_recipes = scored_recipes[:5]

    out_recipes = []
    for score, ratio, rec, matched_ings, missing_ings in top_recipes:
        missing_with_products = []
        missing_cost = 0.0
        for ing in missing_ings:
            match_prod = find_best_product_for_query(ing['query'], products, vec, mat)
            entry = {
                'name': ing['name'],
                'qty': ing['qty'],
                'product': compact_product(match_prod, reason=f"For {rec['title']}") if match_prod else None,
            }
            if match_prod:
                missing_cost += float(match_prod['price'])
            missing_with_products.append(entry)

        out_recipes.append({
            'id': rec['id'],
            'title': rec['title'],
            'prepTime': rec['prepTime'],
            'servings': rec['servings'],
            'difficulty': rec['difficulty'],
            'matchPercent': int(round(ratio * 100)) if user_ings else 0,
            'haveIngredients': [{'name': i['name'], 'qty': i['qty']} for i in matched_ings],
            'missingIngredients': missing_with_products,
            'estimatedMissingCost': round(missing_cost, 2),
            'steps': rec['steps'],
        })

    return {
        'inputIngredients': user_ings,
        'recipes': out_recipes,
        'engine': 'scikit-learn-recipe-matcher',
    }


def handle_budget_planner(payload):
    budget = float(payload.get('budget', 5000) or 5000)
    household_size = max(1, min(int(payload.get('householdSize', 4) or 4), 10))
    preference = str(payload.get('preference', 'Balanced')).strip().lower()
    store_filter = str(payload.get('storeSlug', 'all')).strip().lower()

    all_products = [p for p in payload.get('products', []) if p.get('isAvailable', True) and float(p.get('price', 0)) > 0]
    scoped_products = all_products
    if store_filter and store_filter != 'all':
        filtered = [p for p in all_products if str(p.get('storeSlug', '')).lower() == store_filter]
        if filtered:
            scoped_products = filtered

    slots = BUDGET_SLOTS.get(preference, BUDGET_SLOTS['balanced'])
    used_ids = set()
    chosen_items = []
    running_total = 0.0
    highest_alt_total = 0.0

    # Target per-slot soft cap keeps basket diversified across essentials
    scale = 1.0 + (household_size - 4) * 0.08
    avg_slot_budget = (budget / max(len(slots), 1)) * max(0.8, min(scale, 1.35))

    for slot_label, keywords, weight in slots:
        candidates = []
        for p in scoped_products:
            pid = str(p.get('id', ''))
            if pid in used_ids:
                continue
            txt = (str(p.get('name', '')) + ' ' + str(p.get('category', '')) + ' ' + str(p.get('subcategory', ''))).lower()
            hits = sum(1 for kw in keywords if kw in txt)
            if hits > 0:
                price = float(p['price'])
                # Score value: prefer good match, near-budget fit, high rating, and active discounts
                has_disc = 1.0 if (p.get('originalPrice') and float(p['originalPrice']) > price) else 0.0
                candidates.append((hits, -abs(price - avg_slot_budget * 0.75), has_disc, price, p))

        if not candidates:
            continue

        # Sort by match relevance, value closeness, then lowest price
        candidates.sort(key=lambda x: (-x[0], x[3] if x[3] <= avg_slot_budget * 1.4 else x[3] * 10, -x[2]))
        picked = None
        for _, _, _, price, p in candidates:
            if running_total + price <= budget:
                picked = p
                break
        if not picked:
            continue

        picked_price = float(picked['price'])
        # Cross-mall price comparison across ALL stores for same slot
        slot_all_prices = []
        for ap in all_products:
            atxt = (str(ap.get('name', '')) + ' ' + str(ap.get('category', '')) + ' ' + str(ap.get('subcategory', ''))).lower()
            if any(kw in atxt for kw in keywords):
                slot_all_prices.append(ap)
        highest_price = max((float(x['price']) for x in slot_all_prices), default=picked_price)
        cheapest_alt = min(slot_all_prices, key=lambda x: float(x['price'])) if slot_all_prices else None
        alt_info = None
        if cheapest_alt and str(cheapest_alt.get('storeSlug')) != str(picked.get('storeSlug')) and float(cheapest_alt['price']) < picked_price:
            alt_info = {
                'storeName': cheapest_alt.get('storeName', ''),
                'productName': cheapest_alt.get('name', ''),
                'price': float(cheapest_alt['price']),
                'savings': round(picked_price - float(cheapest_alt['price']), 2),
            }

        used_ids.add(str(picked.get('id', '')))
        running_total += picked_price
        highest_alt_total += min(highest_price, picked_price * 1.35)
        chosen_items.append(compact_product(
            picked,
            reason=slot_label,
            extra={
                'slot': slot_label,
                'cheaperAlternative': alt_info,
            },
        ))

    # Top up with high-value essentials if meaningful budget remains
    leftover = budget - running_total
    if leftover >= 120 and len(chosen_items) < 15:
        bonus_candidates = [
            p for p in scoped_products
            if str(p.get('id', '')) not in used_ids and float(p['price']) <= leftover
        ]
        bonus_candidates.sort(key=lambda x: (
            0 if (x.get('originalPrice') and float(x['originalPrice']) > float(x['price'])) else 1,
            -float(x.get('rating', 4.7)),
            float(x['price']),
        ))
        for p in bonus_candidates:
            pr = float(p['price'])
            if running_total + pr <= budget:
                used_ids.add(str(p.get('id', '')))
                running_total += pr
                highest_alt_total += float(p.get('originalPrice') or pr)
                chosen_items.append(compact_product(
                    p,
                    reason='Bonus Essential',
                    extra={'slot': 'Extra Value Pick', 'cheaperAlternative': None},
                ))
            if len(chosen_items) >= 14 or budget - running_total < 100:
                break

    store_breakdown = Counter(i['storeName'] for i in chosen_items)
    return {
        'budget': round(budget, 2),
        'householdSize': household_size,
        'preference': preference.title(),
        'totalCost': round(running_total, 2),
        'remainingBudget': round(max(0.0, budget - running_total), 2),
        'estimatedSavings': round(max(0.0, highest_alt_total - running_total), 2),
        'utilizationPercent': int(round(min(100.0, (running_total / max(budget, 1.0)) * 100))),
        'storeBreakdown': [{'storeName': k, 'itemCount': v} for k, v in store_breakdown.most_common()],
        'items': chosen_items,
        'engine': 'scikit-learn-budget-optimizer',
    }


def parse_iso_date(raw):
    if not raw:
        return None
    try:
        return datetime.datetime.fromisoformat(str(raw).replace('Z', '+00:00')).date()
    except Exception:
        return None


def handle_inventory_prediction(payload):
    products = payload.get('products', [])
    orders = payload.get('orders', [])
    store_name = payload.get('storeName', 'Your Store')

    today = datetime.date.today()
    sales_by_prod_day = defaultdict(lambda: defaultdict(int))
    total_sold = Counter()
    order_days = set()

    for order in orders:
        dt = parse_iso_date(order.get('createdAt')) or today
        order_days.add(dt)
        for item in order.get('items', []):
            pid = str(item.get('productId', ''))
            qty = int(item.get('quantity', 0) or 0)
            if pid and qty > 0:
                sales_by_prod_day[pid][dt] += qty
                total_sold[pid] += qty

    history_span = max(7, min(90, (today - min(order_days)).days + 1)) if order_days else 30
    has_rich_history = len(orders) >= 3

    predictions = []
    critical_count = 0
    warning_count = 0
    healthy_count = 0
    total_restock_units = 0

    for p in products:
        pid = str(p.get('id', p.get('_id', '')))
        stock = int(p.get('stock', 0) or 0)
        sold = total_sold.get(pid, 0)
        reviews = int(p.get('reviewCount', 0) or 0)
        price = float(p.get('price', 0) or 0)

        trend_slope = 0.0
        if sold > 0:
            daily_vel = sold / float(history_span)
            day_map = sales_by_prod_day[pid]
            if len(day_map) >= 2:
                xs = np.array([(d - min(day_map.keys())).days for d in sorted(day_map.keys())]).reshape(-1, 1)
                ys = np.array([day_map[d] for d in sorted(day_map.keys())], dtype=float)
                reg = LinearRegression().fit(xs, ys)
                trend_slope = float(reg.coef_[0])
                daily_vel = max(0.1, daily_vel + max(-0.5, min(trend_slope * 1.5, 2.0)))
            data_source = 'historical_ml'
        else:
            # Cold-start baseline using real catalog signals (order popularity/reviewCount & price tier)
            pop_factor = min(reviews / 400.0, 2.5)
            price_factor = 1.2 if price < 300 else (0.7 if price < 1200 else 0.35)
            daily_vel = round(max(0.25, 0.45 + pop_factor * 0.65 * price_factor), 2)
            data_source = 'hybrid_baseline'

        pred_7 = max(1, int(math.ceil(daily_vel * 7)))
        pred_30 = max(3, int(math.ceil(daily_vel * 30)))
        days_left = round(stock / max(daily_vel, 0.05), 1) if stock > 0 else 0.0

        # Target 14 days of stock + 20% safety buffer
        target_stock = int(math.ceil(daily_vel * 14 * 1.2))
        restock_qty = max(0, target_stock - stock)

        if stock <= 0 or days_left <= 4:
            risk = 'critical'
            critical_count += 1
        elif days_left <= 10 or restock_qty >= 10:
            risk = 'warning'
            warning_count += 1
        else:
            risk = 'healthy'
            healthy_count += 1

        total_restock_units += restock_qty
        predictions.append({
            'productId': pid,
            'name': p.get('name', 'Item'),
            'category': p.get('category', 'Grocery'),
            'imageUrl': p.get('imageUrl', ''),
            'currentStock': stock,
            'historicalSold': sold,
            'predictedDailyDemand': round(daily_vel, 2),
            'predicted7DayDemand': pred_7,
            'predicted30DayDemand': pred_30,
            'daysUntilStockout': days_left,
            'recommendedRestockQty': restock_qty,
            'trend': 'rising' if trend_slope > 0.05 else ('falling' if trend_slope < -0.05 else 'stable'),
            'riskLevel': risk,
            'dataSource': data_source,
        })

    risk_order = {'critical': 0, 'warning': 1, 'healthy': 2}
    predictions.sort(key=lambda x: (risk_order.get(x['riskLevel'], 3), x['daysUntilStockout'], -x['predicted7DayDemand']))

    return {
        'storeName': store_name,
        'summary': {
            'totalProducts': len(products),
            'criticalCount': critical_count,
            'warningCount': warning_count,
            'healthyCount': healthy_count,
            'totalRestockUnits': total_restock_units,
            'ordersAnalyzed': len(orders),
            'modelMode': 'LinearRegression + Velocity' if has_rich_history else 'Hybrid Baseline (Limited Order History)',
        },
        'predictions': predictions[:60],
        'engine': 'scikit-learn-linear-regression',
    }


def handle_sales_forecast(payload):
    orders = payload.get('orders', [])
    products = payload.get('products', [])
    store_name = payload.get('storeName', 'Your Store')

    today = datetime.date.today()
    daily_rev = defaultdict(float)
    daily_cnt = Counter()
    prod_qty = Counter()
    prod_rev = defaultdict(float)
    cat_rev = defaultdict(float)
    prod_cat_map = {str(p.get('id', p.get('_id', ''))): str(p.get('category', 'Grocery')) for p in products}

    for order in orders:
        if str(order.get('status', '')).lower() in ('cancelled', 'canceled'):
            continue
        dt = parse_iso_date(order.get('createdAt')) or today
        total = float(order.get('total', 0) or 0)
        daily_rev[dt] += total
        daily_cnt[dt] += 1
        for item in order.get('items', []):
            pid = str(item.get('productId', ''))
            pname = str(item.get('productName', 'Item'))
            qty = int(item.get('quantity', 1) or 1)
            amt = float(item.get('price', 0) or 0) * qty
            prod_qty[pname] += qty
            prod_rev[pname] += amt
            cat_rev[prod_cat_map.get(pid, 'Grocery')] += amt

    # Build trailing 14-day series
    hist_days = [today - datetime.timedelta(days=i) for i in range(13, -1, -1)]
    hist_revs = np.array([daily_rev.get(d, 0.0) for d in hist_days], dtype=float)
    hist_orders = np.array([daily_cnt.get(d, 0) for d in hist_days], dtype=float)
    non_zero_days = int(np.count_nonzero(hist_revs))

    if non_zero_days >= 3:
        xs = np.arange(len(hist_days)).reshape(-1, 1)
        rev_reg = LinearRegression().fit(xs, hist_revs)
        ord_reg = LinearRegression().fit(xs, hist_orders)
        base_rev = max(0.0, float(np.mean(hist_revs[hist_revs > 0])))
        slope = float(rev_reg.coef_[0])
        model_mode = 'LinearRegression (Historical Orders)'
        forecast_series = []
        for step in range(1, 8):
            f_date = today + datetime.timedelta(days=step)
            idx = len(hist_days) - 1 + step
            pred_r = max(base_rev * 0.65, float(rev_reg.predict([[idx]])[0]))
            pred_o = max(1, int(round(max(float(ord_reg.predict([[idx]])[0]), 1.0))))
            # Mild weekend lift
            if f_date.weekday() in (4, 5, 6):
                pred_r *= 1.12
                pred_o = int(math.ceil(pred_o * 1.1))
            forecast_series.append({
                'date': f_date.isoformat(),
                'label': f_date.strftime('%a'),
                'predictedRevenue': round(pred_r, 0),
                'predictedOrders': pred_o,
            })
        trend_pct = round((slope / max(base_rev, 1.0)) * 7 * 100, 1)
    else:
        # Honest baseline projection seeded from actual catalog average ticket & store size
        avg_order_val = (
            float(sum(daily_rev.values()) / max(sum(daily_cnt.values()), 1))
            if sum(daily_cnt.values()) > 0
            else (
                float(np.mean([float(p.get('price', 300)) for p in products])) * 3.2
                if products else 1450.0
            )
        )
        base_daily_orders = max(3, int(round(len(products) / 28.0)))
        model_mode = 'Catalog Baseline (Few Historical Orders Yet)'
        forecast_series = []
        for step in range(1, 8):
            f_date = today + datetime.timedelta(days=step)
            mult = 1.18 if f_date.weekday() in (4, 5, 6) else (0.95 + (step % 3) * 0.04)
            pred_o = max(1, int(round(base_daily_orders * mult)))
            pred_r = round(pred_o * avg_order_val, 0)
            forecast_series.append({
                'date': f_date.isoformat(),
                'label': f_date.strftime('%a'),
                'predictedRevenue': pred_r,
                'predictedOrders': pred_o,
            })
        trend_pct = 4.5

    next_7_rev = sum(d['predictedRevenue'] for d in forecast_series)
    next_7_orders = sum(d['predictedOrders'] for d in forecast_series)
    avg_daily_rev = next_7_rev / 7.0
    next_30_rev = round(avg_daily_rev * 30, 0)

    top_products = [
        {
            'name': name,
            'unitsSold': qty,
            'revenue': round(prod_rev[name], 0),
        }
        for name, qty in prod_qty.most_common(6)
    ]
    if not top_products and products:
        top_est = sorted(products, key=lambda x: -int(x.get('reviewCount', 0) or 0))[:5]
        for p in top_est:
            top_products.append({
                'name': p.get('name', 'Item'),
                'unitsSold': 0,
                'revenue': round(float(p.get('price', 0)) * 4, 0),
                'estimated': True,
            })

    total_cat_rev = sum(cat_rev.values()) or 1.0
    if cat_rev:
        category_split = [
            {
                'category': c,
                'revenue': round(v, 0),
                'percent': round((v / total_cat_rev) * 100, 1),
            }
            for c, v in sorted(cat_rev.items(), key=lambda x: -x[1])[:6]
        ]
    else:
        cat_counts = Counter(str(p.get('category', 'Grocery')) for p in products)
        tot = sum(cat_counts.values()) or 1
        category_split = [
            {
                'category': c,
                'revenue': 0,
                'percent': round((cnt / tot) * 100, 1),
            }
            for c, cnt in cat_counts.most_common(6)
        ]

    return {
        'storeName': store_name,
        'summary': {
            'historicalRevenueTotal': round(sum(daily_rev.values()), 0),
            'historicalOrdersCount': int(sum(daily_cnt.values())),
            'next7DayRevenue': round(next_7_rev, 0),
            'next7DayOrders': int(next_7_orders),
            'next30DayRevenue': next_30_rev,
            'avgDailyRevenue': round(avg_daily_rev, 0),
            'trendPercent': max(-40.0, min(trend_pct, 80.0)),
            'modelMode': model_mode,
        },
        'forecast7Days': forecast_series,
        'topProducts': top_products,
        'categorySplit': category_split,
        'engine': 'scikit-learn-linear-regression',
    }


HANDLERS = {
    'ping': lambda _p: {'pong': True},
    'assistant': handle_assistant,
    'recommendations': handle_recommendations,
    'recipes': handle_recipes,
    'budget_planner': handle_budget_planner,
    'inventory_prediction': handle_inventory_prediction,
    'sales_forecast': handle_sales_forecast,
}


def run_worker():
    if hasattr(sys.stdin, 'reconfigure'):
        sys.stdin.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')

    for line in sys.stdin:
        text = line.strip()
        if not text:
            continue
        req_id = None
        try:
            payload = json.loads(text)
            req_id = payload.get('requestId')
            task = payload.get('task')
            handler = HANDLERS.get(task)
            if not handler:
                raise ValueError(f'Unknown AI task: {task}')
            result = handler(payload)
            out = {'requestId': req_id, 'ok': True, 'data': result}
        except Exception as exc:
            out = {'requestId': req_id, 'ok': False, 'error': f'{type(exc).__name__}: {exc}'}
        sys.stdout.write(json.dumps(out, ensure_ascii=False) + '\n')
        sys.stdout.flush()


def main():
    if '--worker' in sys.argv:
        run_worker()
        return
    if hasattr(sys.stdin, 'reconfigure'):
        sys.stdin.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    raw = sys.stdin.read()
    payload = json.loads(raw)
    task = payload.get('task')
    handler = HANDLERS.get(task)
    if not handler:
        raise ValueError(f'Unknown AI task: {task}')
    result = handler(payload)
    sys.stdout.write(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        sys.stderr.write(f'{type(exc).__name__}: {exc}\n')
        sys.exit(1)
