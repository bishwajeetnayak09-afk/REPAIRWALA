import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShopLogoStoragePath,
  extractShopLogoStoragePath,
  normalizeLogoExtension,
  normalizeStoredLogoPath,
  SHOP_LOGOS_BUCKET,
} from './shopLogo';

test('buildShopLogoStoragePath builds shopId/uuid.ext and rejects SVG or traversal', () => {
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  const pngRes = buildShopLogoStoragePath('shop-1', 'image/png', uuid);
  assert.equal(pngRes.ok, true);
  if (pngRes.ok) {
    assert.equal(pngRes.path, `shop-1/${uuid}.png`);
    assert.equal(pngRes.ext, 'png');
    assert.equal(pngRes.path.split('/').length, 2);
    assert.equal(pngRes.path.split('/')[0], 'shop-1');
  }

  const webpRes = buildShopLogoStoragePath('shop_abc', '.webp', uuid);
  assert.equal(webpRes.ok, true);
  if (webpRes.ok) {
    assert.equal(webpRes.path, `shop_abc/${uuid}.webp`);
  }

  assert.equal(buildShopLogoStoragePath('shop-1', 'image/svg+xml', uuid).ok, false);
  assert.equal(buildShopLogoStoragePath('shop-1', '.svg', uuid).ok, false);
  assert.equal(buildShopLogoStoragePath('../bad', 'png', uuid).ok, false);
  assert.equal(buildShopLogoStoragePath('shop/sub', 'png', uuid).ok, false);
});

test('extractShopLogoStoragePath normalizes relative and public storage URLs for shop-logos only', () => {
  const rel = '11111111-1111-1111-1111-111111111111/abc.png';
  assert.equal(extractShopLogoStoragePath(rel), rel);
  assert.equal(extractShopLogoStoragePath(`${SHOP_LOGOS_BUCKET}/${rel}`), rel);
  assert.equal(
    extractShopLogoStoragePath(
      `https://proj.supabase.co/storage/v1/object/public/shop-logos/${rel}`,
    ),
    rel,
  );

  // Rejects other buckets, inline data URLs, traversal, and external URLs
  assert.equal(
    extractShopLogoStoragePath(
      `https://proj.supabase.co/storage/v1/object/public/job-photos/${rel}`,
    ),
    null,
  );
  assert.equal(extractShopLogoStoragePath('data:image/png;base64,AAAA'), null);
  assert.equal(extractShopLogoStoragePath('../secret/logo.png'), null);
  assert.equal(extractShopLogoStoragePath('https://evil.example/logo.png'), null);
  assert.equal(extractShopLogoStoragePath(null), null);
});

test('normalizeLogoExtension & normalizeStoredLogoPath validate allowed formats', () => {
  assert.equal(normalizeLogoExtension('image/png'), 'png');
  assert.equal(normalizeLogoExtension('image/webp'), 'webp');
  assert.equal(normalizeLogoExtension('.JPEG'), 'jpg');
  assert.equal(normalizeLogoExtension('image/svg+xml'), null);

  assert.equal(normalizeStoredLogoPath('shop-1/logo.webp'), 'shop-1/logo.webp');
  assert.equal(normalizeStoredLogoPath('data:image/svg+xml;base64,AAAA'), null);
  assert.equal(normalizeStoredLogoPath('   '), null);
});
