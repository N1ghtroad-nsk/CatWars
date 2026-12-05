'use strict';

/* ============================ Разрушаемый ландшафт ============================
 * Пиксельная карта: Uint8ClampedArray RGBA + offscreen canvas.
 * Коллизии — по alpha-каналу. Взрывы выедают круги и помечают dirty-участки.
 * ================================================================================= */

const WORLD_W = 2600;
const WORLD_H = 1500;

class Terrain {
  constructor(w = WORLD_W, h = WORLD_H, seed = 1) {
    this.w = w; this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d');
    // общий буфер: правки this.data сразу видны canvas при putImageData
    this.imageData = new ImageData(this.data, w, h);
    this.generate(seed);
  }

  /*----- генерация холмистого ландшафта -----*/
  generate(seed) {
    const rng = mulberry32(seed);
    const { w, h } = this;
    const p1 = rng() * TAU, p2 = rng() * TAU, p3 = rng() * TAU, p4 = rng() * TAU;
    const base = h * 0.62;
    const data = this.data;

    for (let x = 0; x < w; x++) {
      let top = base
        + 130 * Math.sin(x * 0.0016 + p1)
        + 75 * Math.sin(x * 0.0041 + p2)
        + 38 * Math.sin(x * 0.0107 + p3)
        + 16 * Math.sin(x * 0.031 + p4);
      top = clamp(Math.round(top), h * 0.30 | 0, h * 0.86 | 0);

      for (let y = top; y < h; y++) {
        const i = (y * w + x) << 2;
        const depth = y - top;
        let r, g, b;
        if (depth < 5) {
          // трава
          const v = (rng() * 26) | 0;
          r = 74 + v; g = 150 + v; b = 66 + (v >> 1);
        } else {
          // земля с зерном и редкими камнями
          const v = (rng() * 30) | 0;
          const dk = clamp(depth / (h - top), 0, 1) * 34;
          r = 148 + v - dk; g = 99 + v * 0.7 - dk; b = 60 + v * 0.5 - dk * 0.6;
          if (rng() < 0.03) { r *= 0.72; g *= 0.72; b *= 0.75; } // камушек
        }
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  /*----- доступ к пикселям -----*/
  isSolid(x, y) {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return false;
    return this.data[(yi * this.w + xi) << 2 | 3] > 100;
  }

  alphaAt(x, y) {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return 0;
    return this.data[(yi * this.w + xi) << 2 | 3];
  }

  // Первый твёрдый пиксель ниже fromY (для приземления)
  groundY(x, fromY, maxDrop = 500) {
    const x0 = clamp(x | 0, 0, this.w - 1);
    const y0 = clamp(fromY | 0, 0, this.h);
    const y1 = clamp(fromY + maxDrop | 0, 0, this.h);
    for (let y = y0; y < y1; y++) {
      if (this.isSolid(x0, y)) return y;
    }
    return null;
  }

  /*----- взрыв: выесть круг -----*/
  explode(cx, cy, radius) {
    const { w, h, data } = this;
    const r2 = radius * radius;
    const edge = radius + 5;
    const x0 = Math.max(0, (cx - edge) | 0);
    const x1 = Math.min(w - 1, (cx + edge) | 0);
    const y0 = Math.max(0, (cy - edge) | 0);
    const y1 = Math.min(h - 1, (cy + edge) | 0);
    let removed = 0;

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2 + 5 * radius + 25) continue;
        const d = Math.sqrt(d2);
        const i = (y * w + x) << 2 | 3;
        if (d <= radius) {
          if (data[i] > 0) removed++;
          data[i] = 0;
        } else if (d <= edge) {
          // рваный край
          const keep = ((d - radius) / 5) * 255;
          if (data[i] > keep) data[i] = keep | 0;
        }
      }
    }
    // обновить канвас только на изменённом участке
    if (removed > 0) {
      const rx = Math.max(0, x0 - 1), ry = Math.max(0, y0 - 1);
      const rw = Math.min(w, x1 + 2) - rx, rh = Math.min(h, y1 + 2) - ry;
      this.ctx.putImageData(this.imageData, 0, 0, rx, ry, rw, rh);
    }
    return removed;
  }
}
