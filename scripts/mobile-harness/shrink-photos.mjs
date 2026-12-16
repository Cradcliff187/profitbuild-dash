/**
 * Receipt photos and photos from a job's bottom bar are stored at 1920px, not
 * as the phone's full-size original (MOBILE_USABILITY_PLAN decision D7).
 *
 *   node scripts/mobile-harness/shrink-photos.mjs
 *
 * A 4000x3000 camera-style JPEG (with a capture time in its metadata) is fed to
 * the file input, the way a phone hands over a photo.
 *  - Add Receipt (field worker, phone): what is uploaded is at most 1920px on
 *    its long edge and a fraction of the size
 *  - Job bottom bar, Camera (phone): the same, AND the photo's own capture
 *    time is still what gets saved (it is read before the photo is shrunk)
 *  - a PNG screenshot is stored exactly as it is
 *
 * Every request is answered by the fake; nothing is stored anywhere.
 */
import { openApp, fakeDb, USERS, PHONE } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1200) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const kb = (n) => `${Math.round(n / 1024)} KB`;

/** Width and height of the first JPEG found in a buffer (walks the markers). */
function jpegSize(buffer) {
  let i = buffer.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  if (i < 0) return null;
  i += 2;
  while (i + 9 < buffer.length) {
    if (buffer[i] !== 0xff) return null;
    const marker = buffer[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = buffer.readUInt16BE(i + 2);
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb)) {
      return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

/** A minimal metadata block saying the photo was taken 2026-11-02 14:30:00. */
function withCaptureTime(jpeg) {
  const stamp = Buffer.from('2026:11:02 14:30:00\0', 'ascii'); // 20 bytes
  const tiff = Buffer.alloc(64);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(0x2a, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); // IFD0: one entry
  tiff.writeUInt16LE(0x8769, 10); // pointer to the Exif block
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(26, 18);
  tiff.writeUInt32LE(0, 22);
  tiff.writeUInt16LE(1, 26); // Exif block: one entry
  tiff.writeUInt16LE(0x9003, 28); // DateTimeOriginal
  tiff.writeUInt16LE(2, 30);
  tiff.writeUInt32LE(20, 32);
  tiff.writeUInt32LE(44, 36);
  tiff.writeUInt32LE(0, 40);
  stamp.copy(tiff, 44);
  const head = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.alloc(2), Buffer.from('Exif\0\0', 'ascii'), tiff]);
  head.writeUInt16BE(2 + 6 + tiff.length, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, jpeg.subarray(2)]);
}

/** Make a 4000x3000 photo-like JPEG (and a PNG) inside a page, as bytes. */
async function makePhotos(page) {
  const made = await page.evaluate(async () => {
    const small = document.createElement('canvas');
    small.width = 500;
    small.height = 375;
    const sctx = small.getContext('2d');
    const img = sctx.createImageData(500, 375);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = Math.random() * 255;
      img.data[i + 1] = Math.random() * 255;
      img.data[i + 2] = Math.random() * 255;
      img.data[i + 3] = 255;
    }
    sctx.putImageData(img, 0, 0);
    const big = document.createElement('canvas');
    big.width = 4000;
    big.height = 3000;
    const ctx = big.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, 0, 0, 4000, 3000);
    const toB64 = (type, q) =>
      new Promise((resolve) =>
        big.toBlob(
          async (blob) => {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let s = '';
            for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            resolve(btoa(s));
          },
          type,
          q,
        ),
      );
    const shot = document.createElement('canvas');
    shot.width = 1170;
    shot.height = 2532;
    const c2 = shot.getContext('2d');
    c2.drawImage(small, 0, 0, 1170, 2532);
    const png = await new Promise((resolve) =>
      shot.toBlob(async (blob) => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        resolve(btoa(s));
      }, 'image/png'),
    );
    return { jpeg: await toB64('image/jpeg', 0.95), png };
  });
  return { jpeg: withCaptureTime(Buffer.from(made.jpeg, 'base64')), png: Buffer.from(made.png, 'base64') };
}

/** Collects what is sent to storage and to a table. */
function recorder() {
  const uploads = [];
  const rows = [];
  return {
    uploads,
    rows,
    overrides: async (call, route) => {
      const request = route.request();
      if (call.kind === 'storage' && call.method === 'POST' && /\/object\//.test(call.url) && !/\/object\/sign\//.test(call.url)) {
        const body = request.postDataBuffer() || Buffer.alloc(0);
        uploads.push({ url: call.url, bytes: body.length, size: jpegSize(body), isPng: body.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])) });
      }
      if (call.kind === 'table' && call.method === 'POST') {
        try {
          rows.push({ name: call.name, body: request.postDataJSON() });
        } catch {
          // not JSON
        }
      }
      return false;
    },
  };
}

