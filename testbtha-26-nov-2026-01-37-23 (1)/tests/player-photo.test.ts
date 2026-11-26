import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTheSportsDbSearchQueries,
  buildUpstreamPhotoUrls,
  buildWikipediaSearchQueries,
  extractWikipediaThumbnailUrl,
  fetchPlayerPhotoAsset,
  getPlayerPhotoWithCache,
  isAllowedExternalImageUrl,
  isFootballWikipediaPage,
  isValidImageBuffer,
  normalizeSearchText,
  PLAYER_PHOTO_CACHE_CONTROL,
  PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL,
  removeBackgroundIfConfigured,
  resetPlayerPhotoCacheForTests,
  selectBestSportsDbImageUrl,
  validatePlayerPhotoCode,
} from '../netlify/lib/playerPhoto.js';
import { handler } from '../netlify/functions/player-photo.js';

const PNG_HEADER = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

const ALT_PNG_HEADER = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0e,
]);

test('validatePlayerPhotoCode and isAllowedExternalImageUrl enforce strict input & SSRF allowlists', () => {
  assert.equal(validatePlayerPhotoCode('223094'), '223094');
  assert.equal(validatePlayerPhotoCode(' 97032 '), '97032');
  assert.equal(validatePlayerPhotoCode('0'), null);
  assert.equal(validatePlayerPhotoCode('../etc/passwd'), null);
  assert.equal(validatePlayerPhotoCode('https://evil.test/a.png'), null);
  assert.equal(validatePlayerPhotoCode(''), null);

  assert.equal(
    isAllowedExternalImageUrl('https://r2.thesportsdb.com/images/media/player/cutout/abc.png'),
    true,
  );
  assert.equal(
    isAllowedExternalImageUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Player.jpg'),
    true,
  );
  assert.equal(isAllowedExternalImageUrl('http://127.0.0.1/secret.png'), false);
  assert.equal(isAllowedExternalImageUrl('https://evil.example.com/x.png'), false);
});

test('normalizeSearchText and query builders normalize diacritics and build team-aware variants', () => {
  assert.equal(normalizeSearchText('  Joško   Gvardiol  '), 'Josko Gvardiol');
  assert.equal(normalizeSearchText('Sébastien Haller'), 'Sebastien Haller');

  assert.deepEqual(
    buildTheSportsDbSearchQueries('Gabriel dos Santos Magalhães', 'Gabriel'),
    [
      'Gabriel dos Santos Magalhaes',
      'Gabriel dos Santos Magalhães',
      'Gabriel Magalhaes',
      'Gabriel',
    ],
  );

  assert.deepEqual(
    buildWikipediaSearchQueries('Johan Manzambi', 'Manzambi', 'Freiburg'),
    [
      'Johan Manzambi Freiburg football',
      'Johan Manzambi footballer',
      'Manzambi Freiburg football',
      'Manzambi footballer',
    ],
  );
});

test('buildUpstreamPhotoUrls returns premierleague25 250x250 then premierleague 110x140', () => {
  assert.deepEqual(buildUpstreamPhotoUrls('97032', '123456'), [
    'https://resources.premierleague.com/premierleague25/photos/players/250x250/p97032.png',
    'https://resources.premierleague.com/premierleague/photos/players/110x140/p97032.png',
    'https://resources.premierleague.com/premierleague25/photos/players/250x250/p123456.png',
    'https://resources.premierleague.com/premierleague/photos/players/110x140/p123456.png',
  ]);
});

test('isValidImageBuffer checks PNG/JPEG/WEBP signatures and content types', () => {
  assert.equal(isValidImageBuffer(PNG_HEADER, 'image/png'), true);
  assert.equal(
    isValidImageBuffer(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e, 0, 0, 0, 0, 0, 0]), 'text/html'),
    false,
  );
});

