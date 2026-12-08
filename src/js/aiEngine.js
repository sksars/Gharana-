// Client-side AI Activity Recommendation & Semantic/Fuzzy Search Engine for Gharana

const STORAGE_PREFIX = 'gharana_ai_activity_v1_';
const MAX_ACTIVITY_VIEWS = 40;
const MAX_ACTIVITY_SEARCHES = 30;

const STOP_WORDS = new Set([
  'in', 'at', 'on', 'for', 'to', 'of', 'the', 'a', 'an', 'and', 'or', 'with',
  'near', 'by', 'from', 'me', 'my', 'i', 'want', 'need', 'looking', 'search',
  'find', 'show', 'property', 'properties', 'home', 'homes', 'please', 'hai',
  'chahiye', 'ka', 'ki', 'ke', 'se', 'par', 'mein', 'under', 'below', 'less',
  'than', 'max', 'upto', 'up', 'above', 'over', 'min', 'minimum', 'maximum',
  'around', 'budget', 'price', 'rs', 'inr', 'rupees', 'approx', 'within'
]);

const LISTING_TYPE_SYNONYMS = {
  Rent: ['rent', 'rental', 'renting', 'lease', 'kiraya', 'kiraye', 'monthly', 'tolet', 'tenancy'],
  Sale: ['sale', 'sell', 'buy', 'buying', 'purchase', 'kharidna', 'bikri', 'resale', 'own', 'ownership'],
  PG: ['pg', 'hostel', 'sharing', 'shared', 'paying', 'coliving', 'co-living', 'roommate', 'dorm', 'bed']
};

const CATEGORY_SYNONYMS = {
  Apartment: ['apartment', 'apartments', 'flat', 'flats', 'apt', 'condo', 'condominium', 'highrise', 'society'],
  Villa: ['villa', 'villas', 'bungalow', 'bunglow', 'kothi', 'duplex', 'penthouse', 'mansion', 'rowhouse'],
  House: ['house', 'houses', 'home', 'ghar', 'makan', 'makaan', 'independent', 'cottage'],
  Studio: ['studio', '1rk', 'rk', 'single room', 'bachelor pad']
};

const AMENITY_SYNONYMS = {
  'Covered Parking': ['parking', 'garage', 'car', 'bike', 'vehicle', 'basement parking'],
  '24/7 Security': ['security', 'guard', 'cctv', 'gated', 'safe', 'watchman', 'surveillance'],
  'Power Backup': ['power', 'backup', 'inverter', 'generator', 'dg', 'electricity'],
  'Modular Kitchen': ['kitchen', 'modular', 'cooking', 'pantry'],
  Balcony: ['balcony', 'terrace', 'veranda', 'patio', 'deck', 'open view'],
  Elevator: ['elevator', 'lift'],
  'Pet Friendly': ['pet', 'pets', 'dog', 'cat', 'animal'],
  Furnished: ['furnished', 'semi-furnished', 'semifurnished', 'ac', 'sofa', 'bed', 'fridge', 'tv', 'furniture', 'wifi']
};

const EXTRA_CONCEPT_SYNONYMS = {
  affordable: ['cheap', 'sasta', 'budget', 'affordable', 'low', 'economical', 'reasonable'],
  luxury: ['luxury', 'luxurious', 'premium', 'spacious', 'modern', 'posh', 'lavish', 'deluxe'],
  metro: ['metro', 'station', 'transit', 'connectivity', 'highway', 'bus'],
  family: ['family', 'families', 'kids', 'school', 'park', 'peaceful', 'quiet'],
  student: ['student', 'students', 'college', 'university', 'bachelor', 'bachelors', 'it', 'tech']
};

function safeReadStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

function safeWriteStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (_) {}
}

function getActivityStorageKey(uid) {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

export function loadUserAIActivity(uid) {
  const empty = { views: [], searches: [], interactions: [] };
  const raw = safeReadStorage(getActivityStorageKey(uid));
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw);
    return {
      views: Array.isArray(parsed?.views) ? parsed.views : [],
      searches: Array.isArray(parsed?.searches) ? parsed.searches : [],
      interactions: Array.isArray(parsed?.interactions) ? parsed.interactions : []
    };
  } catch (_) {
    return empty;
  }
}

function saveUserAIActivity(uid, activity) {
  const trimmed = {
    views: (activity.views || []).slice(0, MAX_ACTIVITY_VIEWS),
    searches: (activity.searches || []).slice(0, MAX_ACTIVITY_SEARCHES),
    interactions: (activity.interactions || []).slice(0, MAX_ACTIVITY_VIEWS)
  };
  safeWriteStorage(getActivityStorageKey(uid), JSON.stringify(trimmed));
  return trimmed;
}

export function tokenizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function recordPropertyActivity(uid, type, item) {
  if (!item || !item.id) return;
  const activity = loadUserAIActivity(uid);
  const entry = {
    propertyId: item.id,
    title: String(item.title || '').slice(0, 120),
    city: String(item.city || '').slice(0, 60),
    locality: String(item.locality || '').slice(0, 100),
    listingType: item.listingType || 'Rent',
    category: item.category || 'Apartment',
    bedrooms: Number(item.bedrooms) || 0,
    price: Number(item.price) || 0,
    amenities: Array.isArray(item.amenities) ? item.amenities.slice(0, 8) : [],
    type,
    ts: Date.now()
  };

  if (type === 'view') {
    const prevIdx = activity.views.findIndex((v) => v.propertyId === item.id);
    if (prevIdx >= 0) {
      const prevCount = Number(activity.views[prevIdx].count) || 1;
      entry.count = Math.min(10, prevCount + 1);
      activity.views.splice(prevIdx, 1);
    } else {
      entry.count = 1;
    }
    activity.views.unshift(entry);
  } else {
    activity.interactions = activity.interactions.filter(
      (x) => !(x.propertyId === item.id && x.type === type)
    );
    activity.interactions.unshift(entry);
  }

  saveUserAIActivity(uid, activity);
}

