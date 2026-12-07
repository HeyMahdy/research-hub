// Saves uploaded images as real files in <data>/images. Only the file name goes in SQLite.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { db } from './db.js';
import { paths } from './paths.js';

const MAX_SIDE = 2000;
// input format -> [output format, extension, mime]
const OUT = {
  png: ['png', 'png', 'image/png'],
  jpeg: ['jpeg', 'jpg', 'image/jpeg'],
  webp: ['webp', 'webp', 'image/webp'],
  gif: ['gif', 'gif', 'image/gif'],
  avif: ['avif', 'avif', 'image/avif'],
  svg: ['png', 'png', 'image/png'],   // rasterised: SVGs can carry scripts
  tiff: ['png', 'png', 'image/png'],
  heif: ['jpeg', 'jpg', 'image/jpeg'],
};

function slug(name) {
  return path.parse(name || 'image').name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';
}

/** Returns { file_name, url, width, height }. Throws if the buffer is not an image. */
export async function saveImage(buffer, originalName = 'image') {
  const meta = await sharp(buffer, { failOn: 'none' }).metadata();
  const out = OUT[meta.format];
  if (!out) throw Object.assign(new Error(`Unsupported image type: ${meta.format || 'unknown'}`), { status: 400 });
  const [fmt, ext, mime] = out;

  let width = meta.width, height = meta.height;
  if (meta.orientation >= 5) [width, height] = [height, width];
  const tooBig = Math.max(width, height) > MAX_SIDE;
  const needsRotate = meta.orientation && meta.orientation !== 1;
  const convert = fmt !== meta.format;

  let data = buffer;
  if (meta.format !== 'gif' && (tooBig || needsRotate || convert)) {
    let img = sharp(buffer, { failOn: 'none' }).rotate();
    if (tooBig) img = img.resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true });
    img = fmt === 'png' ? img.png({ compressionLevel: 9 }) : fmt === 'jpeg' ? img.jpeg({ quality: 90, mozjpeg: true }) : img.toFormat(fmt);
    const res = await img.toBuffer({ resolveWithObject: true });
    data = res.data; width = res.info.width; height = res.info.height;
  }

  const n = new Date(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  const file_name = `${day}-${slug(originalName)}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(paths.images, file_name), data);
  db.prepare('INSERT INTO images(file_name, original_name, mime, width, height) VALUES (?, ?, ?, ?, ?)')
    .run(file_name, String(originalName || ''), mime, width ?? null, height ?? null);
  return { file_name, url: `/images/${file_name}`, width, height };
}

/** data:image/...;base64,... -> saved image */
export async function saveDataUrl(dataUrl, name) {
  const m = /^data:image\/[\w.+-]+;base64,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new Error('not a data URL');
  return saveImage(Buffer.from(m[1], 'base64'), name);
}
