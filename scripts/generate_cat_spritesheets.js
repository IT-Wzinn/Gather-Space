const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'client', 'assets', 'cats');
fs.mkdirSync(OUT_DIR, { recursive: true });

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function hexToRgba(hex, alpha = 255) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    alpha
  ];
}

class PixelCanvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
  }
  set(x, y, rgba) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    const idx = (iy * this.w + ix) * 4;
    this.buf[idx] = rgba[0];
    this.buf[idx + 1] = rgba[1];
    this.buf[idx + 2] = rgba[2];
    this.buf[idx + 3] = rgba[3];
  }
  get(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return [0, 0, 0, 0];
    const idx = (iy * this.w + ix) * 4;
    return [this.buf[idx], this.buf[idx + 1], this.buf[idx + 2], this.buf[idx + 3]];
  }
  rect(x, y, w, h, rgba) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.set(x + dx, y + dy, rgba);
      }
    }
  }
  ellipse(cx, cy, rx, ry, rgba) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) this.set(x, y, rgba);
      }
    }
  }
  outline(outlineColor) {
    const copy = Buffer.from(this.buf);
    const isSolid = (x, y) => {
      if (x < 0 || x >= this.w || y < 0 || y >= this.h) return false;
      return copy[(y * this.w + x) * 4 + 3] > 200;
    };
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (!isSolid(x, y)) {
          for (const [dx, dy] of dirs) {
            if (isSolid(x + dx, y + dy)) {
              this.set(x, y, outlineColor);
              break;
            }
          }
        }
      }
    }
  }
}

const CAT_BREEDS = [
  {
    file: 'cat_01_tabby_orange.png',
    coat: '#f59e0b', shade: '#d97706', light: '#fef3c7', earOuter: '#ea580c', earInner: '#fda4af',
    stripe: '#b45309', collar: '#16a34a', eye: '#14532d', nose: '#fb7185'
  },
  {
    file: 'cat_02_calico.png',
    coat: '#ffffff', shade: '#e2e8f0', light: '#ffffff', earOuter: '#1e293b', earInner: '#fda4af',
    patchA: '#f97316', patchB: '#1e293b', collar: '#ef4444', eye: '#b45309', nose: '#fb7185'
  },
  {
    file: 'cat_03_tuxedo.png',
    coat: '#1e293b', shade: '#0f172a', light: '#f8fafc', earOuter: '#1e293b', earInner: '#fda4af',
    collar: '#0284c7', eye: '#84cc16', nose: '#f472b6'
  },
  {
    file: 'cat_04_siamese.png',
    coat: '#f5ead6', shade: '#dfd0b8', light: '#fffaf0', earOuter: '#4a3228', earInner: '#6b4c3b',
    mask: '#4a3228', point: '#4a3228', collar: '#8b5cf6', eye: '#38bdf8', nose: '#3b251e'
  },
  {
    file: 'cat_05_british_blue.png',
    coat: '#7c8ba1', shade: '#5c6b82', light: '#94a3b8', earOuter: '#64748b', earInner: '#f9a8d4',
    collar: '#eab308', eye: '#f59e0b', nose: '#475569'
  },
  {
    file: 'cat_06_white_persian.png',
    coat: '#ffffff', shade: '#e2e8f0', light: '#ffffff', earOuter: '#f1f5f9', earInner: '#fda4af',
    fluffy: true, collar: '#ec4899', eye: '#38bdf8', nose: '#fb7185'
  },
  {
    file: 'cat_07_grey_tabby.png',
    coat: '#94a3b8', shade: '#64748b', light: '#f1f5f9', earOuter: '#64748b', earInner: '#fda4af',
    stripe: '#334155', collar: '#0d9488', eye: '#15803d', nose: '#f472b6'
  },
  {
    file: 'cat_08_black.png',
    coat: '#1c1917', shade: '#0c0a09', light: '#292524', earOuter: '#1c1917', earInner: '#78716c',
    collar: '#dc2626', eye: '#facc15', nose: '#44403c'
  },
  {
    file: 'cat_09_cream_fold.png',
    coat: '#f8d8a8', shade: '#deb378', light: '#fff7e6', earOuter: '#deb378', earInner: '#fda4af',
    foldedEars: true, collar: '#f97316', eye: '#b45309', nose: '#fb7185'
  },
  {
    file: 'cat_10_ragdoll.png',
    coat: '#faf5ef', shade: '#e7ddd1', light: '#ffffff', earOuter: '#8d7468', earInner: '#f9a8d4',
    fluffy: true, patchA: '#8d7468', collar: '#4f46e5', eye: '#2563eb', nose: '#fda4af'
  }
];

