import {
  extToPhotoMime,
  JPEG_COMPRESSION_QUALITY,
  MAX_COMPRESSED_IMAGE_DIMENSION,
  MAX_JOB_PHOTO_BYTES,
  MAX_RAW_INPUT_PHOTO_BYTES,
  normalizePhotoExtension,
  type AllowedPhotoExtension,
  type AllowedPhotoMime,
} from './photo';
import { validateUploadMetadata, verifyImageMagicBytes } from './security';

export interface PreparedJobPhoto {
  blob: Blob;
  contentType: AllowedPhotoMime;
  ext: AllowedPhotoExtension;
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
  // Prefer createImageBitmap with EXIF orientation support when available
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

async function compressFileToJpeg(file: File): Promise<Blob> {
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
      MAX_COMPRESSED_IMAGE_DIMENSION,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable');
    }

    // Fill white background before JPEG export so transparent PNG/WEBP regions don't turn black
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(decoded.source, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), 'image/jpeg', JPEG_COMPRESSION_QUALITY);
    });
    if (!blob || blob.size <= 0) {
      throw new Error('Canvas compression returned empty blob');
    }
    return blob;
  } finally {
    decoded.cleanup();
  }
}

/**
 * Validates file type/extension/magic-bytes, compresses/resizes to max 1600px JPEG ~0.82
 * (respecting EXIF orientation), and enforces the strict < 3 MB bucket size limit.
 * If compression fails, allows original ONLY when original size < 3 MB.
 */
export async function prepareJobPhotoForUpload(
  file: File,
): Promise<{ ok: true; photo: PreparedJobPhoto } | { ok: false; error: string }> {
  // 1. Validate filename safety (dangerous/double extensions) & MIME type
  const metaCheck = validateUploadMetadata({
    name: file.name,
    type: file.type,
    size: Math.min(file.size, MAX_JOB_PHOTO_BYTES), // Defer strict 3MB check until after compression attempt
  });
  if (!metaCheck.ok) {
    // Re-check specifically if size <= 0 or > MAX_RAW_INPUT_PHOTO_BYTES vs invalid type/ext
    const parts = file.name.trim().toLowerCase().split('.');
    const ext = parts.length >= 2 ? `.${parts[parts.length - 1]}` : '';
    if (!IMAGE_EXT_ALLOWED.has(ext) || !IMAGE_MIME_ALLOWED.has(file.type)) {
      return metaCheck;
    }
    if (file.size <= 0) {
      return { ok: false, error: 'Selected photo empty hai. Sahi photo chunein.' };
    }
    return metaCheck;
  }

  if (file.size <= 0) {
    return { ok: false, error: 'Selected photo empty hai. Sahi photo chunein.' };
  }
  if (file.size > MAX_RAW_INPUT_PHOTO_BYTES) {
    return {
      ok: false,
      error: 'Photo file bahut badi hai (max 25 MB input). Chhoti photo select karein.',
    };
  }

  // 2. Verify true binary magic bytes so spoofed scripts/HTML/SVG are rejected
  const headerBuf = await file.slice(0, 16).arrayBuffer();
  const bytes = new Uint8Array(headerBuf);
  if (!verifyImageMagicBytes(bytes, file.type)) {
    return {
      ok: false,
      error: 'Security check failed: File content valid JPG, PNG, ya WEBP image nahi hai.',
    };
  }

  const originalExt = normalizePhotoExtension(file.type);
  if (!originalExt) {
    return { ok: false, error: 'Sirf JPG, PNG, ya WEBP photo hi allow hai.' };
  }

  // 3. Compress/resize client-side to max 1600px JPEG ~0.82
  try {
    const compressedBlob = await compressFileToJpeg(file);
    if (compressedBlob.size < MAX_JOB_PHOTO_BYTES) {
      return {
        ok: true,
        photo: {
          blob: compressedBlob,
          contentType: 'image/jpeg',
          ext: 'jpg',
          compressed: true,
          originalSize: file.size,
          finalSize: compressedBlob.size,
        },
      };
    }

    // Even compressed exceeded 3 MB: if original somehow happened to be smaller & < 3 MB, use original
    if (file.size < compressedBlob.size && file.size < MAX_JOB_PHOTO_BYTES) {
      return {
        ok: true,
        photo: {
          blob: file,
          contentType: extToPhotoMime(originalExt),
          ext: originalExt,
          compressed: false,
          originalSize: file.size,
          finalSize: file.size,
        },
      };
    }

    return {
      ok: false,
      error: 'Photo size compress hone ke baad bhi 3 MB se zyada hai. Chhoti photo select karein.',
    };
  } catch {
    // 4. Compression failed -> upload original ONLY if strictly < 3 MB
    if (file.size < MAX_JOB_PHOTO_BYTES) {
      return {
        ok: true,
        photo: {
          blob: file,
          contentType: extToPhotoMime(originalExt),
          ext: originalExt,
          compressed: false,
          originalSize: file.size,
          finalSize: file.size,
        },
      };
    }

    return {
      ok: false,
      error: 'Photo compress nahi ho paya aur original size 3 MB se zyada hai. Chhoti JPG/PNG/WEBP photo chunein.',
    };
  }
}
