import {
  extToLogoMime,
  MAX_LOGO_DIMENSION,
  MAX_RAW_INPUT_LOGO_BYTES,
  MAX_SHOP_LOGO_BYTES,
  normalizeLogoExtension,
  type AllowedLogoExtension,
  type AllowedLogoMime,
} from './shopLogo';
import { MAX_UPLOAD_BYTES, validateUploadMetadata, verifyImageMagicBytes } from './security';

export interface PreparedShopLogo {
  blob: Blob;
  contentType: AllowedLogoMime;
  ext: AllowedLogoExtension;
  compressed: boolean;
  originalSize: number;
  finalSize: number;
}

const IMAGE_MIME_ALLOWED = new Set<string>(['image/jpeg', 'image/png', 'image/webp']);
const IMAGE_EXT_ALLOWED = new Set<string>(['.jpg', '.jpeg', '.png', '.webp']);

function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    throw new Error('Invalid image dimensions');
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width, height };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decodeWithImageBitmap(
  file: File,
): Promise<{ source: ImageBitmap; width: number; height: number; cleanup: () => void }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  return {
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    cleanup: () => {
      try {
        bitmap.close();
      } catch {
        // Ignore close errors
      }
    },
  };
}

async function decodeWithHtmlImage(
  file: File,
): Promise<{ source: HTMLImageElement; width: number; height: number; cleanup: () => void }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: AllowedLogoMime,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((out) => resolve(out), mimeType, quality);
  });
}

async function renderResizedLogo(
  file: File,
  sourceExt: AllowedLogoExtension,
): Promise<{ blob: Blob; contentType: AllowedLogoMime; ext: AllowedLogoExtension }> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas unavailable outside browser');
  }

  const decoded =
    typeof createImageBitmap === 'function'
      ? await decodeWithImageBitmap(file).catch(() => decodeWithHtmlImage(file))
      : await decodeWithHtmlImage(file);

  try {
    const { width, height } = computeScaledDimensions(
      decoded.width,
      decoded.height,
      MAX_LOGO_DIMENSION,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable');
    }

    if (sourceExt === 'jpg') {
      // JPEG has no alpha channel; fill clean white only for JPEG inputs
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    } else {
      // Preserve alpha transparency for PNG and WebP logos
      ctx.clearRect(0, 0, width, height);
    }
    ctx.drawImage(decoded.source, 0, 0, width, height);

    if (sourceExt === 'png') {
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      if (pngBlob && pngBlob.size > 0 && pngBlob.size < MAX_SHOP_LOGO_BYTES) {
        return { blob: pngBlob, contentType: 'image/png', ext: 'png' };
      }
      // If resized PNG is still >= 2 MB, retry as lossless/lossy WebP (preserving transparency)
      for (const quality of [0.9, 0.8, 0.7, 0.55]) {
        const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
        if (webpBlob && webpBlob.size > 0 && webpBlob.size < MAX_SHOP_LOGO_BYTES) {
          return { blob: webpBlob, contentType: 'image/webp', ext: 'webp' };
        }
      }
      if (pngBlob && pngBlob.size > 0) {
        return { blob: pngBlob, contentType: 'image/png', ext: 'png' };
      }
      throw new Error('PNG/WebP export failed');
    }

    if (sourceExt === 'webp') {
      for (const quality of [0.9, 0.82, 0.7, 0.55]) {
        const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
        if (webpBlob && webpBlob.size > 0 && webpBlob.size < MAX_SHOP_LOGO_BYTES) {
          return { blob: webpBlob, contentType: 'image/webp', ext: 'webp' };
        }
      }
      const fallbackWebp = await canvasToBlob(canvas, 'image/webp', 0.5);
      if (fallbackWebp && fallbackWebp.size > 0) {
        return { blob: fallbackWebp, contentType: 'image/webp', ext: 'webp' };
      }
      throw new Error('WebP export failed');
    }

    // JPEG source
    for (const quality of [0.88, 0.8, 0.68]) {
      const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
      if (jpgBlob && jpgBlob.size > 0 && jpgBlob.size < MAX_SHOP_LOGO_BYTES) {
        return { blob: jpgBlob, contentType: 'image/jpeg', ext: 'jpg' };
      }
    }
    const fallbackJpg = await canvasToBlob(canvas, 'image/jpeg', 0.6);
    if (fallbackJpg && fallbackJpg.size > 0) {
      return { blob: fallbackJpg, contentType: 'image/jpeg', ext: 'jpg' };
    }
    throw new Error('JPEG export failed');
  } finally {
    decoded.cleanup();
  }
}

