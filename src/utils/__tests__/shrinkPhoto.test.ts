import { describe, expect, it } from 'vitest';
import { isShrinkablePhoto, jpgFileName, shrinkPhotoBlob, shrinkPhotoFile } from '../shrinkPhoto';

describe('isShrinkablePhoto', () => {
  it('shrinks camera formats', () => {
    for (const type of ['image/jpeg', 'image/jpg', 'image/heic', 'image/heif', 'image/webp', 'IMAGE/JPEG']) {
      expect(isShrinkablePhoto(type)).toBe(true);
    }
  });

  it('leaves screenshots, animations, documents and unknowns alone', () => {
    for (const type of ['image/png', 'image/gif', 'image/svg+xml', 'application/pdf', 'video/mp4', '', null, undefined]) {
      expect(isShrinkablePhoto(type)).toBe(false);
    }
  });
});

describe('jpgFileName', () => {
  it('swaps the extension', () => {
    expect(jpgFileName('IMG_1234.HEIC')).toBe('IMG_1234.jpg');
    expect(jpgFileName('site photo.final.jpeg')).toBe('site photo.final.jpg');
  });

  it('adds one when there is none', () => {
    expect(jpgFileName('receipt')).toBe('receipt.jpg');
    expect(jpgFileName('.hidden')).toBe('.hidden.jpg');
    expect(jpgFileName('')).toBe('photo.jpg');
  });
});

describe('what is never touched', () => {
  it('returns a PNG file exactly as given', async () => {
    const png = new File([new Uint8Array(900_000)], 'screenshot.png', { type: 'image/png' });
    expect(await shrinkPhotoFile(png)).toBe(png);
  });

  it('returns a PNG blob exactly as given', async () => {
    const png = new Blob([new Uint8Array(900_000)], { type: 'image/png' });
    expect(await shrinkPhotoBlob(png)).toBe(png);
  });

  it('returns a small JPEG exactly as given', async () => {
    const small = new File([new Uint8Array(40_000)], 'small.jpg', { type: 'image/jpeg' });
    expect(await shrinkPhotoFile(small)).toBe(small);
  });

  it('keeps the original when the photo cannot be opened', async () => {
    // Not a real image: the decode fails (or, with no canvas at all, throws).
    const broken = new File([new Uint8Array(900_000)], 'broken.jpg', { type: 'image/jpeg' });
    expect(await shrinkPhotoFile(broken)).toBe(broken);
  }, 20_000);
});