export function recordSearchActivity(uid, rawQuery, filters = {}) {
  const queryText = String(rawQuery || '').trim();
  const hasFilter =
    (filters.listingType && filters.listingType !== 'All') ||
    (filters.category && filters.category !== 'All') ||
    (filters.bedrooms && filters.bedrooms !== 'All');
  if (queryText.length < 2 && !hasFilter) return;

  const activity = loadUserAIActivity(uid);
  const parsed = parseAISearchQuery(queryText);

  // Deduplicate rapid typing for same prefix
  if (activity.searches.length > 0) {
    const latest = activity.searches[0];
    if (
      Date.now() - (latest.ts || 0) < 4000 &&
      (queryText.startsWith(latest.query) || latest.query.startsWith(queryText)) &&
      latest.listingType === (filters.listingType || 'All')
    ) {
      activity.searches.shift();
    }
  }

  activity.searches.unshift({
    query: queryText.slice(0, 120),
    listingType: filters.listingType && filters.listingType !== 'All' ? filters.listingType : parsed.listingType,
    category: filters.category && filters.category !== 'All' ? filters.category : parsed.category,
    bedrooms: filters.bedrooms && filters.bedrooms !== 'All' ? Number(filters.bedrooms) : parsed.bedrooms,
    maxPrice: parsed.maxPrice,
    minPrice: parsed.minPrice,
    amenities: parsed.amenities,
    tokens: parsed.freeTokens.slice(0, 8),
    ts: Date.now()
  });

  saveUserAIActivity(uid, activity);
}

export function removePropertyFromAIActivity(propertyId, uid = null) {
  if (!propertyId) return;
  const keysToClean = new Set([getActivityStorageKey(uid), getActivityStorageKey('guest')]);
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        keysToClean.add(k);
      }
    }
  } catch (_) {}

  keysToClean.forEach((storageKey) => {
    const raw = safeReadStorage(storageKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const next = {
        views: (parsed?.views || []).filter((v) => v.propertyId !== propertyId),
        searches: parsed?.searches || [],
        interactions: (parsed?.interactions || []).filter((x) => x.propertyId !== propertyId)
      };
      safeWriteStorage(storageKey, JSON.stringify(next));
    } catch (_) {}
  });
}

// ---------- Fuzzy String Similarity (Dice Bigrams + Bounded Levenshtein) ----------

function levenshteinDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 4) return Math.abs(m - n);

  const prev = new Array(n + 1);
  const curr = new Array(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

function bigramDice(a, b) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const map = new Map();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const cnt = map.get(bg) || 0;
    if (cnt > 0) {
      hits += 1;
      map.set(bg, cnt - 1);
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

export function tokenSimilarity(queryToken, targetToken) {
  if (!queryToken || !targetToken) return 0;
  if (queryToken === targetToken) return 1;
  if (targetToken.startsWith(queryToken) || queryToken.startsWith(targetToken)) {
    const ratio = Math.min(queryToken.length, targetToken.length) / Math.max(queryToken.length, targetToken.length);
    return Math.max(0.84, ratio);
  }
  if (targetToken.includes(queryToken) && queryToken.length >= 3) {
    return 0.8;
  }
  if (queryToken.length >= 4 && targetToken.length >= 4) {
    const dist = levenshteinDistance(queryToken, targetToken);
    const maxLen = Math.max(queryToken.length, targetToken.length);
    const levSim = 1 - dist / maxLen;
    const dice = bigramDice(queryToken, targetToken);
    const combined = Math.max(levSim, dice);
    if (combined >= 0.72) return combined * 0.85;
  }
  return 0;
}

// ---------- Natural-Language AI Search Query Parser ----------

function parseNumericAmount(numStr, unitStr) {
  const num = Number(numStr);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = (unitStr || '').toLowerCase();
  if (unit.startsWith('cr')) return Math.round(num * 10000000);
  if (unit.startsWith('l')) return Math.round(num * 100000);
  if (unit === 'k' || unit.startsWith('th') || unit.startsWith('haz')) return Math.round(num * 1000);
  return Math.round(num);
}

export function parseAISearchQuery(rawQuery) {
  const raw = String(rawQuery || '').trim();
  const lower = raw.toLowerCase();

  let bedrooms = null;
  let listingType = null;
  let category = null;
  let minPrice = null;
  let maxPrice = null;
  let targetPrice = null;
  let intent = null;
  const amenities = [];
  const consumedSpans = [];

  // 1. Parse BHK / bedrooms (e.g., "2bhk", "3 bhk", "2 bedroom", "1rk")
  const bhkMatch = lower.match(/\b(\d+)\s*(?:bhk|bed|beds|bedroom|bedrooms)\b/);
  if (bhkMatch) {
    bedrooms = Math.min(20, Math.max(0, Number(bhkMatch[1])));
    consumedSpans.push(bhkMatch[0]);
  } else if (/\b1\s*rk\b/.test(lower)) {
    bedrooms = 1;
    category = 'Studio';
    consumedSpans.push('1rk');
  }

  // 2. Parse price expressions
  const rangeMatch = lower.match(
    /(?:between\s+)?(\d+(?:\.\d+)?)\s*(k|thousand|hazar|l|lac|lakh|lakhs|cr|crore|crores)?\s*(?:-|to|and)\s*(\d+(?:\.\d+)?)\s*(k|thousand|hazar|l|lac|lakh|lakhs|cr|crore|crores)?/
  );
  if (rangeMatch) {
    const a = parseNumericAmount(rangeMatch[1], rangeMatch[2] || rangeMatch[4]);
    const b = parseNumericAmount(rangeMatch[3], rangeMatch[4] || rangeMatch[2]);
    if (a && b) {
      minPrice = Math.min(a, b);
      maxPrice = Math.max(a, b);
      consumedSpans.push(rangeMatch[0]);
    }
  }

  if (maxPrice === null) {
    const underMatch = lower.match(
      /(?:under|below|less\s+than|max|upto|up\s+to|within|budget)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|hazar|l|lac|lakh|lakhs|cr|crore|crores)?\b/
    );
    if (underMatch) {
      const val = parseNumericAmount(underMatch[1], underMatch[2]);
      if (val && val >= 500) {
        maxPrice = val;
        consumedSpans.push(underMatch[0]);
      }
    }
  }

  if (minPrice === null) {
    const aboveMatch = lower.match(
      /(?:above|over|min|minimum|more\s+than|from)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|hazar|l|lac|lakh|lakhs|cr|crore|crores)?\b/
    );
    if (aboveMatch) {
      const val = parseNumericAmount(aboveMatch[1], aboveMatch[2]);
      if (val && val >= 500) {
        minPrice = val;
        consumedSpans.push(aboveMatch[0]);
      }
    }
  }

  if (maxPrice === null && minPrice === null) {
    const unitPriceMatch = lower.match(
      /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|hazar|l|lac|lakh|lakhs|cr|crore|crores)\b/
    );
    if (unitPriceMatch) {
      const val = parseNumericAmount(unitPriceMatch[1], unitPriceMatch[2]);
      if (val && val >= 500) {
        targetPrice = val;
        consumedSpans.push(unitPriceMatch[0]);
      }
    }
  }

  // Strip consumed numeric/price patterns before tokenizing remaining words
  let cleaned = lower;
  consumedSpans.forEach((span) => {
    cleaned = cleaned.replace(span, ' ');
  });

  const rawTokens = tokenizeText(cleaned);
  const freeTokens = [];

  for (const tok of rawTokens) {
    if (STOP_WORDS.has(tok) || /^\d+$/.test(tok)) continue;

    let matchedConcept = false;

    for (const [lt, syns] of Object.entries(LISTING_TYPE_SYNONYMS)) {
      if (syns.some((s) => tokenSimilarity(tok, s) >= 0.85)) {
        if (!listingType) listingType = lt;
        matchedConcept = true;
        break;
      }
    }

    for (const [cat, syns] of Object.entries(CATEGORY_SYNONYMS)) {
      if (syns.some((s) => tokenSimilarity(tok, s) >= 0.85)) {
        if (!category) category = cat;
        matchedConcept = true;
        break;
      }
    }

    for (const [amen, syns] of Object.entries(AMENITY_SYNONYMS)) {
      if (syns.some((s) => tokenSimilarity(tok, s) >= 0.85)) {
        if (!amenities.includes(amen)) amenities.push(amen);
        matchedConcept = true;
      }
    }

    if (EXTRA_CONCEPT_SYNONYMS.affordable.some((s) => tokenSimilarity(tok, s) >= 0.85)) {
      intent = 'budget';
      matchedConcept = true;
    } else if (EXTRA_CONCEPT_SYNONYMS.luxury.some((s) => tokenSimilarity(tok, s) >= 0.85)) {
      intent = 'premium';
      matchedConcept = true;
    }

    // Keep city/locality/lifestyle keywords even if they didn't match structural enums,
    // and also keep lifestyle concepts like metro/family/student for description matching
    if (!matchedConcept) {
      freeTokens.push(tok);
    }
  }

  return {
    raw,
    bedrooms,
    listingType,
    category,
    minPrice,
    maxPrice,
    targetPrice,
    intent,
    amenities,
    freeTokens
  };
}

// ---------- User Activity Preference Profile ----------

