import { compressImage } from './imageCompression';

/**
 * Shrink a camera photo before it is stored.
 *
 * Receipts and photos added from a job's bottom bar used to be stored exactly
 * as the phone took them (3–15 MB), and every list then downloaded that file
 * to draw a 40px thumbnail. The job and lead camera pages already shrink to
 * 1920px; this gives the other upload paths the same treatment.
 *
 * Rules, each one deliberate:
 * - Only camera formats (JPEG, HEIC/HEIF, WebP). A PNG is usually a screenshot
 *   with small text, and may have transparency: it is stored as it is.
 * - Never worse than the original: if the result is not smaller, or anything
 *   goes wrong (a format this browser cannot open, a canvas failure, a decode
 *   that never finishes), the original is returned. A photo must never fail
 *   to save because it could not be shrunk.
 * - The full-size original is not kept.
 *
 * Read anything you need from the photo's metadata (capture time) BEFORE
 * calling this: re-encoding drops it.
 */

export const PHOTO_MAX_EDGE = 1920;
const PHOTO_QUALITY = 0.85;
/** Below this the photo is already small enough to store as it is. */
const SMALL_ENOUGH_KB = 500;
const SHRINK_TIMEOUT_MS = 15_000;

const SHRINKABLE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/heic', 'image/heif', 'image/webp']);

export function isShrinkablePhoto(type: string | null | undefined): boolean {
  return SHRINKABLE_TYPES.has((type ?? '').toLowerCase());
}

/** "IMG_1234.HEIC" -> "IMG_1234.jpg". A name with no extension gets one. */
export function jpgFileName(name: string): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return 'photo.jpg';
  const dot = trimmed.lastIndexOf('.');
  const base = dot > 0 ? trimmed.slice(0, dot) : trimmed;
  return `${base}.jpg`;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Shrinking the photo took too long')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** A File in, a File out: the shrunk JPEG, or the same File when it is kept. */
export async function shrinkPhotoFile(file: File): Promise<File> {
  if (!isShrinkablePhoto(file.type)) return file;
  try {
    const shrunk = await withTimeout(
      compressImage(file, {
        maxWidth: PHOTO_MAX_EDGE,
        maxHeight: PHOTO_MAX_EDGE,
        quality: PHOTO_QUALITY,
        targetSizeKB: SMALL_ENOUGH_KB,
      }),
      SHRINK_TIMEOUT_MS,
    );
    if (shrunk === file || shrunk.size >= file.size) return file;
    return new File([shrunk], jpgFileName(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    });
  } catch (error) {
    console.warn('Photo stored at full size (it could not be shrunk):', error);
    return file;
  }
}

/** The same for a Blob (a photo held as a data URL and turned back into bytes). */
export async function shrinkPhotoBlob(blob: Blob): Promise<Blob> {
  if (!isShrinkablePhoto(blob.type)) return blob;
  const asFile = new File([blob], 'photo.jpg', { type: blob.type });
  const shrunk = await shrinkPhotoFile(asFile);
  return shrunk === asFile ? blob : shrunk;
}
