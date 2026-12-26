#!/usr/bin/env node
// Makes every brand image of the site from the owner's artwork, which is not redrawn or recoloured.
//   node scripts/brand-assets.mjs <avatar, square> <banner, 3:1>
// Writes public/brand/{mark,token,share}.webp, public/icon-512.png, public/apple-icon.png and public/favicon.ico.
// The mark itself is white, so the small images keep the avatar's violet ground.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import sharp from "sharp";

const [avatar, banner] = process.argv.slice(2);
if (!avatar || !banner) {
  console.error("usage: node scripts/brand-assets.mjs <avatar> <banner>");
  process.exit(2);
}
const pub = fileURLToPath(new URL("../public/", import.meta.url));
mkdirSync(join(pub, "brand"), { recursive: true });

/** The middle of the avatar with round corners, so that the mark still reads at 16 pixels. */
const { width } = await sharp(avatar).metadata();
const cut = Math.round(width * 0.72);
const off = Math.round((width - cut) / 2);
async function tile(size) {
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.22}"/></svg>`);
  const art = await sharp(avatar).extract({ left: off, top: off, width: cut, height: cut }).resize(size, size).png().toBuffer();
  return sharp(art).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}
await sharp(await tile(192)).webp({ lossless: true }).toFile(join(pub, "brand/mark.webp"));
await sharp(avatar).resize(512, 512).webp({ quality: 92 }).toFile(join(pub, "brand/token.webp"));
await sharp(avatar).resize(512, 512).png().toFile(join(pub, "icon-512.png"));
await sharp(avatar).resize(180, 180).png().toFile(join(pub, "apple-icon.png"));
await sharp(banner).resize(1200, 630, { fit: "cover" }).flatten({ background: "#5a32f0" }).webp({ quality: 90 }).toFile(join(pub, "brand/share.webp"));

// favicon.ico with PNG images inside
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map(tile));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  head.writeUInt8(s, e);
  head.writeUInt8(s, e + 1);
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
writeFileSync(join(pub, "favicon.ico"), Buffer.concat([head, ...pngs]));
console.log("brand images written");