export function buildUserActivityProfile({ uid, savedMap, outgoingRequests, profile, allListings }) {
  const activity = loadUserAIActivity(uid);
  const listingById = new Map((allListings || []).map((l) => [l.id, l]));
  const now = Date.now();

  const typeWeights = new Map();
  const categoryWeights = new Map();
  const cityWeights = new Map();
  const localityTokens = new Map();
  const amenityWeights = new Map();
  const keywordWeights = new Map();
  const bhkSamples = [];
  const priceByType = new Map();

  let totalSignalWeight = 0;

  const addWeight = (map, key, w) => {
    if (!key) return;
    const k = String(key).trim();
    if (!k) return;
    map.set(k, (map.get(k) || 0) + w);
  };

  const ingestPropertySignal = (prop, baseWeight, ts) => {
    if (!prop) return;
    const ageHours = Math.max(0, (now - (ts || now)) / 3600000);
    const decay = Math.exp(-ageHours / 96);
    const w = baseWeight * decay;
    totalSignalWeight += w;

    addWeight(typeWeights, prop.listingType, w);
    addWeight(categoryWeights, prop.category, w);
    addWeight(cityWeights, String(prop.city || '').toLowerCase(), w * 1.4);

    tokenizeText(prop.locality).forEach((t) => {
      if (!STOP_WORDS.has(t)) addWeight(localityTokens, t, w * 1.2);
    });
    tokenizeText(prop.title).forEach((t) => {
      if (!STOP_WORDS.has(t)) addWeight(keywordWeights, t, w * 0.6);
    });

    if (Array.isArray(prop.amenities)) {
      prop.amenities.forEach((a) => addWeight(amenityWeights, a, w * 0.9));
    }

    const beds = Number(prop.bedrooms);
    if (Number.isFinite(beds) && beds >= 0) {
      bhkSamples.push({ value: beds, weight: w });
    }

    const price = Number(prop.price);
    if (Number.isFinite(price) && price > 0) {
      const lt = prop.listingType || 'Rent';
      if (!priceByType.has(lt)) priceByType.set(lt, []);
      priceByType.get(lt).push({ value: price, weight: w });
    }
  };

  // 1. Viewed properties
  activity.views.forEach((v) => {
    const live = listingById.get(v.propertyId) || v;
    const freqBoost = Math.min(1.6, 1 + ((Number(v.count) || 1) - 1) * 0.2);
    ingestPropertySignal(live, 1.8 * freqBoost, v.ts);
  });

  // 2. Explicit interactions (comment, closing, etc.)
  activity.interactions.forEach((x) => {
    const live = listingById.get(x.propertyId) || x;
    const w = x.type === 'comment' ? 2.4 : x.type === 'request' ? 4.0 : 2.0;
    ingestPropertySignal(live, w, x.ts);
  });

  // 3. Saved homes (high-intent signal)
  if (savedMap && savedMap.size > 0) {
    savedMap.forEach((saved, propId) => {
      const live = listingById.get(propId) || saved;
      const savedMs = saved?.savedAt?.toMillis ? saved.savedAt.toMillis() : now - 3600000;
      ingestPropertySignal(live, 3.6, savedMs);
    });
  }

  // 4. Outgoing requests (highest-intent signal)
  (outgoingRequests || []).forEach((req) => {
    const live = listingById.get(req.propertyId);
    const reqMs = req?.createdAt?.toMillis ? req.createdAt.toMillis() : now - 3600000;
    if (live) {
      ingestPropertySignal(live, 4.2, reqMs);
    } else if (req.propertyCity) {
      addWeight(cityWeights, String(req.propertyCity).toLowerCase(), 3.0);
      totalSignalWeight += 3.0;
    }
  });

  // 5. Recent searches
  activity.searches.forEach((s) => {
    const ageHours = Math.max(0, (now - (s.ts || now)) / 3600000);
    const w = 2.2 * Math.exp(-ageHours / 72);
    totalSignalWeight += w;

    if (s.listingType) addWeight(typeWeights, s.listingType, w * 1.1);
    if (s.category) addWeight(categoryWeights, s.category, w * 1.1);
    if (Number.isFinite(s.bedrooms) && s.bedrooms !== null) {
      bhkSamples.push({ value: s.bedrooms, weight: w });
    }
    if (Array.isArray(s.amenities)) {
      s.amenities.forEach((a) => addWeight(amenityWeights, a, w));
    }
    (s.tokens || []).forEach((t) => {
      addWeight(localityTokens, t, w);
      addWeight(keywordWeights, t, w * 0.9);
      addWeight(cityWeights, t, w * 0.7);
    });
    if (s.maxPrice || s.minPrice) {
      const estPrice = s.maxPrice && s.minPrice ? (s.minPrice + s.maxPrice) / 2 : (s.maxPrice || s.minPrice) * 0.85;
      const lt = s.listingType || 'Rent';
      if (!priceByType.has(lt)) priceByType.set(lt, []);
      priceByType.get(lt).push({ value: estPrice, weight: w });
    }
  });

  // 6. User profile city prior
  if (profile?.city) {
    addWeight(cityWeights, String(profile.city).toLowerCase(), 1.6);
    totalSignalWeight += 1.2;
  }

  // Weighted average BHK
  let preferredBhk = null;
  if (bhkSamples.length > 0) {
    const sumW = bhkSamples.reduce((acc, s) => acc + s.weight, 0);
    const sumV = bhkSamples.reduce((acc, s) => acc + s.value * s.weight, 0);
    if (sumW > 0) preferredBhk = sumV / sumW;
  }

  // Weighted average price per listingType
  const avgPriceByType = new Map();
  priceByType.forEach((samples, lt) => {
    const sumW = samples.reduce((acc, s) => acc + s.weight, 0);
    const sumV = samples.reduce((acc, s) => acc + s.value * s.weight, 0);
    if (sumW > 0) avgPriceByType.set(lt, sumV / sumW);
  });

  const maxOf = (m) => {
    let top = 0;
    m.forEach((v) => {
      if (v > top) top = v;
    });
    return top || 1;
  };

  return {
    hasSignals: totalSignalWeight > 0.4,
    totalSignalWeight,
    typeWeights,
    typeNorm: maxOf(typeWeights),
    categoryWeights,
    categoryNorm: maxOf(categoryWeights),
    cityWeights,
    cityNorm: maxOf(cityWeights),
    localityTokens,
    localityNorm: maxOf(localityTokens),
    amenityWeights,
    amenityNorm: maxOf(amenityWeights),
    keywordWeights,
    keywordNorm: maxOf(keywordWeights),
    preferredBhk,
    avgPriceByType,
    interactedIds: new Set([
      ...(activity.views.slice(0, 3).map((v) => v.propertyId)),
      ...(savedMap ? Array.from(savedMap.keys()) : []),
      ...((outgoingRequests || []).map((r) => r.propertyId))
    ])
  };
}

