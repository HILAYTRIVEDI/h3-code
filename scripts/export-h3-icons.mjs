// Builds every H3 Code desktop and web icon from h3-code-logo.png. Run: vp run icons:h3
// The logo is only resized. Upstream's `icons:export` would bring the T3 artwork back, so do not run it.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import sharp from "sharp";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const logo = NodePath.join(root, "h3-code-logo.png");
const PORCELAIN = "#f4f6ee";
const SKY = "#8fd8ff";
// The artwork is 1276 px wide in the 1600 px file. A clear space of a quarter of that on each side
// makes the artwork two thirds of the tile's width.
const LOGO_SCALE = (2 / 3) * (1600 / 1276);

/** A square canvas with a rounded tile of `body` pixels in the middle and the logo on it. */
async function tile({ canvas, body, color }) {
  const inset = (canvas - body) / 2;
  const size = Math.round(body * LOGO_SCALE);
  const background = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}"><rect x="${inset}" y="${inset}" width="${body}" height="${body}" rx="${body * 0.225}" fill="${color}"/></svg>`,
  );
  const mark = await sharp(logo).resize(size, size, { kernel: "lanczos3" }).png().toBuffer();
  const offset = Math.round((canvas - size) / 2);
  return sharp(background)
    .composite([{ input: mark, left: offset, top: offset }])
    .png()
    .toBuffer();
}

/** An ICO holding one PNG per size. */
function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    header.writeUInt8(size === 256 ? 0 : size, entry);
    header.writeUInt8(size === 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const write = (path, data) => NodeFS.writeFileSync(NodePath.join(root, path), data);

for (const { dir, name, web, color } of [
  { dir: "dev", name: "blueprint", web: "blueprint", color: SKY },
  { dir: "nightly", name: "nightly", web: "nightly", color: PORCELAIN },
  { dir: "prod", name: "black", web: "t3-black", color: PORCELAIN },
]) {
  const full = await tile({ canvas: 1024, body: 1024, color });
  const at = (size) => sharp(full).resize(size, size, { kernel: "lanczos3" }).png().toBuffer();
  const icoOf = async (sizes) =>
    ico(await Promise.all(sizes.map(async (size) => ({ size, png: await at(size) }))));
  const base = `assets/${dir}/${web}`;
  // macOS: an 824 px body inset by 100 px.
  write(`assets/${dir}/${name}-macos-1024.png`, await tile({ canvas: 1024, body: 824, color }));
  write(`assets/${dir}/${name}-universal-1024.png`, full);
  write(`${base}-windows.ico`, await icoOf([16, 24, 32, 48, 64, 128, 256]));
  const webIcons = {
    [`${base}-web-favicon.ico`]: ["favicon.ico", await icoOf([16, 32, 48])],
    [`${base}-web-favicon-16x16.png`]: ["favicon-16x16.png", await at(16)],
    [`${base}-web-favicon-32x32.png`]: ["favicon-32x32.png", await at(32)],
    [`${base}-web-apple-touch-180.png`]: ["apple-touch-icon.png", await at(180)],
    [`${base}-web-icon-192x192.png`]: ["icon-192x192.png", await at(192)],
    [`${base}-web-icon-512x512.png`]: ["icon-512x512.png", await at(512)],
  };
  for (const [path, [publicName, data]] of Object.entries(webIcons)) {
    write(path, data);
    if (dir === "dev") write(`apps/web/public/${publicName}`, data);
  }
}

// The bare logo for the splash screen, the sidebar and other in-app marks.
write(
  "apps/web/public/h3-code-logo.png",
  await sharp(logo).resize(512, 512, { kernel: "lanczos3" }).png().toBuffer(),
);
