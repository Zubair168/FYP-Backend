#!/usr/bin/env python3
"""
Polite public catalog scraper for Mian Cash & Carry (miancashandcarry.com.pk)
and Imtiaz Super Market (shop.imtiaz.com.pk).

Strictly obeys robots.txt:
- Only reads public /sitemap-category.xml, /sitemap-products/*.xml, and /product/... SSR HTML pages.
- Does NOT call any /api/* endpoints or bypass any CAPTCHA/login gates.
- Extracts structured product metadata from Next.js __NEXT_DATA__ prefetchedItem.
"""

import argparse
import concurrent.futures
import json
import os
import re
import ssl
import sys
import urllib.request
from collections import Counter, defaultdict

CTX = ssl.create_default_context()
HEADERS = {
    'User-Agent': 'Mozilla/5.0 (compatible; InstaGroceryCatalogImporter/1.0)',
    'Accept': 'text/html,application/xml;q=0.9,*/*;q=0.8',
}

STORES_CFG = {
    'store_mian': {
        'label': 'Mian Cash & Carry',
        'base_host': 'https://www.miancashandcarry.com.pk',
        'sitemap_index': 'https://www.miancashandcarry.com.pk/sitemap.xml',
        'product_sitemaps': [
            'https://www.miancashandcarry.com.pk/sitemap-products/1.xml',
            'https://www.miancashandcarry.com.pk/sitemap-products/2.xml',
        ],
        'slug_prefix': 'mian',
    },
    'store_imtiaz': {
        'label': 'Imtiaz Super Market',
        'base_host': 'https://shop.imtiaz.com.pk',
        'sitemap_index': 'https://shop.imtiaz.com.pk/sitemap.xml',
        'product_sitemaps': [
            'https://shop.imtiaz.com.pk/sitemap-products/1.xml',
            'https://shop.imtiaz.com.pk/sitemap-products/2.xml',
            'https://shop.imtiaz.com.pk/sitemap-products/3.xml',
        ],
        'slug_prefix': 'imtiaz',
    },
}

UNIT_RE = re.compile(
    r'\b(\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|gms|gram|grams|ml|l|ltr|litre|litres|liter|liters|pcs|pc|pack|packs|s|sheets|rolls|tabs|tablets|capsules))\b',
    re.I,
)


def fetch_text(url, timeout=9):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout, context=CTX) as resp:
        return resp.read().decode('utf-8', 'replace')


def normalize_url(url, base_host):
    # Imtiaz sitemaps emit shop1.imtiaz.com.pk which doesn't resolve publicly; map to shop.imtiaz.com.pk
    return url.replace('https://shop1.imtiaz.com.pk', base_host).replace('http://shop1.imtiaz.com.pk', base_host)


def clean_label(text):
    if not text:
        return ''
    s = str(text).strip()
    s = re.sub(r'\s+', ' ', s)
    return s


def parse_unit(name, desc, tp_uom):
    for src in (name, desc):
        m = UNIT_RE.search(src or '')
        if m:
            u = m.group(1).strip()
            u = re.sub(r'\s+', ' ', u)
            return u
    if tp_uom and str(tp_uom).strip():
        return str(tp_uom).strip()
    return '1 Piece'


def parse_price_pair(item):
    raw_price = float(item.get('price') or 0)
    raw_disc = float(item.get('discount_price') or 0)
    if 0 < raw_disc < raw_price:
        return round(raw_disc, 2), round(raw_price, 2)
    if raw_price > 0:
        return round(raw_price, 2), None
    if raw_disc > 0:
        return round(raw_disc, 2), None
    return 0.0, None


def extract_stock(item):
    branch_stocks = item.get('dish_branch_stock') or []
    best = 0
    for b in branch_stocks:
        try:
            st = int(float(b.get('stock') or 0))
            if st > best:
                best = st
        except (TypeError, ValueError):
            pass
    if best > 0:
        return min(best, 500)
    return 25 if item.get('availability') == 1 else 0