// ---------- Property Recommendation Scoring ----------

export function scorePropertyForUser(item, prefProfile) {
  if (!item) return { score: 0, matchPercent: 60, reason: 'Popular listing' };

  const statusPenalty = item.status === 'Sold' ? -80 : item.status === 'Booked' ? -12 : 0;
  const verifiedBoost = item.ownerVerified ? 4 : 0;
  const ageMs = item.createdAt?.toMillis ? Math.max(0, Date.now() - item.createdAt.toMillis()) : 86400000 * 7;
  const recencyBoost = Math.max(0, 6 - ageMs / (86400000 * 5));

  if (!prefProfile || !prefProfile.hasSignals) {
    const coldScore = 58 + verifiedBoost * 3 + recencyBoost + ((item.photos?.length || 1) * 1.5) + statusPenalty;
    return {
      score: coldScore,
      matchPercent: Math.min(95, Math.max(68, Math.round(coldScore))),
      reason: item.ownerVerified ? 'Verified host · Trending nearby' : 'Fresh listing · Top pick'
    };
  }

  let score = 35 + verifiedBoost + recencyBoost + statusPenalty;
  const reasons = [];

  // Listing Type affinity (max +18)
  const ltW = prefProfile.typeWeights.get(item.listingType) || 0;
  if (ltW > 0) {
    const pts = (ltW / prefProfile.typeNorm) * 18;
    score += pts;
    if (pts >= 9) reasons.push(item.listingType);
  }

  // Category affinity (max +14)
  const catW = prefProfile.categoryWeights.get(item.category) || 0;
  if (catW > 0) {
    const pts = (catW / prefProfile.categoryNorm) * 14;
    score += pts;
    if (pts >= 7) reasons.push(item.category);
  }

  // City & locality affinity (max +24)
  const itemCity = String(item.city || '').toLowerCase();
  let cityPts = 0;
  prefProfile.cityWeights.forEach((w, cKey) => {
    const sim = tokenSimilarity(cKey, itemCity);
    if (sim > 0.7) {
      cityPts = Math.max(cityPts, (w / prefProfile.cityNorm) * 18 * sim);
    }
  });
  if (cityPts > 0) {
    score += cityPts;
    if (cityPts >= 7 && item.city) reasons.push(`in ${item.city}`);
  }

  const itemLocTokens = tokenizeText(item.locality);
  let locPts = 0;
  let matchedLoc = '';
  itemLocTokens.forEach((lt) => {
    prefProfile.localityTokens.forEach((w, prefTok) => {
      const sim = tokenSimilarity(prefTok, lt);
      if (sim > 0.75) {
        const cand = (w / prefProfile.localityNorm) * 10 * sim;
        if (cand > locPts) {
          locPts = cand;
          matchedLoc = item.locality;
        }
      }
    });
  });
  if (locPts > 0) {
    score += locPts;
    if (matchedLoc && !reasons.some((r) => r.includes(item.city))) {
      reasons.push(`near ${matchedLoc.split(',')[0].trim()}`);
    }
  }

  // BHK proximity (max +12)
  if (prefProfile.preferredBhk !== null) {
    const bhkDiff = Math.abs((Number(item.bedrooms) || 0) - prefProfile.preferredBhk);
    const bhkPts = Math.max(0, 12 - bhkDiff * 5);
    score += bhkPts;
    if (bhkPts >= 8) reasons.push(`${Number(item.bedrooms)} BHK`);
  }

  // Price proximity (max +12)
  const avgP = prefProfile.avgPriceByType.get(item.listingType);
  const itemPrice = Number(item.price) || 0;
  if (avgP && itemPrice > 0) {
    const ratio = Math.abs(Math.log10(itemPrice) - Math.log10(avgP));
    const pricePts = Math.max(0, 12 - ratio * 24);
    score += pricePts;
    if (pricePts >= 8) reasons.push('matches budget');
  }

  // Amenities & keyword affinity (max +10)
  let amenPts = 0;
  let matchedAmen = '';
  if (Array.isArray(item.amenities)) {
    item.amenities.forEach((a) => {
      const w = prefProfile.amenityWeights.get(a) || 0;
      if (w > 0) {
        amenPts += (w / prefProfile.amenityNorm) * 3.5;
        if (!matchedAmen) matchedAmen = a;
      }
    });
  }
  score += Math.min(10, amenPts);
  if (matchedAmen && reasons.length < 3) reasons.push(matchedAmen);

  // Keyword overlap with title/description
  const itemTextTokens = new Set([...tokenizeText(item.title), ...tokenizeText(item.description)]);
  let kwScore = 0;
  prefProfile.keywordWeights.forEach((w, kw) => {
    if (itemTextTokens.has(kw)) {
      kwScore += (w / prefProfile.keywordNorm) * 2.5;
    }
  });
  score += Math.min(8, kwScore);

  const matchPercent = Math.min(99, Math.max(62, Math.round(score)));
  const reason =
    reasons.length > 0
      ? `Matches your activity: ${reasons.slice(0, 3).join(' · ')}`
      : 'Recommended from your browsing';

  return { score, matchPercent, reason };
}

