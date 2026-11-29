const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'client', 'assets', 'dogs');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Minimal pure-Node PNG encoder for crisp RGBA pixel buffers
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
    raw[rowStart] = 0; // Filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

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

const DOG_BREEDS = [
  {
    file: 'dog_01_corgi.png',
    coat: '#e68a2e', shade: '#c46b1a', light: '#fff8ec', ear: '#d97724',
    earStyle: 'pointy', tailStyle: 'bob', collar: '#ef4444', eye: '#1e293b', nose: '#1f1612', muzzle: '#fff8ec'
  },
  {
    file: 'dog_02_shiba.png',
    coat: '#d97b38', shade: '#b55d20', light: '#fdf6e7', ear: '#c86a29',
    earStyle: 'pointy', tailStyle: 'curled', collar: '#16a34a', eye: '#1e1b18', nose: '#1f1612', muzzle: '#fdf6e7'
  },
  {
    file: 'dog_03_husky.png',
    coat: '#64748b', shade: '#475569', light: '#f8fafc', ear: '#475569',
    earStyle: 'pointy', tailStyle: 'curled', collar: '#2563eb', eye: '#38bdf8', nose: '#0f172a', muzzle: '#f8fafc'
  },
  {
    file: 'dog_04_golden.png',
    coat: '#f3b749', shade: '#d4952a', light: '#fef3c7', ear: '#d4952a',
    earStyle: 'floppy', tailStyle: 'plume', collar: '#3b82f6', eye: '#291d14', nose: '#231610', muzzle: '#f9d58b', tongue: '#fb7185'
  },
  {
    file: 'dog_05_dalmatian.png',
    coat: '#f8fafc', shade: '#cbd5e1', light: '#ffffff', ear: '#1e293b',
    earStyle: 'floppy', tailStyle: 'plume', collar: '#dc2626', eye: '#1e293b', nose: '#0f172a', muzzle: '#ffffff', spots: '#1e293b'
  },
  {
    file: 'dog_06_poodle.png',
    coat: '#f5d0a9', shade: '#ddb082', light: '#fff7ed', ear: '#cfa072',
    earStyle: 'puffy', tailStyle: 'pom', collar: '#ec4899', eye: '#1e1b18', nose: '#2b1d16', muzzle: '#fff7ed'
  },
  {
    file: 'dog_07_pug.png',
    coat: '#d6b68c', shade: '#b59268', light: '#eed9ba', ear: '#292524',
    earStyle: 'floppy', tailStyle: 'curled', collar: '#0d9488', eye: '#1c1917', nose: '#1c1917', muzzle: '#332d2b'
  },
  {
    file: 'dog_08_blacklab.png',
    coat: '#334155', shade: '#1e293b', light: '#475569', ear: '#1e293b',
    earStyle: 'floppy', tailStyle: 'plume', collar: '#eab308', eye: '#f59e0b', nose: '#0f172a', muzzle: '#3f4f66', tongue: '#fb7185'
  },
  {
    file: 'dog_09_beagle.png',
    coat: '#ffffff', shade: '#cbd5e1', light: '#ffffff', ear: '#a15226',
    earStyle: 'floppy', tailStyle: 'plume', collar: '#06b6d4', eye: '#231912', nose: '#1f1612', muzzle: '#ffffff', saddle: '#292524', headPatch: '#b45b2b'
  },
  {
    file: 'dog_10_pomeranian.png',
    coat: '#fb923c', shade: '#ea580c', light: '#ffedd5', ear: '#ea580c',
    earStyle: 'pointy', tailStyle: 'curled', collar: '#8b5cf6', eye: '#1c1917', nose: '#1c1917', muzzle: '#ffedd5', fluffy: true
  }
];

