export const SHOP_LOGOS_BUCKET = 'shop-logos' as const;
export const MAX_SHOP_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB strict bucket limit
export const MAX_RAW_INPUT_LOGO_BYTES = 25 * 1024 * 1024; // Guard against OOM on huge files
export const MAX_LOGO_DIMENSION = 512;

export type AllowedLogoExtension = 'jpg' | 'png' | 'webp';
export type AllowedLogoMime = 'image/jpeg' | 'image/png' | 'image/webp';

const SAFE_SEGMENT_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function normalizeLogoExtension(mimeOrExt: string): AllowedLogoExtension | null {
  const clean = mimeOrExt.trim().toLowerCase();
  if (
    clean === 'image/jpeg' ||
    clean === 'jpg' ||
    clean === '.jpg' ||
    clean === 'jpeg' ||
    clean === '.jpeg'
  ) {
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

export function extToLogoMime(ext: AllowedLogoExtension): AllowedLogoMime {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Generates a unique storage object key strictly formatted as:
 *   `${shopId}/${uuid}.${ext}`
 * so Supabase Storage RLS policies checking `(storage.foldername(name))[1] = shopId` succeed.
 */
export function buildShopLogoStoragePath(
  shopId: string,
  extOrMime: string,
  uuidOverride?: string,
): { ok: true; path: string; ext: AllowedLogoExtension } | { ok: false; error: string } {
  const cleanShopId = typeof shopId === 'string' ? shopId.trim() : '';
  if (!SAFE_SEGMENT_RE.test(cleanShopId)) {
    return { ok: false, error: 'Invalid shop ID for logo upload.' };
  }

  const ext = normalizeLogoExtension(extOrMime);
  if (!ext) {
    return { ok: false, error: 'Sirf JPG, PNG, ya WEBP logo hi allow hai (SVG allowed nahi).' };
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
    path: `${cleanShopId}/${uuid}.${ext}`,
    ext,
  };
}

export function normalizeStoredLogoPath(rawLogoPath: unknown): string | null {
  if (typeof rawLogoPath !== 'string') return null;
  const trimmed = rawLogoPath.trim();
  if (!trimmed || /^data:image\//i.test(trimmed)) return null;
  return trimmed;
}

/**
 * Extracts the object path within bucket `'shop-logos'` from a stored `shops.logo_path`.
 * Handles relative paths (`shopId/uuid.png` or `shop-logos/shopId/uuid.png`)
 * and full public Supabase Storage URLs. Rejects `data:image/*` and traversal paths.
 */
export function extractShopLogoStoragePath(rawLogoPath: string | null | undefined): string | null {
  if (!rawLogoPath || typeof rawLogoPath !== 'string') return null;
  const trimmed = rawLogoPath.trim();
  if (!trimmed || /^data:image\//i.test(trimmed)) return null;

  const urlMatch = trimmed.match(
    /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i,
  );
  if (urlMatch) {
    try {
      const bucket = decodeURIComponent(urlMatch[1]).trim();
      const objectPath = decodeURIComponent(urlMatch[2]).replace(/^\/+/, '').trim();
      if (bucket !== SHOP_LOGOS_BUCKET || !objectPath || objectPath.includes('..')) {
        return null;
      }
      return objectPath;
    } catch {
      return null;
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  let objectPath = trimmed.replace(/^\/+/, '');
  if (objectPath.startsWith(`${SHOP_LOGOS_BUCKET}/`)) {
    objectPath = objectPath.slice(SHOP_LOGOS_BUCKET.length + 1);
  }
  if (!objectPath || objectPath.includes('..') || objectPath.includes('?')) {
    return null;
  }

  return objectPath;
}
