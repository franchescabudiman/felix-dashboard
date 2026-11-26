#!/usr/bin/env node
// Draws the PWA icons (the sidebar's logo dot on near-black) into public/icons/. Run once; the PNGs are committed.
import path from "node:path";
import sharp from "sharp";

const out = path.resolve(import.meta.dirname, "../public/icons");
// `pad` keeps the dot inside the maskable safe zone (inner 80%).
const svg = (size, pad) => {
  const r = (size / 2) * (1 - pad), c = size / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
  <defs>
    <radialGradient id="g" cx="38%" cy="35%" r="70%"><stop offset="0" stop-color="#d9c4ff"/><stop offset="0.45" stop-color="#9a5cff"/><stop offset="1" stop-color="#6b3fa0"/></radialGradient>
    <radialGradient id="h" cx="50%" cy="50%" r="50%"><stop offset="0.55" stop-color="#7d52b8" stop-opacity="0.45"/><stop offset="1" stop-color="#7d52b8" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="#0a0a0b"/>
  <circle cx="${c}" cy="${c}" r="${r * 1.45}" fill="url(#h)"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="url(#g)"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#d9c79a" stroke-opacity="0.6" stroke-width="${Math.max(1, size / 160)}"/>
</svg>`);
};
for (const [name, size, pad] of [["icon-192.png", 192, 0.5], ["icon-512.png", 512, 0.5], ["maskable-512.png", 512, 0.6], ["apple-touch-icon.png", 180, 0.45]]) {
  await sharp(svg(size, pad)).png().toFile(path.join(out, name));
}
console.log("icons written to public/icons/");
