export const JOB_PHOTOS_BUCKET = 'job-photos' as const;
export const SIGNED_URL_TTL_SECONDS = 3600;
export const SIGNED_URL_REFRESH_BUFFER_MS = 180_000; // Refresh 3 minutes before expiry
export const MAX_JOB_PHOTO_BYTES = 3 * 1024 * 1024; // 3 MB strict bucket limit
export const MAX_RAW_INPUT_PHOTO_BYTES = 25 * 1024 * 1024; // Guard against OOM on huge files
export const MAX_COMPRESSED_IMAGE_DIMENSION = 1600;
export const JPEG_COMPRESSION_QUALITY = 0.82;

export type AllowedPhotoExtension = 'jpg' | 'png' | 'webp';
export type AllowedPhotoMime = 'image/jpeg' | 'image/png' | 'image/webp';

const SAFE_SEGMENT_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function normalizePhotoExtension(mimeOrExt: string): AllowedPhotoExtension | null {
  const clean = mimeOrExt.trim().toLowerCase();
  if (clean === 'image/jpeg' || clean === 'jpg' || clean === '.jpg' || clean === 'jpeg' || clean === '.jpeg') {
    return 'jpg';
  }
  if (clean === 'image/png' || clean === 'png' || clean === '.png') {
    return 'png';
  }
  if (clean === 'image/webp' || clean === 'webp' || clean === '.webp') {
    return 'webp';
  }
  return null;
}

export function extToPhotoMime(ext: AllowedPhotoExtension): AllowedPhotoMime {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Generates a unique storage object key strictly formatted as:
 *   `${shopId}/${jobId}/${uuid}.${ext}`
 * so Supabase Storage RLS policies checking `(storage.foldername(name))[1] = shopId` succeed.
 */
export function buildJobPhotoStoragePath(
  shopId: string,
  jobId: string,
  extOrMime: string,
  uuidOverride?: string,
): { ok: true; path: string; ext: AllowedPhotoExtension } | { ok: false; error: string } {
  const cleanShopId = typeof shopId === 'string' ? shopId.trim() : '';
  const cleanJobId = typeof jobId === 'string' ? jobId.trim() : '';
  if (!SAFE_SEGMENT_RE.test(cleanShopId) || !SAFE_SEGMENT_RE.test(cleanJobId)) {
    return { ok: false, error: 'Invalid shop ya job ID for photo upload.' };
  }

  const ext = normalizePhotoExtension(extOrMime);
  if (!ext) {
    return { ok: false, error: 'Sirf JPG, PNG, ya WEBP photo hi allow hai.' };
  }

  const uuid =
    typeof uuidOverride === 'string' && uuidOverride.trim()
      ? uuidOverride.trim()
      : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : '';

  if (!uuid || uuid.includes('/') || uuid.includes('..')) {
    return { ok: false, error: 'Secure random filename generate nahi ho paya.' };
  }

  return {
    ok: true,
    path: `${cleanShopId}/${cleanJobId}/${uuid}.${ext}`,
    ext,
  };
}

/**
 * Normalizes a stored `jobs.photo_path` value into `{ bucket, objectPath }`.
 * Handles relative paths (`shopId/jobId/uuid.jpg` or `job-photos/shopId/jobId/uuid.jpg`)
 * as well as legacy full Storage URLs (`/storage/v1/object/.../job-photos/...`).
 * Ignores inline `data:image/*` values and invalid/traversal paths.
 */
export function extractJobPhotosStorageTarget(
  rawPhotoPath: string | null | undefined,
): { bucket: string; objectPath: string } | null {
  if (!rawPhotoPath || typeof rawPhotoPath !== 'string') return null;
  const trimmed = rawPhotoPath.trim();
  if (!trimmed || /^data:image\//i.test(trimmed)) return null;

  const urlMatch = trimmed.match(
    /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i,
  );
  if (urlMatch) {
    try {
      const bucket = decodeURIComponent(urlMatch[1]).trim();
      const objectPath = decodeURIComponent(urlMatch[2]).replace(/^\/+/, '').trim();
      if (!bucket || !objectPath || objectPath.includes('..')) return null;
      return { bucket, objectPath };
    } catch {
      return null;
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  let objectPath = trimmed.replace(/^\/+/, '');
  if (objectPath.startsWith(`${JOB_PHOTOS_BUCKET}/`)) {
    objectPath = objectPath.slice(JOB_PHOTOS_BUCKET.length + 1);
  }
  if (!objectPath || objectPath.includes('..') || objectPath.includes('?')) {
    return null;
  }

  return {
    bucket: JOB_PHOTOS_BUCKET,
    objectPath,
  };
}

export function normalizeStoredPhotoPath(rawPhotoPath: unknown): string | null {
  if (typeof rawPhotoPath !== 'string') return null;
  const trimmed = rawPhotoPath.trim();
  if (!trimmed || /^data:image\//i.test(trimmed)) return null;
  return trimmed;
}

interface CachedSignedUrlEntry {
  url: string;
  expiresAtMs: number;
}

/**
 * In-memory signed URL cache keyed by normalized object path.
 * Never persisted to localStorage/DB; avoids repeating Storage API calls until near expiry.
 */
export class SignedPhotoUrlCache {
  private readonly entries = new Map<string, CachedSignedUrlEntry>();
  private readonly refreshBufferMs: number;

  constructor(refreshBufferMs = SIGNED_URL_REFRESH_BUFFER_MS) {
    this.refreshBufferMs = Math.max(0, refreshBufferMs);
  }

  private normalizeKey(rawPath: string): string | null {
    const target = extractJobPhotosStorageTarget(rawPath);
    if (!target) return null;
    return `${target.bucket}:${target.objectPath}`;
  }

  get(rawPath: string, nowMs = Date.now()): string | null {
    const key = this.normalizeKey(rawPath);
    if (!key) return null;
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs - nowMs <= this.refreshBufferMs) {
      this.entries.delete(key);
      return null;
    }
    return entry.url;
  }

  set(
    rawPath: string,
    signedUrl: string,
    ttlSeconds = SIGNED_URL_TTL_SECONDS,
    nowMs = Date.now(),
  ): void {
    const key = this.normalizeKey(rawPath);
    const cleanUrl = typeof signedUrl === 'string' ? signedUrl.trim() : '';
    if (!key || !cleanUrl || ttlSeconds <= 0) return;
    this.entries.set(key, {
      url: cleanUrl,
      expiresAtMs: nowMs + ttlSeconds * 1000,
    });
  }

  invalidate(rawPath: string | null | undefined): void {
    if (!rawPath) return;
    const key = this.normalizeKey(rawPath);
    if (key) {
      this.entries.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }
}

export const signedPhotoUrlCache = new SignedPhotoUrlCache();
