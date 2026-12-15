const express = require('express');
const https = require('https');
const { z } = require('zod');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { calcDistanceKm } = require('../../utils/geo');
const validate = require('../../middleware/validate');
const { protect } = require('../../middleware/auth');
const Address = require('../../models/Address');
const Store = require('../../models/Store');
const { KYC_STATUS } = require('../../constants/enums');

const addressBodySchema = z.object({
  label: z.enum(['Home', 'Office', 'Work / Office', 'Other']).optional().default('Home'),
  firstName: z.string().trim().optional().default(''),
  lastName: z.string().trim().optional().default(''),
  contactName: z.string().trim().optional().default(''),
  email: z.string().trim().optional().default(''),
  phone: z.string().trim().optional().default(''),
  company: z.string().trim().optional().default(''),
  streetLine1: z.string().trim().optional().default(''),
  streetLine2: z.string().trim().optional().default(''),
  city: z.string().trim().optional().default('Lahore'),
  state: z.string().trim().optional().default('Punjab'),
  postalCode: z.string().trim().optional().default(''),
  country: z.string().trim().optional().default('Pakistan'),
  fullAddress: z.string().trim().min(3, 'Full address is required').optional(),
  latitude: z.number().optional().default(31.4705),
  longitude: z.number().optional().default(74.4098),
  isDefault: z.boolean().optional().default(false),
});

const router = express.Router();

const LOCAL_SUGGESTION_HUBS = [
  {
    title: 'Sector Z, DHA Phase 3',
    streetLine1: 'Sector Z, DHA Phase 3',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '54792',
    country: 'Pakistan',
    fullAddress: 'Sector Z, DHA Phase 3, Lahore, Punjab 54792',
    latitude: 31.4705,
    longitude: 74.4098,
  },
  {
    title: 'Main Boulevard, Gulberg III',
    streetLine1: 'Main Boulevard, Gulberg III',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '54660',
    country: 'Pakistan',
    fullAddress: 'Main Boulevard, Gulberg III, Lahore, Punjab 54660',
    latitude: 31.5204,
    longitude: 74.3587,
  },
  {
    title: 'Y Block Commercial, DHA Phase 3',
    streetLine1: 'Y Block Commercial Area, DHA Phase 3',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '54792',
    country: 'Pakistan',
    fullAddress: 'Y Block Commercial Area, DHA Phase 3, Lahore, Punjab 54792',
    latitude: 31.475,
    longitude: 74.415,
  },
  {
    title: 'Block H, Model Town',
    streetLine1: 'Block H, Model Town',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '54700',
    country: 'Pakistan',
    fullAddress: 'Block H, Model Town, Lahore, Punjab 54700',
    latitude: 31.488,
    longitude: 74.321,
  },
  {
    title: 'Johar Town Block G',
    streetLine1: 'Block G, Johar Town',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '54782',
    country: 'Pakistan',
    fullAddress: 'Block G, Johar Town, Lahore, Punjab 54782',
    latitude: 31.465,
    longitude: 74.275,
  },
  {
    title: 'Bahria Town Sector C',
    streetLine1: 'Sector C, Bahria Town',
    city: 'Lahore',
    state: 'Punjab',
    postalCode: '53720',
    country: 'Pakistan',
    fullAddress: 'Sector C, Bahria Town, Lahore, Punjab 53720',
    latitude: 31.3679,
    longitude: 74.1815,
  },
];