// --- Add Receipt, field worker on a phone ------------------------------------
{
  const rec = recorder();
  const db = fakeDb({ user: USERS.field, flags: { receipt_scan: false } });
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/receipts', fake: { overrides: rec.overrides } });
  const { page } = app;
  await settle(page, 1800);
  const photos = await makePhotos(page);
  console.log(`      (test photo: 4000x3000 JPEG, ${kb(photos.jpeg.length)}; screenshot PNG ${kb(photos.png.length)})`);

  for (const [label, file, expectShrunk] of [
    ['a camera photo', { name: 'IMG_0412.jpg', mimeType: 'image/jpeg', buffer: photos.jpeg }, true],
    ['a PNG screenshot', { name: 'Screenshot.png', mimeType: 'image/png', buffer: photos.png }, false],
  ]) {
    rec.uploads.length = 0;
    await page.getByRole('button', { name: /Add receipt/i }).first().tap();
    await page.waitForTimeout(700);
    await page.locator('input[type="file"][accept="image/*"]').first().setInputFiles(file);
    await page.waitForTimeout(900);
    await page.getByPlaceholder('0.00').fill('42.10');
    const vendor = page.getByRole('combobox').filter({ hasText: /Select a vendor/ }).first();
    if ((await vendor.count()) > 0) {
      await vendor.tap();
      await page.waitForTimeout(500);
      await page.locator('[cmdk-item]').first().tap();
      await page.waitForTimeout(400);
    }
    const save = page.getByRole('button', { name: /^Save/ }).last();
    const ready = (await save.count()) > 0 && (await save.isEnabled());
    if (ready) {
      await save.tap();
      await settle(page, 2500);
    }
    const up = rec.uploads[0];
    if (expectShrunk) {
      const longEdge = up?.size ? Math.max(up.size.width, up.size.height) : 0;
      check(
        `Add Receipt: ${label} is stored at 1920px, not full size`,
        !!up && longEdge > 0 && longEdge <= 1920 && up.bytes < file.buffer.length * 0.6,
        !ready ? 'Save was not ready' : up ? `uploaded ${up.size?.width}x${up.size?.height}, ${kb(up.bytes)} (photo was ${kb(file.buffer.length)})` : 'nothing uploaded',
      );
    } else {
      check(
        `Add Receipt: ${label} is stored exactly as it is`,
        !!up && up.isPng && Math.abs(up.bytes - file.buffer.length) < 2000,
        !ready ? 'Save was not ready' : up ? `uploaded ${kb(up.bytes)} (file was ${kb(file.buffer.length)})` : 'nothing uploaded',
      );
    }
  }
  check('Add Receipt: no page errors', app.errors.length === 0, app.errors.slice(0, 2).join(' | '));
  await app.close();
}

// --- Job bottom bar, Camera ----------------------------------------------------
for (const role of ['field', 'admin']) {
  const rec = recorder();
  const db = fakeDb({ user: USERS[role] });
  const project = db.tables.projects.find((p) => p.status === 'in_progress' || p.status === 'approved') || db.tables.projects[0];
  const app = await openApp({ role, device: PHONE, db, path: `/projects/${project.id}/schedule`, fake: { overrides: rec.overrides } });
  const { page } = app;
  await settle(page, 2200);
  const photos = await makePhotos(page);
  const input = page.locator('input[type="file"][accept="image/*"]').first();
  const found = (await input.count()) > 0;
  if (found) {
    await input.setInputFiles({ name: 'IMG_0413.jpg', mimeType: 'image/jpeg', buffer: photos.jpeg });
    await settle(page, 4000);
  }
  const up = rec.uploads[0];
  const longEdge = up?.size ? Math.max(up.size.width, up.size.height) : 0;
  check(
    `Bottom bar Camera (${role}): the photo is stored at 1920px, not full size`,
    !!up && longEdge > 0 && longEdge <= 1920 && up.bytes < photos.jpeg.length * 0.6,
    !found ? 'camera input not found' : up ? `uploaded ${up.size?.width}x${up.size?.height}, ${kb(up.bytes)} (photo was ${kb(photos.jpeg.length)})` : 'nothing uploaded',
  );
  const row = rec.rows.find((r) => r.name === 'project_media')?.body;
  const taken = row?.taken_at ? new Date(row.taken_at) : null;
  const expected = new Date(2026, 10, 2, 14, 30, 0).getTime();
  check(
    `Bottom bar Camera (${role}): the photo's own capture time is saved`,
    !!taken && Math.abs(taken.getTime() - expected) < 26 * 3600 * 1000,
    row ? `taken_at ${row.taken_at}; size on the record ${kb(row.file_size || 0)}, type ${row.mime_type}` : 'no media record written',
  );
  check(
    `Bottom bar Camera (${role}): the record carries the stored size`,
    !!row && !!up && Math.abs((row.file_size || 0) - up.bytes) < 2000 && row.mime_type === 'image/jpeg',
    row && up ? `record ${kb(row.file_size)}, uploaded ${kb(up.bytes)}` : '',
  );
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