function drawDogFrame(breed, dirRow, col) {
  const grid = 32;
  const pc = new PixelCanvas(grid, grid);

  const coat = hexToRgba(breed.coat);
  const shade = hexToRgba(breed.shade);
  const light = hexToRgba(breed.light);
  const ear = hexToRgba(breed.ear);
  const collar = hexToRgba(breed.collar);
  const eye = hexToRgba(breed.eye);
  const nose = hexToRgba(breed.nose);
  const muzzle = hexToRgba(breed.muzzle);
  const white = [255, 255, 255, 255];
  const outline = [34, 24, 20, 255];
  const tongue = breed.tongue ? hexToRgba(breed.tongue) : null;
  const spots = breed.spots ? hexToRgba(breed.spots) : null;
  const saddle = breed.saddle ? hexToRgba(breed.saddle) : null;
  const headPatch = breed.headPatch ? hexToRgba(breed.headPatch) : null;

  // Walk cycle offsets across frames 0..3
  const bobY = (col === 1 || col === 3) ? -1 : 0;
  const strideA = col === 1 ? -2 : (col === 3 ? 2 : 0);
  const strideB = -strideA;
  const tailWag = col === 1 ? -1 : (col === 3 ? 1 : 0);

  if (dirRow === 0) {
    // DOWN (front view)
    const cy = 18 + bobY;
    // Hind/lower body oval
    pc.ellipse(16, cy + 3, 6.2, 5.2, coat);
    pc.ellipse(16, cy + 4, 4.2, 3.8, light);
    if (saddle) pc.rect(12, cy - 1, 8, 4, saddle);
    if (spots) {
      pc.rect(12, cy + 1, 2, 2, spots);
      pc.rect(18, cy + 2, 2, 2, spots);
    }

    // Tail peeking up over back left/right
    if (breed.tailStyle === 'curled' || breed.tailStyle === 'plume') {
      pc.ellipse(22 + tailWag, cy - 1, 2.2, 2.5, shade);
    }

    // Front legs (trot animation)
    const legL = cy + 6 + (col === 1 ? -1 : 0);
    const legR = cy + 6 + (col === 3 ? -1 : 0);
    pc.rect(11, legL, 3, 4, coat);
    pc.rect(11, legL + 2, 3, 2, light);
    pc.rect(18, legR, 3, 4, coat);
    pc.rect(18, legR + 2, 3, 2, light);

    // Collar & gold tag
    pc.rect(11, cy - 1, 10, 2, collar);
    pc.rect(15, cy + 1, 2, 2, [250, 204, 21, 255]);

    // Head
    const hy = 11 + bobY;
    if (breed.fluffy) pc.ellipse(16, hy + 2, 7.8, 6.2, light);
    pc.ellipse(16, hy, 6.5, 5.8, headPatch || coat);
    // Ears
    if (breed.earStyle === 'pointy') {
      pc.rect(9, hy - 7, 3, 4, ear);
      pc.rect(10, hy - 8, 2, 2, ear);
      pc.rect(20, hy - 7, 3, 4, ear);
      pc.rect(20, hy - 8, 2, 2, ear);
    } else if (breed.earStyle === 'puffy') {
      pc.ellipse(9, hy - 1, 2.8, 4.2, ear);
      pc.ellipse(23, hy - 1, 2.8, 4.2, ear);
    } else {
      pc.rect(8, hy - 3, 3, 7, ear);
      pc.rect(21, hy - 3, 3, 7, ear);
    }
    // Muzzle / cheeks
    pc.ellipse(16, hy + 2.5, 3.8, 2.8, muzzle);
    if (tongue) pc.rect(15, hy + 4, 2, 2, tongue);
    // Nose
    pc.rect(15, hy + 1, 2, 2, nose);
    // Eyes + shine
    pc.rect(12, hy - 2, 2, 2, eye);
    pc.set(12, hy - 2, white);
    pc.rect(18, hy - 2, 2, 2, eye);
    pc.set(18, hy - 2, white);
    if (spots) pc.set(14, hy - 4, spots);
  } else if (dirRow === 3) {
    // UP (back view)
    const cy = 18 + bobY;
    pc.ellipse(16, cy + 2, 6.4, 5.8, saddle || coat);
    if (spots) {
      pc.rect(13, cy + 1, 2, 2, spots);
      pc.rect(18, cy + 3, 2, 2, spots);
    }
    const legL = cy + 6 + (col === 1 ? -1 : 0);
    const legR = cy + 6 + (col === 3 ? -1 : 0);
    pc.rect(11, legL, 3, 4, shade);
    pc.rect(18, legR, 3, 4, shade);

    // Head back
    const hy = 10 + bobY;
    pc.ellipse(16, hy, 6.2, 5.4, headPatch || coat);
    if (breed.earStyle === 'pointy') {
      pc.rect(9, hy - 7, 3, 4, ear);
      pc.rect(20, hy - 7, 3, 4, ear);
    } else if (breed.earStyle === 'puffy') {
      pc.ellipse(9, hy - 1, 2.8, 4, ear);
      pc.ellipse(23, hy - 1, 2.8, 4, ear);
    } else {
      pc.rect(8, hy - 3, 3, 7, ear);
      pc.rect(21, hy - 3, 3, 7, ear);
    }
    pc.rect(11, cy - 2, 10, 2, collar);

    // Wagging tail right in view!
    if (breed.tailStyle === 'curled') {
      pc.ellipse(16 + tailWag, cy + 1, 2.8, 3.2, light);
    } else if (breed.tailStyle === 'pom') {
      pc.ellipse(16 + tailWag, cy + 3, 2.5, 2.5, light);
    } else if (breed.tailStyle === 'bob') {
      pc.ellipse(16 + tailWag, cy + 4, 2, 2, coat);
    } else {
      pc.rect(15 + tailWag, cy - 1, 2, 6, coat);
    }
  } else {
    // LEFT (dirRow === 1) or RIGHT (dirRow === 2) side profile (rendered facing RIGHT, flipped for LEFT!)
    const side = new PixelCanvas(grid, grid);
    const cy = 19 + bobY;

    // Back legs (darker)
    side.rect(8 + strideB, cy + 4, 3, 5, shade);
    side.rect(19 + strideA, cy + 4, 3, 5, shade);

    // Torso
    side.ellipse(14.5, cy, 7.8, 4.8, coat);
    side.ellipse(15, cy + 2.2, 6, 2.5, light);
    if (saddle) side.ellipse(14, cy - 2, 5, 2.8, saddle);
    if (spots) {
      side.rect(11, cy - 2, 2, 2, spots);
      side.rect(16, cy - 1, 3, 2, spots);
    }

    // Front/near legs
    side.rect(8 + strideA, cy + 4, 3, 5, coat);
    side.rect(8 + strideA, cy + 7, 3, 2, light);
    side.rect(20 + strideB, cy + 4, 3, 5, coat);
    side.rect(20 + strideB, cy + 7, 3, 2, light);

    // Tail (left end of torso since facing right)
    if (breed.tailStyle === 'curled') {
      side.ellipse(6.5, cy - 4 + tailWag, 3, 3.2, coat);
      side.set(6, cy - 4 + tailWag, light);
    } else if (breed.tailStyle === 'pom') {
      side.ellipse(6, cy - 2 + tailWag, 2.4, 2.4, light);
    } else if (breed.tailStyle === 'bob') {
      side.ellipse(6.5, cy - 1 + tailWag, 2, 2, coat);
    } else {
      side.rect(4, cy - 4 + tailWag, 4, 2, coat);
      side.rect(3, cy - 5 + tailWag, 3, 2, coat);
    }

    // Collar
    side.rect(19, cy - 4, 4, 3, collar);
    side.rect(22, cy - 1, 2, 2, [250, 204, 21, 255]);

    // Head facing right
    const hx = 22;
    const hy = 12 + bobY;
    if (breed.fluffy) side.ellipse(hx - 1, hy + 3, 5.5, 4.5, light);
    side.ellipse(hx, hy, 5.2, 4.8, headPatch || coat);
    // Snout
    side.rect(hx + 3, hy, 5, 4, muzzle);
    side.rect(hx + 6, hy, 2, 2, nose);
    if (tongue) side.rect(hx + 5, hy + 4, 2, 2, tongue);

    // Ear
    if (breed.earStyle === 'pointy') {
      side.rect(hx - 3, hy - 7, 3, 4, ear);
      side.set(hx - 2, hy - 8, ear);
    } else if (breed.earStyle === 'puffy') {
      side.ellipse(hx - 2, hy - 1, 2.8, 3.8, ear);
    } else {
      side.rect(hx - 3, hy - 3, 3, 7, ear);
    }

    // Eye
    side.rect(hx + 2, hy - 2, 2, 2, eye);
    side.set(hx + 2, hy - 2, white);

    if (dirRow === 1) {
      // Flip horizontally for LEFT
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

  // Soft translucent shadow right underneath paws (not outlined)
  const shadow = [15, 23, 42, 65];
  for (let x = 9; x <= 23; x++) {
    for (let y = 27; y <= 29; y++) {
      const dx = (x - 16) / 7.5;
      const dy = (y - 28) / 1.6;
      if (dx * dx + dy * dy <= 1 && pc.get(x, y)[3] === 0) {
        pc.set(x, y, shadow);
      }
    }
  }

  return pc;
}

for (const breed of DOG_BREEDS) {
  const frameSize = 128; // 32 * 4 exact integer pixel scale
  const sheetW = frameSize * 4;
  const sheetH = frameSize * 4;
  const sheetRgba = Buffer.alloc(sheetW * sheetH * 4);

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const pc = drawDogFrame(breed, row, col);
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
