export const PLAYER_PHOTO_CACHE_CONTROL = 'public, max-age=604800, s-maxage=604800';
export const PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL = 'public, max-age=2592000, s-maxage=2592000';
export const PLAYER_PHOTO_MISS_CACHE_CONTROL = 'public, max-age=300, s-maxage=300';

const FPL_PHOTO_BASE_25_250 =
  'https://resources.premierleague.com/premierleague25/photos/players/250x250';
const FPL_PHOTO_BASE_110 =
  'https://resources.premierleague.com/premierleague/photos/players/110x140';
const THESPORTSDB_SEARCH_BASE =
  'https://www.thesportsdb.com/api/v1/json/3/searchplayers.php';
const WIKIPEDIA_API_BASE = 'https://en.wikipedia.org/w/api.php';
const REMOVE_BG_API_URL = 'https://api.remove.bg/v1.0/removebg';

const UPSTREAM_IMAGE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://fantasy.premierleague.com/',
};

const API_JSON_HEADERS = {
  'User-Agent': 'BathaLeagueMatchResult/1.0 (https://bathaleague.app; contact@bathaleague.app)',
  Accept: 'application/json',
};

const PHOTO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PHOTO_EXTERNAL_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PHOTO_MISS_CACHE_TTL_MS = 5 * 60 * 1000;
const PHOTO_CACHE_MAX_ENTRIES = 300;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const UPSTREAM_FETCH_TIMEOUT_MS = 5000;
const REMOVE_BG_TIMEOUT_MS = 8000;

export function validatePlayerPhotoCode(rawCode) {
  if (rawCode === null || rawCode === undefined) {
    return null;
  }
  const cleaned = String(rawCode).trim();
  if (!/^\d{1,12}$/.test(cleaned)) {
    return null;
  }
  const numeric = Number(cleaned);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    return null;
  }
  return cleaned;
}

export function cleanPlayerQueryText(rawText, maxLength = 80) {
  if (typeof rawText !== 'string') {
    return '';
  }
  return rawText.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function normalizeSearchText(rawText, maxLength = 80) {
  const cleaned = cleanPlayerQueryText(rawText, maxLength);
  if (!cleaned) {
    return '';
  }
  return cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {string | number | null | undefined} code
 * @param {string | number | null | undefined} [photoCode]
 */
export function buildUpstreamPhotoUrls(code, photoCode = null) {
  const validCode = validatePlayerPhotoCode(code);
  const validPhotoCode = validatePlayerPhotoCode(photoCode);

  const ids = [];
  if (validCode) {
    ids.push(validCode);
  }
  if (validPhotoCode && !ids.includes(validPhotoCode)) {
    ids.push(validPhotoCode);
  }

  const urls = [];
  for (const id of ids) {
    urls.push(`${FPL_PHOTO_BASE_25_250}/p${id}.png`);
    urls.push(`${FPL_PHOTO_BASE_110}/p${id}.png`);
  }
  return urls;
}

export function isAllowedExternalImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'resources.premierleague.com' ||
      host === 'thesportsdb.com' ||
      host.endsWith('.thesportsdb.com') ||
      host === 'upload.wikimedia.org' ||
      host.endsWith('.wikimedia.org') ||
      host.endsWith('.wikipedia.org')
    );
  } catch {
    return false;
  }
}

export function isValidImageBuffer(bytes, contentType = '') {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12 || bytes.length > MAX_PHOTO_BYTES) {
    return false;
  }
  const lowered = String(contentType).toLowerCase();
  if (lowered && !lowered.startsWith('image/')) {
    return false;
  }
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;

  return isPng || isJpeg || isWebp;
}

