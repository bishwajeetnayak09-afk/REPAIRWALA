import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJobPhotoStoragePath,
  extractJobPhotosStorageTarget,
  JOB_PHOTOS_BUCKET,
  normalizePhotoExtension,
  normalizeStoredPhotoPath,
  SIGNED_URL_TTL_SECONDS,
  SignedPhotoUrlCache,
} from './photo';

test('buildJobPhotoStoragePath builds shopId/jobId/uuid.ext and rejects traversal', () => {
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  const res = buildJobPhotoStoragePath('shop-1', 'job-2', 'image/jpeg', uuid);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.path, `shop-1/job-2/${uuid}.jpg`);
    assert.equal(res.ext, 'jpg');
    assert.equal(res.path.split('/')[0], 'shop-1');
  }

  const pngRes = buildJobPhotoStoragePath('shop_abc', 'job_xyz', '.png', uuid);
  assert.equal(pngRes.ok, true);
  if (pngRes.ok) {
    assert.equal(pngRes.path, `shop_abc/job_xyz/${uuid}.png`);
  }

  assert.equal(buildJobPhotoStoragePath('../bad', 'job-2', 'jpg', uuid).ok, false);
  assert.equal(buildJobPhotoStoragePath('shop/sub', 'job-2', 'jpg', uuid).ok, false);
  assert.equal(buildJobPhotoStoragePath('shop-1', 'job-2', 'image/svg+xml', uuid).ok, false);
});

test('extractJobPhotosStorageTarget always resolves shopId/jobId/file against job-photos bucket', () => {
  const rel = '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/abc.jpg';
  assert.deepEqual(extractJobPhotosStorageTarget(rel), {
    bucket: JOB_PHOTOS_BUCKET,
    objectPath: rel,
  });

  // Also strips redundant leading bucket prefix if ever present
  assert.deepEqual(extractJobPhotosStorageTarget(`job-photos/${rel}`), {
    bucket: JOB_PHOTOS_BUCKET,
    objectPath: rel,
  });

  // Handles legacy full Supabase Storage URLs cleanly
  assert.deepEqual(
    extractJobPhotosStorageTarget(
      `https://proj.supabase.co/storage/v1/object/sign/job-photos/${rel}?token=xyz`,
    ),
    {
      bucket: 'job-photos',
      objectPath: rel,
    },
  );

  // Rejects data URLs, traversal, and arbitrary external HTTP URLs
  assert.equal(extractJobPhotosStorageTarget('data:image/jpeg;base64,/9j/4AAQ'), null);
  assert.equal(extractJobPhotosStorageTarget('../secret/file.jpg'), null);
  assert.equal(extractJobPhotosStorageTarget('https://evil.example/photo.jpg'), null);
  assert.equal(extractJobPhotosStorageTarget(null), null);
});

test('SignedPhotoUrlCache caches by object path, expires before TTL buffer, and invalidates cleanly', () => {
  const cache = new SignedPhotoUrlCache(120_000); // 2 min refresh buffer
  const path = 'shop-1/job-1/photo.jpg';
  const t0 = 1_700_000_000_000;

  assert.equal(cache.get(path, t0), null);

  cache.set(path, 'https://proj.supabase.co/storage/v1/object/sign/job-photos/shop-1/job-1/photo.jpg?token=1', SIGNED_URL_TTL_SECONDS, t0);
  assert.equal(cache.size(), 1);

  // Hit well before expiry (30 min later)
  assert.ok(cache.get(path, t0 + 30 * 60 * 1000)?.includes('token=1'));

  // Within refresh buffer (2 min before 3600s expiry) -> treated as expired miss
  assert.equal(cache.get(path, t0 + (3600 - 110) * 1000), null);
  assert.equal(cache.size(), 0);

  // Re-cache and invalidate explicitly
  cache.set(path, 'https://signed.example/2', 3600, t0);
  assert.equal(cache.get(path, t0 + 1000), 'https://signed.example/2');
  cache.invalidate(path);
  assert.equal(cache.get(path, t0 + 1000), null);
});

test('normalizePhotoExtension & normalizeStoredPhotoPath ignore base64 data URLs', () => {
  assert.equal(normalizePhotoExtension('.JPEG'), 'jpg');
  assert.equal(normalizePhotoExtension('image/webp'), 'webp');
  assert.equal(normalizePhotoExtension('image/gif'), null);

  assert.equal(normalizeStoredPhotoPath('shop-1/job-1/a.jpg'), 'shop-1/job-1/a.jpg');
  assert.equal(normalizeStoredPhotoPath('data:image/png;base64,AAAA'), null);
  assert.equal(normalizeStoredPhotoPath('   '), null);
  assert.equal(normalizeStoredPhotoPath(undefined), null);
});