function drawCatFrame(breed, dirRow, col) {
  const grid = 32;
  const pc = new PixelCanvas(grid, grid);

  const coat = hexToRgba(breed.coat);
  const shade = hexToRgba(breed.shade);
  const light = hexToRgba(breed.light);
  const earOuter = hexToRgba(breed.earOuter);
  const earInner = hexToRgba(breed.earInner);
  const collar = hexToRgba(breed.collar);
  const eye = hexToRgba(breed.eye);
  const nose = hexToRgba(breed.nose);
  const stripe = breed.stripe ? hexToRgba(breed.stripe) : null;
  const patchA = breed.patchA ? hexToRgba(breed.patchA) : null;
  const patchB = breed.patchB ? hexToRgba(breed.patchB) : null;
  const mask = breed.mask ? hexToRgba(breed.mask) : null;
  const point = breed.point ? hexToRgba(breed.point) : null;
  const white = [255, 255, 255, 255];
  const outline = [28, 22, 24, 255];

  const bobY = (col === 1 || col === 3) ? -1 : 0;
  const strideA = col === 1 ? -2 : (col === 3 ? 2 : 0);
  const strideB = -strideA;
  const tailSway = col === 1 ? -1 : (col === 3 ? 1 : 0);

  if (dirRow === 0) {
    // DOWN (front view)
    const cy = 19 + bobY;
    // Tall playful curving tail peeking up behind body
    pc.rect(21 + tailSway, cy - 6, 2, 7, point || patchB || coat);
    pc.set(22 + tailSway, cy - 7, point || light);

    // Body + chest bib
    pc.ellipse(16, cy + 2, 5.2, 5.0, coat);
    pc.ellipse(16, cy + 3, 3.3, 3.6, light);
    if (patchA) pc.rect(11, cy + 1, 3, 4, patchA);
    if (patchB) pc.rect(18, cy, 3, 4, patchB);

    // Dainty paws
    const legL = cy + 6 + (col === 1 ? -1 : 0);
    const legR = cy + 6 + (col === 3 ? -1 : 0);
    pc.rect(12, legL, 2, 3, point || light);
    pc.rect(18, legR, 2, 3, point || light);

    // Collar + bell
    pc.rect(12, cy - 2, 8, 2, collar);
    pc.rect(15, cy, 2, 2, [250, 204, 21, 255]);

    // Round feline head
    const hy = 12 + bobY;
    if (breed.fluffy) pc.ellipse(16, hy + 1, 6.8, 5.2, light);
    pc.ellipse(16, hy, 5.8, 5.0, coat);
    if (patchA) pc.ellipse(13, hy - 2, 2.8, 2.5, patchA);
    if (patchB) pc.ellipse(19, hy - 2, 2.5, 2.2, patchB);
    if (mask) pc.ellipse(16, hy + 1, 3.8, 3.0, mask);

    // Pointed triangular cat ears (or cute folded ears)
    if (breed.foldedEars) {
      pc.rect(9, hy - 4, 3, 3, earOuter);
      pc.rect(20, hy - 4, 3, 3, earOuter);
    } else {
      pc.rect(10, hy - 6, 3, 3, earOuter);
      pc.set(11, hy - 7, earOuter);
      pc.set(11, hy - 5, earInner);
      pc.rect(19, hy - 6, 3, 3, earOuter);
      pc.set(20, hy - 7, earOuter);
      pc.set(20, hy - 5, earInner);
    }

    // Tabby forehead stripes
    if (stripe) {
      pc.set(14, hy - 4, stripe);
      pc.set(16, hy - 4, stripe);
      pc.set(18, hy - 4, stripe);
      pc.set(11, hy, stripe);
      pc.set(20, hy, stripe);
    }

    // Muzzle + tiny pink triangle nose + expressive feline eyes
    pc.ellipse(16, hy + 2.2, 2.8, 1.8, mask || light);
    pc.rect(15, hy + 1, 2, 1, nose);
    pc.set(16, hy + 2, nose);
    pc.rect(12, hy - 1, 2, 2, eye);
    pc.set(12, hy - 1, white);
    pc.rect(18, hy - 1, 2, 2, eye);
    pc.set(18, hy - 1, white);
  } else if (dirRow === 3) {
    // UP (back view)
    const cy = 19 + bobY;
    pc.ellipse(16, cy + 2, 5.4, 5.2, patchB || coat);
    if (patchA) pc.rect(12, cy, 4, 4, patchA);
    if (stripe) {
      pc.rect(13, cy, 6, 1, stripe);
      pc.rect(13, cy + 3, 6, 1, stripe);
    }
    const legL = cy + 6 + (col === 1 ? -1 : 0);
    const legR = cy + 6 + (col === 3 ? -1 : 0);
    pc.rect(12, legL, 2, 3, point || shade);
    pc.rect(18, legR, 2, 3, point || shade);

    const hy = 11 + bobY;
    pc.ellipse(16, hy, 5.6, 4.8, coat);
    if (patchA) pc.ellipse(13, hy - 1, 2.5, 2.5, patchA);
    if (patchB) pc.ellipse(19, hy - 1, 2.5, 2.5, patchB);

    if (breed.foldedEars) {
      pc.rect(9, hy - 3, 3, 3, earOuter);
      pc.rect(20, hy - 3, 3, 3, earOuter);
    } else {
      pc.rect(10, hy - 6, 3, 3, earOuter);
      pc.set(11, hy - 7, earOuter);
      pc.rect(19, hy - 6, 3, 3, earOuter);
      pc.set(20, hy - 7, earOuter);
    }
    pc.rect(12, cy - 2, 8, 2, collar);

    // Tall swaying cat tail in back view
    pc.rect(15 + tailSway, cy - 3, 2, 7, point || patchA || coat);
    pc.set(15 + tailSway * 2, cy - 4, point || light);
  } else {
    // LEFT (1) / RIGHT (2) sleek feline side profile
    const side = new PixelCanvas(grid, grid);
    const cy = 20 + bobY;

    // Back legs
    side.rect(9 + strideB, cy + 3, 2, 5, point || shade);
    side.rect(19 + strideA, cy + 3, 2, 5, point || shade);

    // Sleek torso
    side.ellipse(14.5, cy, 7.2, 4.0, coat);
    side.ellipse(15, cy + 1.8, 5.2, 2.0, light);
    if (patchA) side.ellipse(13, cy - 1.5, 3.0, 2.2, patchA);
    if (patchB) side.ellipse(17, cy - 1.5, 2.5, 2.0, patchB);
    if (stripe) {
      side.rect(11, cy - 3, 1, 3, stripe);
      side.rect(14, cy - 3, 1, 3, stripe);
      side.rect(17, cy - 3, 1, 3, stripe);
    }

    // Front legs + white mittens
    side.rect(9 + strideA, cy + 3, 2, 5, point || coat);
    side.rect(9 + strideA, cy + 7, 2, 1, point || light);
    side.rect(19 + strideB, cy + 3, 2, 5, point || coat);
    side.rect(19 + strideB, cy + 7, 2, 1, point || light);

    // Tall curved cat tail sweeping gracefully up-left
    side.rect(5, cy - 2, 3, 2, point || coat);
    side.rect(4, cy - 6 + tailSway, 2, 5, point || patchB || coat);
    side.set(5, cy - 7 + tailSway, point || light);

    // Collar + golden bell
    side.rect(19, cy - 3, 3, 2, collar);
    side.rect(21, cy - 1, 2, 2, [250, 204, 21, 255]);

    // Cat head facing right
    const hx = 21;
    const hy = 13 + bobY;
    if (breed.fluffy) side.ellipse(hx, hy + 1, 5.2, 4.4, light);
    side.ellipse(hx, hy, 4.6, 4.2, coat);
    if (patchA) side.ellipse(hx - 1, hy - 2, 2.4, 2.0, patchA);
    if (mask) side.ellipse(hx + 2, hy + 1, 2.8, 2.4, mask);

    // Cute compact muzzle + pink nose
    side.rect(hx + 3, hy + 1, 3, 3, mask || light);
    side.rect(hx + 5, hy + 1, 1, 2, nose);

    // Ear
    if (breed.foldedEars) {
      side.rect(hx - 2, hy - 4, 3, 2, earOuter);
    } else {
      side.rect(hx - 2, hy - 6, 3, 3, earOuter);
      side.set(hx - 1, hy - 7, earOuter);
      side.set(hx - 1, hy - 5, earInner);
    }

    // Bright cat eye
    side.rect(hx + 2, hy - 1, 2, 2, eye);
    side.set(hx + 2, hy - 1, white);

    if (dirRow === 1) {
      for (let y = 0; y < grid; y++) {
        for (let x = 0; x < grid; x++) {
          const px = side.get(grid - 1 - x, y);
          if (px[3] > 0) pc.set(x, y, px);
        }
      }
    } else {
      pc.buf = side.buf;
    }
  }

  pc.outline(outline);

  // Soft paw shadow
  const shadow = [15, 23, 42, 60];
  for (let x = 10; x <= 22; x++) {
    for (let y = 27; y <= 29; y++) {
      const dx = (x - 16) / 6.5;
      const dy = (y - 28) / 1.5;
      if (dx * dx + dy * dy <= 1 && pc.get(x, y)[3] === 0) {
        pc.set(x, y, shadow);
      }
    }
  }

  return pc;
}

for (const breed of CAT_BREEDS) {
  const frameSize = 128;
  const sheetW = frameSize * 4;
  const sheetH = frameSize * 4;
  const sheetRgba = Buffer.alloc(sheetW * sheetH * 4);

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const pc = drawCatFrame(breed, row, col);
      const ox = col * frameSize;
      const oy = row * frameSize;
      for (let py = 0; py < 32; py++) {
        for (let px = 0; px < 32; px++) {
          const colRgba = pc.get(px, py);
          if (colRgba[3] === 0) continue;
          for (let sy = 0; sy < 4; sy++) {
            for (let sx = 0; sx < 4; sx++) {
              const dstX = ox + px * 4 + sx;
              const dstY = oy + py * 4 + sy;
              const idx = (dstY * sheetW + dstX) * 4;
              sheetRgba[idx] = colRgba[0];
              sheetRgba[idx + 1] = colRgba[1];
              sheetRgba[idx + 2] = colRgba[2];
              sheetRgba[idx + 3] = colRgba[3];
            }
          }
        }
      }
    }
  }

  const png = encodePngRgba(sheetW, sheetH, sheetRgba);
  const outPath = path.join(OUT_DIR, breed.file);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${breed.file} (${png.length} bytes)`);
}
