import {
  getPlayerPhotoWithCache,
  PLAYER_PHOTO_CACHE_CONTROL,
  PLAYER_PHOTO_MISS_CACHE_CONTROL,
} from '../lib/playerPhoto.js';

export async function handler(event) {
  const query = event?.queryStringParameters || {};
  const result = await getPlayerPhotoWithCache({
    code: query.code,
    photoCode: query.photoCode,
    name: query.name,
    webName: query.webName,
    team: query.team,
  });

  if (result.statusCode === 400) {
    return {
      statusCode: 400,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      body: JSON.stringify({
        errorCode: 'INVALID_CODE',
        error: 'Invalid or missing player code or name.',
      }),
    };
  }

  if (!result.ok) {
    return {
      statusCode: 404,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': PLAYER_PHOTO_MISS_CACHE_CONTROL,
        'X-Player-Photo-Cache': result.cacheState,
      },
      body: JSON.stringify({
        errorCode: 'PHOTO_NOT_FOUND',
        error: 'Player photo not available from Premier League CDN, TheSportsDB, or Wikipedia.',
      }),
    };
  }

  return {
    statusCode: 200,
    headers: {
      'Content-Type': result.contentType,
      'Cache-Control': result.cacheControl || PLAYER_PHOTO_CACHE_CONTROL,
      'X-Player-Photo-Cache': result.cacheState,
      ...(result.source ? { 'X-Player-Photo-Source': result.source } : {}),
      ...(typeof result.bgRemoved === 'boolean'
        ? { 'X-Player-Photo-Bg-Removed': String(result.bgRemoved) }
        : {}),
    },
    body: result.base64Body,
    isBase64Encoded: true,
  };
}