function fetchJsonHttps(url, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'InstaGroceryDeliveryApp/1.0 (support@instagrocery.com)',
          Accept: 'application/json',
          'Accept-Language': 'en',
        },
      },
      (resp) => {
        let raw = '';
        resp.on('data', (chunk) => {
          raw += chunk;
        });
        resp.on('end', () => {
          if (resp.statusCode < 200 || resp.statusCode >= 300) {
            return reject(new Error(`HTTP ${resp.statusCode}`));
          }
          try {
            return resolve(JSON.parse(raw));
          } catch (err) {
            return reject(err);
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', reject);
  });
}

function formatNominatimItem(item) {
  const addr = item.address || {};
  const roadPart = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
  const areaPart =
    addr.neighbourhood ||
    addr.suburb ||
    addr.quarter ||
    addr.residential ||
    addr.commercial ||
    addr.amenity ||
    '';
  const streetLine1 =
    [roadPart, areaPart].filter(Boolean).join(', ') ||
    (item.name || '').trim() ||
    (item.display_name || '').split(',').slice(0, 2).join(', ').trim();
  const city =
    addr.city || addr.town || addr.village || addr.municipality || addr.county || '';
  const state = addr.state || addr.region || '';
  const postalCode = addr.postcode || '';
  const country = addr.country || '';
  const fullAddress =
    item.display_name ||
    [streetLine1, city, state, postalCode, country].filter(Boolean).join(', ');
  const title = streetLine1 || (item.display_name || '').split(',')[0] || 'Selected Area';
  const subtitle = [city, state, postalCode, country].filter(Boolean).join(', ');

  return {
    title,
    subtitle,
    streetLine1,
    city,
    state,
    postalCode,
    country,
    fullAddress,
    latitude: Number(parseFloat(item.lat).toFixed(6)),
    longitude: Number(parseFloat(item.lon).toFixed(6)),
  };
}

router.get(
  '/geocode/search',
  asyncHandler(async (req, res) => {
    const q = (req.query.q || '').toString().trim();
    const limit = Math.min(Math.max(parseInt(req.query.limit || '5', 10) || 5, 1), 8);

    const suggestions = [];
    const seen = new Set();

    const pushUnique = (entry) => {
      const key = `${(entry.fullAddress || '').toLowerCase()}|${entry.latitude.toFixed(3)},${entry.longitude.toFixed(3)}`;
      if (!seen.has(key) && entry.fullAddress) {
        seen.add(key);
        suggestions.push(entry);
      }
    };

    if (q.length >= 2) {
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=${limit}&q=${encodeURIComponent(q)}`;
        const remote = await fetchJsonHttps(url, 3800);
        if (Array.isArray(remote)) {
          for (const item of remote) {
            pushUnique(formatNominatimItem(item));
            if (suggestions.length >= limit) break;
          }
        }
      } catch (_) {
        // Fallback smoothly to stores + local hubs when Nominatim is unreachable
      }
    }

    const qLower = q.toLowerCase();
    if (suggestions.length < limit) {
      const stores = await Store.find({
        isActive: true,
        kycStatus: KYC_STATUS.APPROVED,
      })
        .select('name address latitude longitude')
        .limit(15)
        .lean();

      for (const s of stores) {
        const hay = `${s.name} ${s.address}`.toLowerCase();
        if (!qLower || hay.includes(qLower)) {
          pushUnique({
            title: s.name,
            subtitle: s.address || 'Partner Mart Hub',
            streetLine1: s.address || s.name,
            city: 'Lahore',
            state: 'Punjab',
            postalCode: '',
            country: 'Pakistan',
            fullAddress: `${s.name}, ${s.address || 'Lahore'}`,
            latitude: s.latitude,
            longitude: s.longitude,
          });
        }
        if (suggestions.length >= limit) break;
      }
    }

    if (suggestions.length < limit) {
      for (const hub of LOCAL_SUGGESTION_HUBS) {
        const hay = `${hub.title} ${hub.fullAddress}`.toLowerCase();
        if (!qLower || hay.includes(qLower)) {
          pushUnique({
            ...hub,
            subtitle: `${hub.city}, ${hub.state}${hub.postalCode ? ` ${hub.postalCode}` : ''}`,
          });
        }
        if (suggestions.length >= limit) break;
      }
    }

    if (suggestions.length === 0) {
      for (const hub of LOCAL_SUGGESTION_HUBS.slice(0, limit)) {
        pushUnique({
          ...hub,
          subtitle: `${hub.city}, ${hub.state}${hub.postalCode ? ` ${hub.postalCode}` : ''}`,
        });
      }
    }

    return sendSuccess(res, {
      message: 'Address suggestions retrieved',
      data: { suggestions: suggestions.slice(0, limit) },
    });
  })
);

router.get(
  '/geocode/reverse',
  asyncHandler(async (req, res) => {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new AppError('Valid lat and lng query parameters are required', 400, 'INVALID_COORDS');
    }

    let resolved = null;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${lat}&lon=${lng}`;
      const remote = await fetchJsonHttps(url, 3800);
      if (remote && !remote.error && (remote.display_name || remote.address)) {
        resolved = formatNominatimItem({ ...remote, lat, lon: lng });
      }
    } catch (_) {
      // Fallback below
    }

    const stores = await Store.find({
      isActive: true,
      kycStatus: KYC_STATUS.APPROVED,
    }).lean();

    let nearestStore = null;
    let minDist = Infinity;
    for (const s of stores) {
      const dist = calcDistanceKm(lat, lng, s.latitude, s.longitude);
      if (dist < minDist) {
        minDist = dist;
        nearestStore = s;
      }
    }

    if (!resolved) {
      let nearestHub = LOCAL_SUGGESTION_HUBS[0];
      let minHubDist = Infinity;
      for (const h of LOCAL_SUGGESTION_HUBS) {
        const d = calcDistanceKm(lat, lng, h.latitude, h.longitude);
        if (d < minHubDist) {
          minHubDist = d;
          nearestHub = h;
        }
      }
      const areaLabel =
        minHubDist < 1.2
          ? nearestHub.streetLine1
          : `Pinned Spot (${lat.toFixed(4)}, ${lng.toFixed(4)}) near ${nearestHub.title}`;
      resolved = {
        title: areaLabel,
        subtitle: `${nearestHub.city}, ${nearestHub.state}`,
        streetLine1: areaLabel,
        city: nearestHub.city,
        state: nearestHub.state,
        postalCode: nearestHub.postalCode,
        country: nearestHub.country,
        fullAddress: `${areaLabel}, ${nearestHub.city}, ${nearestHub.state}`,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      };
    }

    const radiusLimit = nearestStore?.deliveryRadiusKm || 10.0;
    const isServiceable = nearestStore !== null && minDist <= radiusLimit;
    const zoneStatus = isServiceable
      ? `Within Delivery Zone (${minDist.toFixed(1)} km from ${nearestStore.name})`
      : nearestStore
          ? `Extended Zone (${minDist.toFixed(1)} km from ${nearestStore.name})`
          : 'Location selected';

    return sendSuccess(res, {
      message: 'Coordinates converted to address',
      data: {
        ...resolved,
        isServiceable,
        distanceKm: nearestStore ? Number(minDist.toFixed(2)) : null,
        zoneStatus,
        nearestStore: nearestStore
          ? {
              id: nearestStore._id,
              name: nearestStore.name,
              deliveryTime: nearestStore.deliveryTime,
              deliveryFee: nearestStore.deliveryFee,
            }
          : null,
      },
    });
  })
);

router.get(
  '/check-zone',
  asyncHandler(async (req, res) => {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new AppError('Valid lat and lng query parameters are required', 400, 'INVALID_COORDS');
    }

    const stores = await Store.find({
      isActive: true,
      kycStatus: KYC_STATUS.APPROVED,
    }).lean();

    let nearestStore = null;
    let minDist = Infinity;

    for (const s of stores) {
      const dist = calcDistanceKm(lat, lng, s.latitude, s.longitude);
      if (dist < minDist) {
        minDist = dist;
        nearestStore = s;
      }
    }

    const radiusLimit = nearestStore?.deliveryRadiusKm || 10.0;
    const isServiceable = nearestStore !== null && minDist <= radiusLimit;

    return sendSuccess(res, {
      message: isServiceable
        ? `Within Delivery Zone (${minDist.toFixed(1)} km from ${nearestStore.name})`
        : 'Outside immediate delivery radius',
      data: {
        isServiceable,
        distanceKm: nearestStore ? Number(minDist.toFixed(2)) : null,
        nearestStore: nearestStore
          ? {
              id: nearestStore._id,
              slug: nearestStore.slug,
              name: nearestStore.name,
              deliveryTime: nearestStore.deliveryTime,
              deliveryFee: nearestStore.deliveryFee,
            }
          : null,
      },
    });
  })
);