test('selectBestSportsDbImageUrl prefers soccer players, matching team, and strCutout over strThumb', () => {
  const best = selectBestSportsDbImageUrl(
    [
      {
        strPlayer: 'Erling Haaland',
        strSport: 'Basketball',
        strTeam: 'Lakers',
        strCutout: 'https://r2.thesportsdb.com/images/media/player/cutout/wrong-sport.png',
      },
      {
        strPlayer: 'Erling Haaland',
        strSport: 'Soccer',
        strTeam: 'Borussia Dortmund',
        strThumb: 'https://r2.thesportsdb.com/images/media/player/thumb/old-team.jpg',
      },
      {
        strPlayer: 'Erling Haaland',
        strSport: 'Soccer',
        strTeam: 'Manchester City',
        strCutout: 'https://r2.thesportsdb.com/images/media/player/cutout/haaland.png',
        strThumb: 'https://r2.thesportsdb.com/images/media/player/thumb/haaland.jpg',
      },
    ],
    'Erling Haaland',
    'Haaland',
    'Man City',
  );
  assert.equal(best, 'https://r2.thesportsdb.com/images/media/player/cutout/haaland.png');

  // Unrelated player name should be rejected
  assert.equal(
    selectBestSportsDbImageUrl(
      [
        {
          strPlayer: 'Different Player',
          strSport: 'Soccer',
          strTeam: 'Freiburg',
          strCutout: 'https://r2.thesportsdb.com/images/media/player/cutout/wrong.png',
        },
      ],
      'Johan Manzambi',
      'Manzambi',
      'Freiburg',
    ),
    null,
  );
});

test('isFootballWikipediaPage and extractWikipediaThumbnailUrl filter out non-football articles', () => {
  assert.equal(
    isFootballWikipediaPage(
      {
        title: 'Johan Manzambi',
        extract: 'Johan Manzambi is a Swiss professional footballer who plays as a midfielder for SC Freiburg.',
      },
      'Johan Manzambi',
      'Manzambi',
      'Freiburg',
    ),
    true,
  );

  assert.equal(
    isFootballWikipediaPage(
      {
        title: 'Manzambi (film)',
        extract: 'Manzambi is a 1998 documentary film directed in Kinshasa.',
      },
      'Johan Manzambi',
      'Manzambi',
      'Freiburg',
    ),
    false,
  );

  assert.equal(
    extractWikipediaThumbnailUrl(
      {
        query: {
          pages: {
            '1': {
              index: 0,
              title: 'Manzambi (village)',
              extract: 'Manzambi is a village in Central Africa.',
              thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/commons/village.jpg' },
            },
            '2': {
              index: 1,
              title: 'Johan Manzambi',
              extract: 'Johan Manzambi is a professional footballer who plays for SC Freiburg.',
              thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/commons/manzambi.jpg' },
            },
          },
        },
      },
      'Johan Manzambi',
      'Manzambi',
      'Freiburg',
    ),
    'https://upload.wikimedia.org/wikipedia/commons/manzambi.jpg',
  );
});