async function fetchWithTimeout(fetcher, url, init = {}, timeoutMs = UPSTREAM_FETCH_TIMEOUT_MS) {
  if (fetcher !== fetch) {
    return fetcher(url, init);
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function tryFetchImageUrl(url, fetcher = fetch, headers = UPSTREAM_IMAGE_HEADERS) {
  if (!isAllowedExternalImageUrl(url)) {
    return null;
  }
  try {
    const response = await fetchWithTimeout(fetcher, url, { headers });
    if (!response.ok || typeof response.arrayBuffer !== 'function') {
      return null;
    }

    const contentType = (response.headers?.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      return null;
    }

    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!isValidImageBuffer(bytes, contentType)) {
      return null;
    }

    return {
      ok: true,
      statusCode: 200,
      contentType,
      bytes,
      base64Body: Buffer.from(bytes).toString('base64'),
    };
  } catch {
    return null;
  }
}

function normalizeMatchToken(value) {
  return normalizeSearchText(String(value || ''), 120)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TEAM_ALIAS_GROUPS = [
  ['man city', 'manchester city', 'mci'],
  ['man utd', 'man united', 'manchester united', 'mun'],
  ['spurs', 'tottenham', 'tottenham hotspur', 'tot'],
  ['wolves', 'wolverhampton', 'wolverhampton wanderers', 'wol'],
  ['nottm forest', 'nottingham forest', 'nfo'],
  ['newcastle', 'newcastle united', 'new'],
  ['brighton', 'brighton and hove albion', 'bha'],
  ['west ham', 'west ham united', 'whu'],
  ['aston villa', 'avl'],
  ['crystal palace', 'cry'],
  ['leicester', 'leicester city', 'lei'],
  ['ipswich', 'ipswich town', 'ips'],
  ['leeds', 'leeds united', 'lee'],
  ['sunderland', 'sun'],
  ['burnley', 'bur'],
  ['freiburg', 'sc freiburg'],
];

function teamNamesMatch(candidateTeam, targetTeam) {
  const normCandidate = normalizeMatchToken(candidateTeam);
  const normTarget = normalizeMatchToken(targetTeam);
  if (!normCandidate || !normTarget) {
    return false;
  }
  if (normCandidate.includes(normTarget) || normTarget.includes(normCandidate)) {
    return true;
  }
  for (const group of TEAM_ALIAS_GROUPS) {
    const inGroupCandidate = group.some((alias) => normCandidate.includes(alias));
    const inGroupTarget = group.some((alias) => normTarget.includes(alias));
    if (inGroupCandidate && inGroupTarget) {
      return true;
    }
  }
  return false;
}

function hasNameTokenMatch(candidateText, targetName, targetWebName = '') {
  const normCandidate = normalizeMatchToken(candidateText);
  if (!normCandidate) {
    return false;
  }
  const tokens = [
    ...normalizeMatchToken(targetName).split(' '),
    ...normalizeMatchToken(targetWebName).split(' '),
  ].filter((t) => t.length >= 3);

  if (tokens.length === 0) {
    return true;
  }
  return tokens.some((token) => normCandidate.includes(token));
}

export function buildTheSportsDbSearchQueries(name, webName = '') {
  const cleanName = normalizeSearchText(name);
  const cleanWebName = normalizeSearchText(webName);
  const rawName = cleanPlayerQueryText(name);

  const queries = [];
  const pushUnique = (q) => {
    if (q && q.length >= 2 && !queries.includes(q)) {
      queries.push(q);
    }
  };

  pushUnique(cleanName);
  pushUnique(rawName);

  // If fullName has 3+ tokens (middle names), also try first + last
  const parts = cleanName.split(' ').filter(Boolean);
  if (parts.length >= 3) {
    pushUnique(`${parts[0]} ${parts[parts.length - 1]}`);
  }

  pushUnique(cleanWebName);
  return queries;
}

export function buildWikipediaSearchQueries(name, webName = '', team = '') {
  const cleanName = normalizeSearchText(name);
  const cleanWebName = normalizeSearchText(webName);
  const cleanTeam = normalizeSearchText(team);

  const queries = [];
  const pushUnique = (q) => {
    if (q && !queries.includes(q)) {
      queries.push(q);
    }
  };

  if (cleanName) {
    if (cleanTeam) {
      pushUnique(`${cleanName} ${cleanTeam} football`);
    }
    pushUnique(`${cleanName} footballer`);
  }

  if (cleanWebName && cleanWebName.toLowerCase() !== cleanName.toLowerCase()) {
    if (cleanTeam) {
      pushUnique(`${cleanWebName} ${cleanTeam} football`);
    }
    pushUnique(`${cleanWebName} footballer`);
  }

  return queries;
}

export function selectBestSportsDbImageUrl(players, targetName, targetWebName = '', targetTeam = '') {
  if (!Array.isArray(players) || players.length === 0) {
    return null;
  }

  const normTargetName = normalizeMatchToken(targetName);
  const normWebName = normalizeMatchToken(targetWebName);

  let bestUrl = null;
  let bestScore = -1;

  for (const player of players) {
    if (!player || typeof player !== 'object') {
      continue;
    }

    const sport = normalizeMatchToken(player.strSport);
    if (sport && sport !== 'soccer' && sport !== 'football') {
      continue;
    }

    const cutout = isAllowedExternalImageUrl(player.strCutout) ? player.strCutout.trim() : '';
    const thumb = isAllowedExternalImageUrl(player.strThumb) ? player.strThumb.trim() : '';
    const imageUrl = cutout || thumb;
    if (!imageUrl) {
      continue;
    }

    if (!hasNameTokenMatch(player.strPlayer, targetName, targetWebName)) {
      continue;
    }

    let score = 0;
    const candidateName = normalizeMatchToken(player.strPlayer);
    if (normTargetName && candidateName === normTargetName) {
      score += 50;
    } else if (normTargetName && candidateName.includes(normTargetName)) {
      score += 30;
    } else if (normWebName && candidateName.includes(normWebName)) {
      score += 15;
    }

    if (targetTeam && teamNamesMatch(player.strTeam, targetTeam)) {
      score += 40;
    }

    if (cutout) {
      score += 20;
    }

    if (score > bestScore) {
      bestScore = score;
      bestUrl = imageUrl;
    }
  }

  return bestUrl;
}

export async function searchTheSportsDbPlayerPhotoUrl(
  name,
  webName = '',
  team = '',
  fetcher = fetch,
) {
  const queries = buildTheSportsDbSearchQueries(name, webName);
  if (queries.length === 0) {
    return null;
  }

  for (const query of queries) {
    try {
      const url = `${THESPORTSDB_SEARCH_BASE}?p=${encodeURIComponent(query)}`;
      const response = await fetchWithTimeout(fetcher, url, { headers: API_JSON_HEADERS });
      if (!response.ok || typeof response.json !== 'function') {
        continue;
      }
      const json = await response.json();
      const players = Array.isArray(json?.player) ? json.player : [];
      const selected = selectBestSportsDbImageUrl(players, name || webName, webName, team);
      if (selected) {
        return selected;
      }
    } catch {
      // Try next query variant
    }
  }

  return null;
}

const FOOTBALL_EXTRACT_KEYWORDS = [
  'football',
  'soccer',
  'midfielder',
  'forward',
  'striker',
  'defender',
  'goalkeeper',
  'winger',
  'premier league',
  'bundesliga',
  'la liga',
  'serie a',
  'ligue 1',
  'champions league',
  'national team',
  'fc',
];

export function isFootballWikipediaPage(page, targetName = '', targetWebName = '', targetTeam = '') {
  if (!page || typeof page !== 'object') {
    return false;
  }
  const title = typeof page.title === 'string' ? page.title : '';
  const extract = typeof page.extract === 'string' ? page.extract : '';
  if (!title && !extract) {
    return true;
  }

  const combined = normalizeMatchToken(`${title} ${extract}`);
  if (!combined) {
    return false;
  }

  const nameMatches = hasNameTokenMatch(`${title} ${extract}`, targetName, targetWebName);
  if (!nameMatches) {
    return false;
  }

  const hasFootballTerm = FOOTBALL_EXTRACT_KEYWORDS.some((kw) => combined.includes(kw));
  const hasTeamTerm = targetTeam ? teamNamesMatch(combined, targetTeam) : false;

  return hasFootballTerm || hasTeamTerm;
}

export function extractWikipediaThumbnailUrl(
  apiPayload,
  targetName = '',
  targetWebName = '',
  targetTeam = '',
) {
  const pages = apiPayload?.query?.pages;
  if (!pages || typeof pages !== 'object') {
    return null;
  }

  const candidates = [];
  for (const page of Object.values(pages)) {
    if (!page || typeof page !== 'object') {
      continue;
    }
    const source = page.thumbnail?.source;
    if (!isAllowedExternalImageUrl(source)) {
      continue;
    }
    if (!isFootballWikipediaPage(page, targetName, targetWebName, targetTeam)) {
      continue;
    }

    let score = 0;
    const titleAndExtract = normalizeMatchToken(`${page.title || ''} ${page.extract || ''}`);
    if (targetTeam && teamNamesMatch(titleAndExtract, targetTeam)) {
      score += 30;
    }
    if (hasNameTokenMatch(page.title || '', targetName, targetWebName)) {
      score += 20;
    }
    if (typeof page.index === 'number') {
      score -= page.index;
    }

    candidates.push({ url: source.trim(), score });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].url;
}

export async function searchWikipediaPlayerPhotoUrl(
  name,
  webName = '',
  team = '',
  fetcher = fetch,
) {
  const queries = buildWikipediaSearchQueries(name, webName, team);
  if (queries.length === 0) {
    return null;
  }

  for (const query of queries) {
    try {
      const url = `${WIKIPEDIA_API_BASE}?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=3&prop=pageimages|extracts&exintro=1&explaintext=1&exsentences=3&pithumbsize=300&format=json`;
      const response = await fetchWithTimeout(fetcher, url, { headers: API_JSON_HEADERS });
      if (!response.ok || typeof response.json !== 'function') {
        continue;
      }
      const json = await response.json();
      const thumbUrl = extractWikipediaThumbnailUrl(json, name || webName, webName, team);
      if (thumbUrl) {
        return thumbUrl;
      }
    } catch {
      // Try next query variant
    }
  }

  return null;
}

/**
 * @param {{ ok: boolean, statusCode: number, contentType: string, bytes: Uint8Array, base64Body: string }} asset
 * @param {string | null | undefined} [apiKey]
 * @param {(input: string, init?: RequestInit) => Promise<any>} [fetcher]
 */
export async function removeBackgroundIfConfigured(
  asset,
  apiKey = process.env.REMOVE_BG_API_KEY,
  fetcher = fetch,
) {
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!cleanKey || !asset || !asset.bytes) {
    return { ...asset, bgRemoved: false };
  }

  try {
    const formData = new FormData();
    formData.append(
      'image_file',
      new Blob([asset.bytes], { type: asset.contentType || 'image/png' }),
      'player.png',
    );
    formData.append('size', 'auto');

    const response = await fetchWithTimeout(
      fetcher,
      REMOVE_BG_API_URL,
      {
        method: 'POST',
        headers: {
          'X-Api-Key': cleanKey,
        },
        body: formData,
      },
      REMOVE_BG_TIMEOUT_MS,
    );

    if (!response.ok || typeof response.arrayBuffer !== 'function') {
      return { ...asset, bgRemoved: false };
    }

    const outType = (response.headers?.get('content-type') ?? 'image/png').split(';')[0].trim().toLowerCase();
    const outBuffer = await response.arrayBuffer();
    const outBytes = new Uint8Array(outBuffer);

    if (!isValidImageBuffer(outBytes, outType)) {
      return { ...asset, bgRemoved: false };
    }

    return {
      ok: true,
      statusCode: 200,
      contentType: outType.startsWith('image/') ? outType : 'image/png',
      bytes: outBytes,
      base64Body: Buffer.from(outBytes).toString('base64'),
      bgRemoved: true,
    };
  } catch {
    return { ...asset, bgRemoved: false };
  }
}

/**
 * @param {{
 *   code?: string | number | null,
 *   photoCode?: string | number | null,
 *   name?: string | null,
 *   webName?: string | null,
 *   team?: string | null,
 *   removeBgApiKey?: string | null,
 * } | string | number | null | undefined} codeOrOptions
 * @param {string | number | null | undefined} [photoCode]
 * @param {(input: string, init?: RequestInit) => Promise<any>} [fetcher]
 */
export async function fetchPlayerPhotoAsset(
  codeOrOptions,
  photoCode = null,
  fetcher = fetch,
) {
  const options =
    codeOrOptions && typeof codeOrOptions === 'object'
      ? codeOrOptions
      : { code: codeOrOptions, photoCode };

  const validCode = validatePlayerPhotoCode(options.code);
  const validPhotoCode = validatePlayerPhotoCode(options.photoCode);
  const name = cleanPlayerQueryText(options.name);
  const webName = cleanPlayerQueryText(options.webName);
  const team = cleanPlayerQueryText(options.team);
  const removeBgApiKey =
    options.removeBgApiKey !== undefined ? options.removeBgApiKey : process.env.REMOVE_BG_API_KEY;

  if (!validCode && !validPhotoCode && !name && !webName) {
    return { ok: false, statusCode: 400, error: 'INVALID_CODE' };
  }

  // 1. Premier League alternate paths (never sent to remove.bg)
  if (validCode || validPhotoCode) {
    const plUrls = buildUpstreamPhotoUrls(validCode, validPhotoCode);
    for (const url of plUrls) {
      const asset = await tryFetchImageUrl(url, fetcher, UPSTREAM_IMAGE_HEADERS);
      if (asset) {
        return {
          ok: true,
          statusCode: 200,
          contentType: asset.contentType,
          base64Body: asset.base64Body,
          source: 'premierleague',
          cacheControl: PLAYER_PHOTO_CACHE_CONTROL,
        };
      }
    }
  }

  // 2. TheSportsDB Public API
  if (name || webName) {
    const sportsDbUrl = await searchTheSportsDbPlayerPhotoUrl(name, webName, team, fetcher);
    if (sportsDbUrl) {
      const asset = await tryFetchImageUrl(sportsDbUrl, fetcher, {
        'User-Agent': UPSTREAM_IMAGE_HEADERS['User-Agent'],
        Accept: UPSTREAM_IMAGE_HEADERS.Accept,
      });
      if (asset) {
        const processed = await removeBackgroundIfConfigured(asset, removeBgApiKey, fetcher);
        return {
          ok: true,
          statusCode: 200,
          contentType: processed.contentType,
          base64Body: processed.base64Body,
          source: 'thesportsdb',
          bgRemoved: processed.bgRemoved,
          cacheControl: PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL,
        };
      }
    }

    // 3. Wikipedia / Wikimedia PageImages API
    const wikiUrl = await searchWikipediaPlayerPhotoUrl(name, webName, team, fetcher);
    if (wikiUrl) {
      const asset = await tryFetchImageUrl(wikiUrl, fetcher, {
        'User-Agent': API_JSON_HEADERS['User-Agent'],
        Accept: UPSTREAM_IMAGE_HEADERS.Accept,
      });
      if (asset) {
        const processed = await removeBackgroundIfConfigured(asset, removeBgApiKey, fetcher);
        return {
          ok: true,
          statusCode: 200,
          contentType: processed.contentType,
          base64Body: processed.base64Body,
          source: 'wikipedia',
          bgRemoved: processed.bgRemoved,
          cacheControl: PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL,
        };
      }
    }
  }

  return { ok: false, statusCode: 404, error: 'PHOTO_NOT_FOUND' };
}

const photoCache = new Map();

export function resetPlayerPhotoCacheForTests() {
  photoCache.clear();
}

/**
 * @param {{
 *   code?: string | number | null,
 *   photoCode?: string | number | null,
 *   name?: string | null,
 *   webName?: string | null,
 *   team?: string | null,
 *   removeBgApiKey?: string | null,
 * } | string | number | null | undefined} codeOrOptions
 * @param {string | number | null | undefined} [photoCode]
 * @param {number} [nowMs]
 * @param {(input: string, init?: RequestInit) => Promise<any>} [fetcher]
 */
export async function getPlayerPhotoWithCache(
  codeOrOptions,
  photoCode = null,
  nowMs = Date.now(),
  fetcher = fetch,
) {
  const options =
    codeOrOptions && typeof codeOrOptions === 'object'
      ? codeOrOptions
      : { code: codeOrOptions, photoCode };

  const validCode = validatePlayerPhotoCode(options.code);
  const validPhotoCode = validatePlayerPhotoCode(options.photoCode);
  const name = cleanPlayerQueryText(options.name);
  const webName = cleanPlayerQueryText(options.webName);
  const team = cleanPlayerQueryText(options.team);

  if (!validCode && !validPhotoCode && !name && !webName) {
    return { ok: false, statusCode: 400, error: 'INVALID_CODE', cacheState: 'BYPASS' };
  }

  const cacheKey = `${validCode ?? ''}:${validPhotoCode ?? ''}:${normalizeSearchText(name).toLowerCase()}:${normalizeSearchText(webName).toLowerCase()}:${normalizeSearchText(team).toLowerCase()}`;
  const existing = photoCache.get(cacheKey);
  if (existing) {
    const ttl = existing.result.ok
      ? existing.result.source === 'premierleague'
        ? PHOTO_CACHE_TTL_MS
        : PHOTO_EXTERNAL_CACHE_TTL_MS
      : PHOTO_MISS_CACHE_TTL_MS;
    if (nowMs - existing.cachedAt < ttl) {
      return { ...existing.result, cacheState: 'HIT' };
    }
  }

  const result = await fetchPlayerPhotoAsset(
    {
      code: validCode,
      photoCode: validPhotoCode,
      name,
      webName,
      team,
      removeBgApiKey: options.removeBgApiKey,
    },
    null,
    fetcher,
  );

  if (result.statusCode !== 400) {
    if (photoCache.size >= PHOTO_CACHE_MAX_ENTRIES) {
      const oldestKey = photoCache.keys().next().value;
      if (oldestKey !== undefined) {
        photoCache.delete(oldestKey);
      }
    }
    photoCache.set(cacheKey, { result, cachedAt: nowMs });
  }

  return { ...result, cacheState: 'MISS' };
}