export function getAIRecommendations(allListings, context = {}) {
  const { savedMap, outgoingRequests, profile, uid, excludeIds = new Set(), limit = 4 } = context;
  const prefProfile = buildUserActivityProfile({
    uid,
    savedMap,
    outgoingRequests,
    profile,
    allListings
  });

  const candidates = (allListings || []).filter(
    (item) => item && item.status !== 'Sold' && !excludeIds.has(item.id)
  );

  const ranked = candidates
    .map((item) => {
      const res = scorePropertyForUser(item, prefProfile);
      return {
        item,
        score: res.score,
        matchPercent: res.matchPercent,
        reason: res.reason
      };
    })
    .sort((a, b) => b.score - a.score);

  return {
    prefProfile,
    recommendations: ranked.slice(0, limit)
  };
}

export function getSimilarPropertiesForDetail(currentItem, allListings, context = {}, limit = 4) {
  if (!currentItem) return [];
  const { savedMap, outgoingRequests, profile, uid } = context;
  const prefProfile = buildUserActivityProfile({ uid, savedMap, outgoingRequests, profile, allListings });

  const curCity = String(currentItem.city || '').toLowerCase();
  const curLocTokens = tokenizeText(currentItem.locality);
  const curAmenities = new Set(currentItem.amenities || []);
  const curPrice = Number(currentItem.price) || 0;
  const curBeds = Number(currentItem.bedrooms) || 0;

  return (allListings || [])
    .filter((item) => item && item.id !== currentItem.id && item.status !== 'Sold')
    .map((item) => {
      let simScore = 0;
      const reasons = [];

      if (item.listingType === currentItem.listingType) {
        simScore += 24;
        reasons.push(item.listingType);
      }
      if (item.category === currentItem.category) {
        simScore += 18;
        reasons.push(item.category);
      }
      const citySim = tokenSimilarity(curCity, String(item.city || '').toLowerCase());
      if (citySim >= 0.78) {
        simScore += 24 * citySim;
        reasons.push(item.city);
      }
      const locTokens = tokenizeText(item.locality);
      if (curLocTokens.some((t) => locTokens.some((lt) => tokenSimilarity(t, lt) >= 0.8))) {
        simScore += 12;
        reasons.push('nearby area');
      }
      const bhkDiff = Math.abs((Number(item.bedrooms) || 0) - curBeds);
      if (bhkDiff <= 1) {
        simScore += bhkDiff === 0 ? 12 : 6;
      }
      if (curPrice > 0 && Number(item.price) > 0 && item.listingType === currentItem.listingType) {
        const diffRatio = Math.abs(Number(item.price) - curPrice) / curPrice;
        if (diffRatio <= 0.45) {
          simScore += (1 - diffRatio) * 14;
        }
      }
      if (Array.isArray(item.amenities)) {
        const shared = item.amenities.filter((a) => curAmenities.has(a)).length;
        simScore += Math.min(10, shared * 3);
      }

      // Personalize tie-breaker with user's activity profile
      const actScore = scorePropertyForUser(item, prefProfile).score;
      const totalScore = simScore + actScore * 0.25;

      return {
        item,
        score: totalScore,
        matchPercent: Math.min(98, Math.max(65, Math.round(totalScore * 0.85))),
        reason: reasons.length > 0 ? `Similar: ${reasons.slice(0, 3).join(' · ')}` : 'Similar home'
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// ---------- AI Search + Keyword-Related ("Milti-Julti") Recommendations ----------

function scoreSearchMatch(item, parsed, explicitFilters = {}) {
  let score = 0;
  let keywordHits = 0;
  let hardMismatch = false;
  const matchedSignals = [];

  // Explicit dropdown/pill filters are strict for primary search matches
  if (explicitFilters.listingType && explicitFilters.listingType !== 'All' && item.listingType !== explicitFilters.listingType) {
    hardMismatch = true;
  }
  if (explicitFilters.category && explicitFilters.category !== 'All' && item.category !== explicitFilters.category) {
    hardMismatch = true;
  }
  if (explicitFilters.bedrooms && explicitFilters.bedrooms !== 'All') {
    if ((Number(item.bedrooms) || 0) < Number(explicitFilters.bedrooms)) {
      hardMismatch = true;
    }
  }

  // AI-inferred structural signals from natural language query
  if (parsed.listingType) {
    if (item.listingType === parsed.listingType) {
      score += 22;
      matchedSignals.push(parsed.listingType);
    } else {
      hardMismatch = true;
    }
  }

  if (parsed.category) {
    if (item.category === parsed.category) {
      score += 18;
      matchedSignals.push(parsed.category);
    } else {
      hardMismatch = true;
    }
  }

  if (parsed.bedrooms !== null) {
    const beds = Number(item.bedrooms) || 0;
    if (beds === parsed.bedrooms) {
      score += 18;
      matchedSignals.push(`${beds} BHK`);
    } else if (Math.abs(beds - parsed.bedrooms) === 1) {
      score += 5;
      hardMismatch = true;
    } else {
      hardMismatch = true;
    }
  }

  const price = Number(item.price) || 0;
  if (parsed.maxPrice !== null) {
    if (price <= parsed.maxPrice) {
      score += 16;
      matchedSignals.push('within budget');
    } else if (price <= parsed.maxPrice * 1.25) {
      score += 4;
      hardMismatch = true;
    } else {
      hardMismatch = true;
    }
  }
  if (parsed.minPrice !== null) {
    if (price >= parsed.minPrice) {
      score += 14;
    } else if (price >= parsed.minPrice * 0.8) {
      score += 4;
      hardMismatch = true;
    } else {
      hardMismatch = true;
    }
  }
  if (parsed.targetPrice !== null && price > 0) {
    const ratio = Math.abs(price - parsed.targetPrice) / parsed.targetPrice;
    if (ratio <= 0.35) {
      score += 16 * (1 - ratio);
      matchedSignals.push('near price');
    } else if (ratio <= 0.65) {
      score += 5;
      hardMismatch = true;
    } else {
      hardMismatch = true;
    }
  }

  // Amenities requested in search
  if (parsed.amenities.length > 0) {
    const itemAmens = new Set(item.amenities || []);
    let amenHits = 0;
    parsed.amenities.forEach((a) => {
      if (itemAmens.has(a)) {
        amenHits += 1;
        score += 12;
        matchedSignals.push(a);
      }
    });
    if (amenHits === 0) {
      hardMismatch = true;
    }
  }

  // Budget / Luxury intent scoring
  if (parsed.intent === 'budget') {
    const ref = item.listingType === 'Sale' ? 5500000 : item.listingType === 'PG' ? 10000 : 22000;
    if (price > 0 && price <= ref) score += 10;
  } else if (parsed.intent === 'premium') {
    if ((Number(item.areaSqFt) || 0) >= 1400 || (item.amenities || []).length >= 4) score += 10;
  }

  // Keyword + fuzzy matching across title, city, locality, description, ownerName, amenities
  const cityTokens = tokenizeText(item.city);
  const localityTokens = tokenizeText(item.locality);
  const titleTokens = tokenizeText(item.title);
  const descTokens = tokenizeText(item.description);
  const extraTokens = [
    ...tokenizeText(item.ownerName),
    ...tokenizeText((item.amenities || []).join(' ')),
    ...tokenizeText(item.category),
    ...tokenizeText(item.listingType)
  ];

  const fullHaystack = `${item.title} ${item.city} ${item.locality} ${item.category} ${item.listingType} ${item.description} ${(item.amenities || []).join(' ')} ${item.ownerName}`.toLowerCase();

  for (const qTok of parsed.freeTokens) {
    let bestTokenSim = 0;
    let bestField = '';

    for (const t of cityTokens) {
      const s = tokenSimilarity(qTok, t) * 1.15;
      if (s > bestTokenSim) {
        bestTokenSim = s;
        bestField = item.city;
      }
    }
    for (const t of localityTokens) {
      const s = tokenSimilarity(qTok, t) * 1.1;
      if (s > bestTokenSim) {
        bestTokenSim = s;
        bestField = item.locality.split(',')[0].trim();
      }
    }
    for (const t of titleTokens) {
      const s = tokenSimilarity(qTok, t);
      if (s > bestTokenSim) {
        bestTokenSim = s;
        bestField = qTok;
      }
    }
    for (const t of descTokens) {
      const s = tokenSimilarity(qTok, t) * 0.85;
      if (s > bestTokenSim) {
        bestTokenSim = s;
        bestField = qTok;
      }
    }
    for (const t of extraTokens) {
      const s = tokenSimilarity(qTok, t) * 0.9;
      if (s > bestTokenSim) {
        bestTokenSim = s;
        bestField = qTok;
      }
    }

    if (bestTokenSim === 0 && fullHaystack.includes(qTok)) {
      bestTokenSim = 0.85;
      bestField = qTok;
    }

    if (bestTokenSim >= 0.68) {
      keywordHits += 1;
      score += bestTokenSim * 24;
      if (bestField && !matchedSignals.includes(bestField)) {
        matchedSignals.push(bestField);
      }
    }
  }

  const hasExactKeywordPass =
    parsed.freeTokens.length === 0 ||
    keywordHits === parsed.freeTokens.length ||
    (parsed.freeTokens.length >= 2 && keywordHits >= Math.ceil(parsed.freeTokens.length * 0.65));

  const isPrimaryMatch = !hardMismatch && hasExactKeywordPass;

  // Soft similarity score for "Milti-Julti" related recommendations
  let relatedScore = score + keywordHits * 10;
  if (explicitFilters.listingType && explicitFilters.listingType !== 'All' && item.listingType === explicitFilters.listingType) {
    relatedScore += 14;
  }
  if (explicitFilters.category && explicitFilters.category !== 'All' && item.category === explicitFilters.category) {
    relatedScore += 10;
  }
  if (item.status === 'Sold') relatedScore -= 50;
  if (item.ownerVerified) relatedScore += 4;

  return {
    isPrimaryMatch,
    primaryScore: score,
    relatedScore,
    keywordHits,
    matchedSignals: Array.from(new Set(matchedSignals))
  };
}

export function runAISearchAndRecommendations(allListings, filters, activityContext = {}) {
  const rawQuery = String(filters?.search || '').trim();
  const parsed = parseAISearchQuery(rawQuery);
  const prefProfile = buildUserActivityProfile({
    uid: activityContext.uid,
    savedMap: activityContext.savedMap,
    outgoingRequests: activityContext.outgoingRequests,
    profile: activityContext.profile,
    allListings
  });

  const hasSearchOrFilters =
    rawQuery.length > 0 ||
    (filters.listingType && filters.listingType !== 'All') ||
    (filters.category && filters.category !== 'All') ||
    (filters.bedrooms && filters.bedrooms !== 'All');

  const evaluated = (allListings || []).map((item) => {
    const matchInfo = scoreSearchMatch(item, parsed, filters);
    const act = scorePropertyForUser(item, prefProfile);
    const hybridPrimary = matchInfo.primaryScore + act.score * 0.22 + (item.ownerVerified ? 3 : 0);
    const hybridRelated = matchInfo.relatedScore + act.score * 0.35;

    return {
      item,
      matchInfo,
      act,
      hybridPrimary,
      hybridRelated
    };
  });

  let matchedEntries = evaluated.filter((e) => e.matchInfo.isPrimaryMatch);

  // Sort primary matches
  if (filters.sort === 'price-asc') {
    matchedEntries.sort((a, b) => Number(a.item.price) - Number(b.item.price));
  } else if (filters.sort === 'price-desc') {
    matchedEntries.sort((a, b) => Number(b.item.price) - Number(a.item.price));
  } else if (filters.sort === 'newest') {
    matchedEntries.sort((a, b) => {
      const ta = a.item.createdAt?.toMillis ? a.item.createdAt.toMillis() : 0;
      const tb = b.item.createdAt?.toMillis ? b.item.createdAt.toMillis() : 0;
      return tb - ta;
    });
  } else {
    // 'ai-match' default
    matchedEntries.sort((a, b) => b.hybridPrimary - a.hybridPrimary);
  }

  const matchedIds = new Set(matchedEntries.map((e) => e.item.id));

  // Build "Milti-Julti" (Similar & Keyword-Recommended) properties
  // 1) Properties not in exact matches that still match keywords, city, category, BHK, budget, or user activity
  // 2) Prioritize Available homes
  let relatedEntries = [];
  if (hasSearchOrFilters) {
    // Anchor attributes from top exact matches (if any) to expand similar recommendations
    const anchorCities = new Set(matchedEntries.slice(0, 3).map((e) => String(e.item.city || '').toLowerCase()).filter(Boolean));
    const anchorTypes = new Set(matchedEntries.slice(0, 3).map((e) => e.item.listingType).filter(Boolean));

    relatedEntries = evaluated
      .filter((e) => !matchedIds.has(e.item.id) && e.item.status !== 'Sold')
      .map((e) => {
        let boost = 0;
        const reasons = [...e.matchInfo.matchedSignals];

        if (anchorCities.has(String(e.item.city || '').toLowerCase())) {
          boost += 18;
          if (!reasons.includes(e.item.city)) reasons.push(`Same city: ${e.item.city}`);
        }
        if (anchorTypes.has(e.item.listingType)) {
          boost += 10;
        }
        if (e.act.score >= 65 && reasons.length < 2) {
          reasons.push('Matches your activity');
        }

        const totalRel = e.hybridRelated + boost;
        return {
          item: e.item,
          score: totalRel,
          matchPercent: Math.min(96, Math.max(60, Math.round(totalRel * 0.82))),
          reason:
            reasons.length > 0
              ? `Similar match: ${reasons.slice(0, 3).join(' · ')}`
              : `Alternative ${e.item.listingType} in ${e.item.city}`
        };
      })
      .filter((e) => e.score > 20)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
  } else if (prefProfile.hasSignals) {
    // Even with empty search, show personalized activity-based recommendations below
    relatedEntries = evaluated
      .filter((e) => !matchedIds.has(e.item.id) && e.item.status !== 'Sold')
      .map((e) => ({
        item: e.item,
        score: e.act.score,
        matchPercent: e.act.matchPercent,
        reason: e.act.reason
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }

  // Summary tags describing what AI understood from the query
  const summaryTags = [];
  if (parsed.bedrooms !== null) summaryTags.push(`${parsed.bedrooms} BHK`);
  if (parsed.listingType) summaryTags.push(parsed.listingType);
  if (parsed.category) summaryTags.push(parsed.category);
  if (parsed.maxPrice !== null) summaryTags.push(`Under ₹${parsed.maxPrice.toLocaleString('en-IN')}`);
  if (parsed.minPrice !== null) summaryTags.push(`Above ₹${parsed.minPrice.toLocaleString('en-IN')}`);
  if (parsed.targetPrice !== null) summaryTags.push(`~₹${parsed.targetPrice.toLocaleString('en-IN')}`);
  parsed.amenities.forEach((a) => summaryTags.push(a));
  if (parsed.intent === 'budget') summaryTags.push('Budget Friendly');
  if (parsed.intent === 'premium') summaryTags.push('Premium');
  parsed.freeTokens.slice(0, 4).forEach((t) => summaryTags.push(`"${t}"`));

  return {
    matched: matchedEntries.map((e) => ({
      item: e.item,
      matchPercent: Math.min(99, Math.max(65, Math.round(e.hybridPrimary * 0.9))),
      signals: e.matchInfo.matchedSignals
    })),
    related: relatedEntries,
    parsed,
    summaryTags,
    hasSearchOrFilters
  };
}