test('fetchPlayerPhotoAsset tries PL alternate paths -> TheSportsDB -> Wikipedia -> 404 and skips remove.bg on PL CDN', async () => {
  // 1. PL alternate path succeeds and NEVER calls remove.bg even if key is set
  let removeBgCalled = false;
  const plUrlsAttempted: string[] = [];
  const plRes = await fetchPlayerPhotoAsset(
    { code: '97032', removeBgApiKey: 'test-remove-bg-key' },
    null,
    async (url) => {
      plUrlsAttempted.push(url);
      if (url.includes('api.remove.bg')) {
        removeBgCalled = true;
      }
      if (url.includes('/premierleague25/')) {
        return { ok: false, status: 403 };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'image/png' },
        arrayBuffer: async () => PNG_HEADER.buffer,
      };
    },
  );
  assert.equal(plUrlsAttempted.length, 2);
  assert.equal(removeBgCalled, false);
  assert.equal(plRes.ok, true);
  if (plRes.ok && 'source' in plRes) {
    assert.equal(plRes.source, 'premierleague');
    assert.equal(plRes.cacheControl, PLAYER_PHOTO_CACHE_CONTROL);
  }

  // 2. PL fails -> TheSportsDB succeeds and runs remove.bg when REMOVE_BG_API_KEY is configured
  let sawRemoveBgKey = '';
  const sportsDbRes = await fetchPlayerPhotoAsset(
    {
      code: '999999',
      name: 'Johan Manzambi',
      webName: 'Manzambi',
      team: 'Freiburg',
      removeBgApiKey: 'secret-bg-key',
    },
    null,
    async (url, init) => {
      if (url.includes('thesportsdb.com/api/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            player: [
              {
                strPlayer: 'Johan Manzambi',
                strSport: 'Soccer',
                strTeam: 'SC Freiburg',
                strThumb: 'https://r2.thesportsdb.com/images/media/player/thumb/manzambi.png',
              },
            ],
          }),
        };
      }
      if (url === 'https://r2.thesportsdb.com/images/media/player/thumb/manzambi.png') {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'image/png' },
          arrayBuffer: async () => PNG_HEADER.buffer,
        };
      }
      if (url === 'https://api.remove.bg/v1.0/removebg') {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        sawRemoveBgKey = headers['X-Api-Key'] ?? '';
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'image/png' },
          arrayBuffer: async () => ALT_PNG_HEADER.buffer,
        };
      }
      return { ok: false, status: 404 };
    },
  );
  assert.equal(sawRemoveBgKey, 'secret-bg-key');
  assert.equal(sportsDbRes.ok, true);
  if (sportsDbRes.ok && 'source' in sportsDbRes) {
    assert.equal(sportsDbRes.source, 'thesportsdb');
    assert.equal(sportsDbRes.bgRemoved, true);
    assert.equal(sportsDbRes.cacheControl, PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL);
    assert.equal(sportsDbRes.base64Body, Buffer.from(ALT_PNG_HEADER).toString('base64'));
  }

  // 3. PL & TheSportsDB fail -> Wikipedia succeeds and degrades gracefully when remove.bg rate-limits (429)
  const wikiRes = await fetchPlayerPhotoAsset(
    {
      code: '999999',
      name: 'Academy Prospect',
      webName: 'Prospect',
      team: 'Chelsea',
      removeBgApiKey: 'secret-bg-key',
    },
    null,
    async (url) => {
      if (url.includes('thesportsdb.com/api/')) {
        return { ok: true, status: 200, json: async () => ({ player: null }) };
      }
      if (url.includes('en.wikipedia.org/w/api.php')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            query: {
              pages: {
                '99': {
                  title: 'Academy Prospect',
                  extract: 'Academy Prospect is an English footballer who plays for Chelsea.',
                  thumbnail: {
                    source: 'https://upload.wikimedia.org/wikipedia/commons/prospect.png',
                  },
                },
              },
            },
          }),
        };
      }
      if (url === 'https://upload.wikimedia.org/wikipedia/commons/prospect.png') {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'image/png' },
          arrayBuffer: async () => PNG_HEADER.buffer,
        };
      }
      if (url === 'https://api.remove.bg/v1.0/removebg') {
        return { ok: false, status: 429 };
      }
      return { ok: false, status: 403 };
    },
  );
  assert.equal(wikiRes.ok, true);
  if (wikiRes.ok && 'source' in wikiRes) {
    assert.equal(wikiRes.source, 'wikipedia');
    assert.equal(wikiRes.bgRemoved, false);
    assert.equal(wikiRes.base64Body, Buffer.from(PNG_HEADER).toString('base64'));
    assert.equal(wikiRes.cacheControl, PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL);
  }

  // 4. All sources fail -> 404
  const missing = await fetchPlayerPhotoAsset(
    { code: '9999999', name: 'Unknown Player' },
    null,
    async () => ({ ok: false, status: 404 }),
  );
  assert.equal(missing.ok, false);
  assert.equal(missing.statusCode, 404);
});

test('removeBackgroundIfConfigured skips cleanly when key is omitted', async () => {
  let called = false;
  const result = await removeBackgroundIfConfigured(
    {
      ok: true,
      statusCode: 200,
      contentType: 'image/png',
      bytes: PNG_HEADER,
      base64Body: Buffer.from(PNG_HEADER).toString('base64'),
    },
    '',
    async () => {
      called = true;
      return { ok: false, status: 500 };
    },
  );
  assert.equal(called, false);
  assert.equal(result.bgRemoved, false);
  assert.equal(result.base64Body, Buffer.from(PNG_HEADER).toString('base64'));
});

test('getPlayerPhotoWithCache caches valid portraits with 7-day Cache-Control and handler rejects bad input with 400', async () => {
  resetPlayerPhotoCacheForTests();
  let calls = 0;

  const mockFetch = async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => PNG_HEADER.buffer,
    };
  };

  const first = await getPlayerPhotoWithCache({ code: '223094', name: 'Erling Haaland' }, null, 1_000_000, mockFetch);
  const second = await getPlayerPhotoWithCache({ code: '223094', name: 'Erling Haaland' }, null, 1_010_000, mockFetch);

  assert.equal(calls, 1);
  assert.equal(first.cacheState, 'MISS');
  assert.equal(second.cacheState, 'HIT');
  assert.equal(PLAYER_PHOTO_CACHE_CONTROL, 'public, max-age=604800, s-maxage=604800');
  assert.equal(PLAYER_PHOTO_EXTERNAL_CACHE_CONTROL, 'public, max-age=2592000, s-maxage=2592000');

  const badRes = await handler({ queryStringParameters: { code: 'bad-id' } });
  assert.equal(badRes.statusCode, 400);
});