router.use(protect);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const addresses = await Address.find({ userId: req.user._id }).sort({
      isDefault: -1,
      createdAt: -1,
    });
    return sendSuccess(res, {
      message: 'Addresses retrieved',
      data: { addresses },
    });
  })
);

router.post(
  '/',
  validate({ body: addressBodySchema }),
  asyncHandler(async (req, res) => {
    const payload = { ...req.body, userId: req.user._id };
    if (!payload.fullAddress) {
      payload.fullAddress = [
        payload.streetLine1,
        payload.streetLine2,
        payload.city,
        payload.state,
        payload.postalCode,
        payload.country,
      ]
        .filter(Boolean)
        .join(', ');
    }
    if (!payload.contactName) {
      payload.contactName =
        [payload.firstName, payload.lastName].filter(Boolean).join(' ') ||
        req.user.displayName;
    }

    const existingCount = await Address.countDocuments({ userId: req.user._id });
    if (existingCount === 0 || payload.isDefault) {
      await Address.updateMany({ userId: req.user._id }, { isDefault: false });
      payload.isDefault = true;
    }

    const address = await Address.create(payload);
    return sendSuccess(res, {
      statusCode: 201,
      message: 'Delivery address saved',
      data: { address },
    });
  })
);

router.patch(
  '/:id',
  validate({ body: addressBodySchema.partial() }),
  asyncHandler(async (req, res) => {
    const address = await Address.findOne({ _id: req.params.id, userId: req.user._id });
    if (!address) {
      throw new AppError('Address not found', 404, 'ADDRESS_NOT_FOUND');
    }

    if (req.body.isDefault) {
      await Address.updateMany({ userId: req.user._id }, { isDefault: false });
    }

    Object.assign(address, req.body);
    await address.save();

    return sendSuccess(res, {
      message: 'Address updated',
      data: { address },
    });
  })
);

router.patch(
  '/:id/default',
  asyncHandler(async (req, res) => {
    const address = await Address.findOne({ _id: req.params.id, userId: req.user._id });
    if (!address) {
      throw new AppError('Address not found', 404, 'ADDRESS_NOT_FOUND');
    }
    await Address.updateMany({ userId: req.user._id }, { isDefault: false });
    address.isDefault = true;
    await address.save();

    return sendSuccess(res, {
      message: 'Default delivery address updated',
      data: { address },
    });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const deleted = await Address.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!deleted) {
      throw new AppError('Address not found', 404, 'ADDRESS_NOT_FOUND');
    }
    return sendSuccess(res, { message: 'Address deleted' });
  })
);

module.exports = router;