/**
 * Validates type (JPEG/PNG/WEBP only — SVG explicitly blocked) via extension, MIME & magic bytes.
 * Resizes to max 512px on the longest side respecting EXIF orientation and preserving transparency.
 * Enforces strict < 2 MB limit for bucket `shop-logos`.
 */
export async function prepareShopLogoForUpload(
  file: File,
): Promise<{ ok: true; logo: PreparedShopLogo } | { ok: false; error: string }> {
  const lowerName = file.name.trim().toLowerCase();
  if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    return {
      ok: false,
      error: 'SVG file allow nahi hai. Sirf JPG, PNG, ya WEBP logo upload kar sakte hain.',
    };
  }

  const metaCheck = validateUploadMetadata({
    name: file.name,
    type: file.type,
    size: Math.min(Math.max(file.size, 1), MAX_UPLOAD_BYTES),
  });
  if (!metaCheck.ok) {
    const parts = lowerName.split('.');
    const ext = parts.length >= 2 ? `.${parts[parts.length - 1]}` : '';
    if (!IMAGE_EXT_ALLOWED.has(ext) || !IMAGE_MIME_ALLOWED.has(file.type)) {
      return metaCheck;
    }
  }

  if (file.size <= 0) {
    return { ok: false, error: 'Selected logo file empty hai. Sahi image chunein.' };
  }
  if (file.size > MAX_RAW_INPUT_LOGO_BYTES) {
    return {
      ok: false,
      error: 'Logo file bahut badi hai (max 25 MB input). Chhoti file select karein.',
    };
  }

  const headerBuf = await file.slice(0, 16).arrayBuffer();
  const bytes = new Uint8Array(headerBuf);
  if (!verifyImageMagicBytes(bytes, file.type)) {
    return {
      ok: false,
      error: 'Security check failed: File content valid JPG, PNG, ya WEBP image nahi hai.',
    };
  }

  const sourceExt = normalizeLogoExtension(file.type);
  if (!sourceExt) {
    return {
      ok: false,
      error: 'Sirf JPG, PNG, ya WEBP logo hi allow hai.',
    };
  }

  try {
    const rendered = await renderResizedLogo(file, sourceExt);
    if (rendered.blob.size < MAX_SHOP_LOGO_BYTES) {
      return {
        ok: true,
        logo: {
          blob: rendered.blob,
          contentType: rendered.contentType,
          ext: rendered.ext,
          compressed: true,
          originalSize: file.size,
          finalSize: rendered.blob.size,
        },
      };
    }

    if (file.size < rendered.blob.size && file.size < MAX_SHOP_LOGO_BYTES) {
      return {
        ok: true,
        logo: {
          blob: file,
          contentType: extToLogoMime(sourceExt),
          ext: sourceExt,
          compressed: false,
          originalSize: file.size,
          finalSize: file.size,
        },
      };
    }

    return {
      ok: false,
      error: 'Logo 2 MB se chhota hona chahiye (resize aur WebP try karne ke baad bhi limit se zyada hai).',
    };
  } catch {
    if (file.size < MAX_SHOP_LOGO_BYTES) {
      return {
        ok: true,
        logo: {
          blob: file,
          contentType: extToLogoMime(sourceExt),
          ext: sourceExt,
          compressed: false,
          originalSize: file.size,
          finalSize: file.size,
        },
      };
    }

    return {
      ok: false,
      error: 'Logo resize nahi ho paya aur file size 2 MB se zyada hai. Chhota PNG/WEBP/JPG logo chunein.',
    };
  }
}