def scrape_product_url(args):
    url, cfg = args
    try:
        html = fetch_text(url, timeout=8)
        m = re.search(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', html, re.S)
        if not m:
            return None
        nd = json.loads(m.group(1))
        data_list = (
            nd.get('props', {})
            .get('pageProps', {})
            .get('prefetchedItem', {})
            .get('data')
        )
        if not data_list or not isinstance(data_list, list):
            return None
        item = data_list[0]
        if item.get('status') == 0:
            return None

        name = clean_label(item.get('name'))
        price, orig_price = parse_price_pair(item)
        img_url = clean_label(item.get('img_url'))
        if not name or price <= 0 or not img_url.startswith('http'):
            return None

        ext_id = str(item.get('id') or '').strip()
        if not ext_id:
            return None

        cat_name = clean_label(item.get('category_name')) or 'Groceries'
        sub_name = clean_label(item.get('sub_category_name'))
        sub_sub_name = clean_label(item.get('sub_sub_Category_name'))
        if sub_name and sub_name.lower() != cat_name.lower():
            subcategory = sub_name
        elif sub_sub_name and sub_sub_name.lower() != cat_name.lower():
            subcategory = sub_sub_name
        else:
            subcategory = sub_name or sub_sub_name or 'All'

        desc = clean_label(item.get('desc')) or name
        brand = clean_label(item.get('brand_name')) or 'Local Brand'
        tp_code = clean_label(item.get('tp_product_code'))
        barcode = tp_code.split(',')[0].strip() if tp_code else ''
        stock = extract_stock(item)
        unit = parse_unit(name, desc, item.get('tp_uom'))
        total_orders = int(item.get('total_orders') or 0)
        rating = 4.9 if total_orders >= 500 else (4.8 if total_orders >= 100 else 4.7)

        return {
            'slug': f"{cfg['slug_prefix']}_{ext_id}",
            'storeSlug': cfg['store_slug'],
            'externalId': ext_id,
            'sourceUrl': url,
            'name': name,
            'brand': brand,
            'category': cat_name,
            'subcategory': subcategory,
            'subSubCategory': sub_sub_name or '',
            'imageUrl': img_url,
            'description': desc,
            'price': price,
            'originalPrice': orig_price,
            'unit': unit,
            'barcode': barcode,
            'shelfLocation': f'{cat_name} • {subcategory}' if subcategory and subcategory != 'All' else cat_name,
            'isAvailable': item.get('availability', 1) == 1 and stock > 0,
            'stock': max(stock, 1) if item.get('availability', 1) == 1 else 0,
            'rating': rating,
            'reviewCount': max(0, min(total_orders, 2500)),
        }
    except Exception:
        return None


def sample_evenly(urls, target_count):
    if len(urls) <= target_count:
        return urls
    step = len(urls) / float(target_count)
    return [urls[int(i * step)] for i in range(target_count)]


def scrape_store(store_slug, cfg, target_products, workers):
    cfg = dict(cfg)
    cfg['store_slug'] = store_slug
    print(f"\n=== Scraping {cfg['label']} ({store_slug}) ===", flush=True)

    all_urls = []
    for sm in cfg['product_sitemaps']:
        try:
            xml = fetch_text(sm, timeout=12)
            locs = [normalize_url(u, cfg['base_host']) for u in re.findall(r'<loc>(.*?)</loc>', xml)]
            all_urls.extend(locs)
            print(f"  Loaded sitemap {sm}: {len(locs)} URLs", flush=True)
        except Exception as exc:
            print(f"  WARNING failed sitemap {sm}: {exc}", flush=True)

    # Deduplicate while preserving order
    unique_urls = list(dict.fromkeys(all_urls))
    # Oversample slightly to account for out-of-stock / missing-image skips
    candidate_urls = sample_evenly(unique_urls, int(target_products * 1.45))
    print(f"  Total unique product URLs: {len(unique_urls)} | Sampling: {len(candidate_urls)}", flush=True)

    products = []
    seen_slugs = set()
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        for res in ex.map(scrape_product_url, [(u, cfg) for u in candidate_urls]):
            if not res or res['slug'] in seen_slugs:
                continue
            seen_slugs.add(res['slug'])
            products.append(res)
            if len(products) % 25 == 0:
                print(f"    Collected {len(products)} valid products...", flush=True)
            if len(products) >= target_products:
                break

    cat_counts = Counter(p['category'] for p in products)
    cat_tree = defaultdict(set)
    for p in products:
        if p['subcategory'] and p['subcategory'] != 'All':
            cat_tree[p['category']].add(p['subcategory'])

    ordered_categories = [c for c, _ in cat_counts.most_common()]
    category_layout = [
        {
            'name': c,
            'count': cat_counts[c],
            'subcategories': sorted(cat_tree[c]),
        }
        for c in ordered_categories
    ]

    print(f"  DONE {cfg['label']}: {len(products)} products across {len(ordered_categories)} categories!", flush=True)
    for entry in category_layout:
        print(f"    - {entry['name']} ({entry['count']}): {entry['subcategories'][:6]}", flush=True)

    return {
        'storeName': cfg['label'],
        'sourceHost': cfg['base_host'],
        'categories': ordered_categories,
        'categoryLayout': category_layout,
        'totalScraped': len(products),
        'totalSitemapUrls': len(unique_urls),
        'products': products,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--limit', type=int, default=140, help='Target products per mall')
    parser.add_argument('--workers', type=int, default=8, help='Polite concurrent workers')
    parser.add_argument(
        '--out',
        default=os.path.join(os.path.dirname(__file__), '..', 'src', 'seeds', 'scraped_malls_catalog.json'),
    )
    args = parser.parse_args()

    out_data = {}
    for slug, cfg in STORES_CFG.items():
        out_data[slug] = scrape_store(slug, cfg, args.limit, args.workers)

    out_path = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(out_data, f, indent=2, ensure_ascii=False)

    print(f"\nSaved scraped catalog to {out_path} ({os.path.getsize(out_path)} bytes)", flush=True)


if __name__ == '__main__':
    main()
