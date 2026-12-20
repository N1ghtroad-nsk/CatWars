'use strict';

/* ============================ Рендер (render.js) ============================ */

/* hex-цвет -> rgba-строка с заданной альфой (для градиентов частиц) */
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + Math.max(0, a).toFixed(3) + ')';
}

Game.prototype.render = function () {
  const ctx = this.ctx;
  ctx.save();
  this.drawSky(ctx);
  this.drawSun(ctx);
  this.drawClouds(ctx);
  this.drawBirds(ctx);
  this.drawHills(ctx);
  this.drawOceanBack(ctx);
  if (this.terrain) {
    ctx.save();
    ctx.translate(Math.round(-this.cam.x + this.shakeX), Math.round(-this.cam.y + this.shakeY));
    ctx.drawImage(this.terrain.canvas, 0, 0);
    this.drawOceanFront(ctx);
    this.drawFloodWater(ctx);
    this.drawBridge(ctx);
    // метка точки сброса развозки НА ПОЛЕ — под котами: ящик ложится в кольцо
    this.drawDropMarker(ctx);
    // скользкие слои мыла — под котами: коты ходят по плёнке
    for (const s of this.slips) this.drawSlipPatch(ctx, s);
    // тени котов на грунте — под котами: высота прыжка/откидки читается по тени
    this.drawCatShadows(ctx);
    this.drawCats(ctx);
    // «память выстрела» — шлейф прошлых полётов: под котов и снаряды
    // (прошлое не заслоняет настоящее; хит-маркеры и флоатеры — поверх)
    this.drawShotTrail(ctx);
    this.drawProjectiles(ctx);
    this.drawTerrainFront(ctx);
    this.drawZaps(ctx);
    this.drawBeams(ctx);
    this.drawZapTarget(ctx);
    this.drawAimUI(ctx);
    this.drawBeamPreview(ctx);
    this.drawParticles(ctx);
    // хит-маркеры поверх частиц (читаются и в дыму), флоатеры — поверх маркеров
    this.drawHitmarks(ctx);
    this.drawFloaters(ctx);
    ctx.restore();
  }
  this.drawRain(ctx);
  this.drawWindStreaks(ctx);
  this.drawHurtVignette(ctx);
  this.drawActiveCatArrow(ctx);
  this.drawDropEdgeMark(ctx); // дротик у края: точка сброса развозки вне кадра
  this.drawCrateEdgeMark(ctx); // дротик у края: приземлившийся ящик вне кадра
  ctx.restore();
  this.drawMinimap(); // отдельный канвас миникарты — вне трансформата основного
};

/* Передний слой ландшафта (альфа A_FRONT в карте): решётка лаза, трава,
   занавеска — рисуется ПОВЕРХ котов и снарядов, поэтому кот за ним прячется.
   Пиксели живут в том же буфере terrain.data, наружу они выводятся чанками
   128×128 (terrain.front); в кадр попадают единицы — рисуем только их. */
Game.prototype.drawTerrainFront = function (ctx) {
  const t = this.terrain;
  if (!t || !t.front || !t.front.size) return;
  const x0 = this.cam.x - 20, x1 = this.cam.x + VIEW_W + 20;
  const y0 = this.cam.y - 20, y1 = this.cam.y + VIEW_H + 20;
  for (const c of t.front.values()) {
    if (c.x > x1 || c.x + FRONT_CHUNK < x0 || c.y > y1 || c.y + FRONT_CHUNK < y0) continue;
    ctx.drawImage(c.canvas, c.x, c.y);
  }
};

Game.prototype.drawSky = function (ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  g.addColorStop(0, '#2c3a68');
  g.addColorStop(0.5, '#7c6299');
  g.addColorStop(0.82, '#e39a6b');
  g.addColorStop(1, '#f2b880');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
};

Game.prototype.drawSun = function (ctx) {
  const x = VIEW_W - 190, y = 128;
  const g = ctx.createRadialGradient(x, y, 8, x, y, 95);
  g.addColorStop(0, 'rgba(255,236,170,0.95)');
  g.addColorStop(0.35, 'rgba(255,214,130,0.5)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, 95, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffe9b0';
  ctx.beginPath(); ctx.arc(x, y, 33, 0, TAU); ctx.fill();
};

Game.prototype.drawClouds = function (ctx) {
  ctx.fillStyle = 'rgba(255,240,235,0.5)';
  for (const cl of this.clouds) {
    const x = cl.x - this.cam.x * 0.35;
    const y = cl.y - this.cam.y * 0.2;
    if (x < -280 || x > VIEW_W + 280) continue;
    const puffs = [[0, 0, 46, 16], [30, 5, 34, 12], [-33, 6, 30, 11], [8, -9, 28, 11]];
    for (const [dx, dy, rx, ry] of puffs) {
      ctx.beginPath();
      ctx.ellipse(x + dx * cl.s, y + dy * cl.s, rx * cl.s, ry * cl.s, 0, 0, TAU);
      ctx.fill();
    }
  }
};

Game.prototype.drawHills = function (ctx) {
  this._hillLayer(ctx, 0.22, VIEW_H * 0.60, 90, 0.0021, '#41386b');
  this._hillLayer(ctx, 0.40, VIEW_H * 0.72, 60, 0.0033, '#544577');
};

/* птичьи стайки: простой «V» с машущими крыльями; живут в экранном
   пространстве (дальний фон — от прокрутки карты почти не зависят) */
Game.prototype.drawBirds = function (ctx) {
  ctx.strokeStyle = 'rgba(42,44,64,0.5)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (const b of this.birds) {
    for (let i = 0; i < b.n; i++) {
      const ox = (i % 3) * 17 - 17 + (i > 2 ? 9 : 0);
      const oy = ((i / 3) | 0) * 11 + (i % 2) * 6;
      const x = b.x + ox;
      const y = b.y + oy + Math.sin(this.time * 1.4 + b.ph + i) * 4;
      if (x < -40 || x > VIEW_W + 40) continue;
      const flap = Math.sin(this.time * 9 + b.ph + i * 1.3) * 3.6;
      ctx.beginPath();
      ctx.moveTo(x - 5, y - flap);
      ctx.quadraticCurveTo(x, y + 2, x + 5, y - flap);
      ctx.stroke();
    }
  }
};

/* дождь: затемнение неба + косые струи в экранном пространстве. Чисто
   визуальный слой — на симуляцию и сеть не влияет; погоду хост передаёт
   в start-сообщении (поле wx), чтобы у обеих сторон был один дождь */
Game.prototype.drawRain = function (ctx) {
  if (this.weather !== 'rain') return;
  const t = this.time;
  ctx.fillStyle = 'rgba(18,24,42,0.22)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.strokeStyle = 'rgba(190,215,240,0.32)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < 130; i++) {
    const sp = 760 + (i % 7) * 90;
    const x = ((i * 197.3 + t * (120 + (i % 5) * 34)) % (VIEW_W + 160)) - 80;
    const y = ((i * 313.7 + t * sp) % (VIEW_H + 120)) - 60;
    const len = 13 + (i % 4) * 4;
    ctx.moveTo(x, y);
    ctx.lineTo(x + this.wind * 3.2, y + len);
  }
  ctx.stroke();
};

/* молнии: зигзаг от туч до цели; форма детерминирована от seed — у хоста
   и гостя одинаковая (seed едет в событии {k:'zap'}). Тает за 0.5 с */
Game.prototype.drawZaps = function (ctx) {
  for (const z of this.zaps) {
    const k = Math.max(0, 1 - z.t / 0.5);
    const rnd = mulberry32(z.seed);
    const segs = 9, TOP = 560;
    const pts = [[z.x, z.y - TOP]];
    for (let i = 1; i <= segs; i++) {
      const tt = i / segs;
      const jx = i === segs ? 0 : (rnd() - 0.5) * 95 * (1 - tt * 0.65);
      pts.push([z.x + jx, z.y - TOP + TOP * tt]);
    }
    ctx.save();
    ctx.globalAlpha = k;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // свечение
    ctx.strokeStyle = 'rgba(150,200,255,0.35)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const q of pts) ctx.lineTo(q[0], q[1]);
    ctx.stroke();
    // ядро
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const q of pts) ctx.lineTo(q[0], q[1]);
    ctx.stroke();
    // пара коротких веток от середины разряда
    for (let b = 0; b < 2; b++) {
      const bi = 3 + b * 3;
      if (bi >= pts.length) continue;
      const bx = pts[bi][0], by = pts[bi][1];
      const dirn = rnd() < 0.5 ? 1 : -1;
      ctx.strokeStyle = 'rgba(220,240,255,' + (0.7 * k).toFixed(3) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + dirn * (26 + rnd() * 30), by + 24 + rnd() * 30);
      ctx.lineTo(bx + dirn * (34 + rnd() * 40), by + 60 + rnd() * 40);
      ctx.stroke();
    }
    ctx.restore();
  }
};

/* телеграф зарядки молнии: пульсирующее электрическое кольцо на точке
   будущего удара — «лёг удар» видно все ZAP_DELAY (рисуют обе стороны:
   zapPending ставится в tryFire и из события zapWarn). Кольцо РАДИАУСА
   поражения схлопывается к центру по мере зарядки (t: ZAP_DELAY→0),
   перекрестие стоит; фаза от this.time — одинакова у обеих сторон и
   замирает на паузе (прецедент пульсации квантового котика) */
/* Луч рейлгана: мгновенный яркий синий прожектор с свечением — тает за
   RAIL_BEAM_T с (b.t). Три слоя (прецедент drawZaps): широкий светящийся
   синий, середина, белое ядро; у дула — световое пятно. Лёгкое мерцание от
   this.time — на паузе замирает вместе с картинкой (конвенция визуала) */
Game.prototype.drawBeams = function (ctx) {
  for (const b of this.beams) {
    const k = Math.max(0, 1 - b.t / RAIL_BEAM_T); // затухание
    const a = k * (0.85 + 0.15 * Math.sin(this.time * 60 + b.x)); // мерцание
    ctx.save();
    ctx.lineCap = 'round';
    // свечение: широкий полупрозрачный синий
    ctx.strokeStyle = 'rgba(74,168,255,' + (0.25 * a).toFixed(3) + ')';
    ctx.lineWidth = 14 * k + 4;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.ex, b.ey); ctx.stroke();
    // середина луча
    ctx.strokeStyle = 'rgba(159,216,255,' + (0.6 * a).toFixed(3) + ')';
    ctx.lineWidth = 6 * k + 2;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.ex, b.ey); ctx.stroke();
    // ядро: белое
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.95 * a).toFixed(3) + ')';
    ctx.lineWidth = 2 + 1.5 * k;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.ex, b.ey); ctx.stroke();
    // световое пятно у дула
    const r = 26 * k + 6;
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
    g.addColorStop(0, 'rgba(232,246,255,' + (0.8 * a).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(74,168,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, TAU); ctx.fill();
    ctx.restore();
  }
};

Game.prototype.drawZapTarget = function (ctx) {
  const z = this.zapPending;
  if (!z) return;
  const zw = WEAPONS.find(q => q.zap);
  const R = zw ? zw.radius : 78;                    // радиус поражения молнии
  const k = clamp((z.t || 0) / ZAP_DELAY, 0, 1);    // 1 → 0: зарядка идёт
  const pulse = 0.5 + 0.5 * Math.sin(this.time * 10); // electric-мерцание
  ctx.save();
  // кольцо зоны удара, сжимающееся к перекрестию
  ctx.strokeStyle = 'rgba(159,208,255,' + (0.35 + 0.4 * pulse).toFixed(3) + ')';
  ctx.lineWidth = 2 + pulse * 1.5;
  ctx.beginPath(); ctx.arc(z.x, z.y, 12 + (R - 12) * k, 0, TAU); ctx.stroke();
  // перекрестие цели
  ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 + 0.35 * pulse).toFixed(3) + ')';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(z.x - 20, z.y); ctx.lineTo(z.x + 20, z.y);
  ctx.moveTo(z.x, z.y - 20); ctx.lineTo(z.x, z.y + 20);
  ctx.stroke();
  ctx.restore();
};

/* океан и подземье (задний план): плотная вода в проливах и тёмные пещеры.
   Рисуется до ландшафта — суша перекрывает слой собой. */
Game.prototype.drawOceanBack = function (ctx) {
  const t = this.terrain;
  if (!t || !t.oceanBack) return;
  ctx.save();
  ctx.translate(Math.round(-this.cam.x + this.shakeX), Math.round(-this.cam.y + this.shakeY));
  ctx.drawImage(t.oceanBack, 0, 0);
  ctx.restore();
};

/* океан (передний план): полупрозрачная тонировка поверх ландшафта —
  затопленные корни островов просвечивают; волнистая кромка только над водой.
  Вызывается внутри world-трансляции, сразу после ландшафта. */
Game.prototype.drawOceanFront = function (ctx) {
  const t = this.terrain;
  if (!t || !t.oceanFront) return;
  ctx.drawImage(t.oceanFront, 0, 0);
  // две бегущие синусоиды — живая кромка (рисуем лишь над водой)
  const wm = t.waterMask;
  ctx.lineWidth = 3;
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass ? 'rgba(255,255,255,0.30)' : 'rgba(190,230,250,0.5)';
    ctx.beginPath();
    const ph = this.time * (pass ? 1.7 : -1.2) + pass * 2.1;
    const wy = OCEAN_Y + 3 + pass * 5;
    const x0 = Math.max(0, Math.floor((this.cam.x - 20) / 12) * 12);
    const x1 = Math.min(WORLD_W - 1, this.cam.x + VIEW_W + 20);
    let pen = false;
    for (let x = x0; x <= x1; x += 12) {
      if (!wm || !wm[wy * WORLD_W + x]) { pen = false; continue; }
      const y = wy + Math.sin(x * 0.02 + ph) * 3;
      if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
};

/* затопление проломанных пещер: растущая вода в полостях, сообщившихся
   с морем. Уровни живут в terrain.floods (растут в terrain.updateFloods —
   обе стороны MP из тех же операций); рисуется полупрозрачной колонной
   по каждому отрезку (ячейки отрезка пусты — поверх скалы ничего не
   ляжет) со светлой качающейся кромкой поверхности; когда область
   полностью заполняется, её закрашивают слои океана и колонна
   исчезает — переход маскирует всплеск пены (game._floodFx). Фаза
   качания от x и this.time — одинакова у обеих сторон и замирает на
   паузе. Вызывается внутри world-трансляции, сразу после тонировки
   океана, до мостов и котов. */
Game.prototype.drawFloodWater = function (ctx) {
  const t = this.terrain;
  if (!t || !t.floods || !t.floods.length) return;
  const depth = t.h - OCEAN_Y;
  for (const f of t.floods) {
    for (const c of f.cols) {
      const x = c[0], yA = c[1], yB = c[2];
      const lev = Math.max(c[3], yA);
      if (lev >= yB + 1) continue;             // отрезок ещё пуст
      const hgt = yB - lev + 1;
      // цвет воды по глубине — та же палитра, что у слоёв океана
      const td = clamp(((lev + yB) / 2 - OCEAN_Y) / depth, 0, 1);
      const r = Math.round(lerp(63, 14, td)), g = Math.round(lerp(143, 63, td)), b = Math.round(lerp(181, 99, td));
      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',0.88)';
      ctx.fillRect(x, lev, 1, hgt);
      // светлая кромка поверхности с лёгким качанием
      const wob = Math.sin(x * 0.21 + this.time * 7) * 1.4;
      ctx.fillStyle = 'rgba(225,245,255,0.7)';
      ctx.fillRect(x, lev + wob - 1, 1, 2);
    }
  }
};

/* деревянный мост: перила и столбики рисуются поверх настила
   (bridgeTop из terrain). Где настил съеден взрывом — там же исчезают
   и перила, картинка остаётся честной. Вызывается внутри
   world-трансляции, после тонировки океана. */
Game.prototype.drawBridge = function (ctx) {
  const t = this.terrain;
  if (!t || !t.bridgeTop) return;
  const bt = t.bridgeTop, w = t.w;
  const x0 = Math.max(0, Math.floor((this.cam.x - 60) / 8) * 8);
  const x1 = Math.min(w - 1, this.cam.x + VIEW_W + 60);
  let x = x0;
  while (x <= x1) {
    if (bt[x] < 0) { x++; continue; }
    let xe = x;
    while (xe + 1 <= x1 && bt[xe + 1] >= 0) xe++;
    // свай нет: мост опирается чисто на береговые откосы (стыки деки
    // с землёй), в воде под пролётом ничего не стоит
    // тень-низ деки и перила вдоль пролёта
    for (let cx = x; cx <= xe; cx++) {
      const top = bt[cx];
      if (!t.isSolid(cx, top + 6)) continue;   // пробоина — перил тут нет
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(cx, top + 12, 1, 3);
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(cx, top - 26, 1, 3);
      if ((cx - x) % 18 === 0) {               // столбик перил
        ctx.fillStyle = '#5d3f24';
        ctx.fillRect(cx, top - 26, 3, 27);
      }
    }
    x = xe + 1;
  }
};

/* частота «дыхания» красной подсветки отказа (Гц) — спокойно предупреждающая */
const BEAM_PULSE_HZ = 1.8;

/* превью стройки: полупрозрачная балка у курсора, повёрнутая beamAng;
   если кот мешает встать — красная подсветка С ПУЛЬСАЦИЕЙ (альфа заправки
   и обводка дышат ~1.8 Гц): отказ «кот на месте» виден ещё ДО клика.
   Пульсация считается от this.time — чисто локальный визуал (превью рисует
   только своя сторона в фазе прицела), протокол не трогает; на паузе
   this.time замирает и пульсация застывает вместе с картинкой. Свободная
   установка — как раньше, статичная серая балка. Внутри world-трансляции,
   после прицельного UI. */
Game.prototype.drawBeamPreview = function (ctx) {
  if (!WEAPONS[this.selectedWeapon].build) return;
  if (this.state !== 'playing' || this.phase !== 'aim') return;
  if (!this.canLocalControl()) return;
  const at = this.beamAt;
  if (!at) return;
  const bad = this.beamBlocked(at.x, at.y, this.beamAng);
  /* фаза дыхания 0..1 — только при отказе; иначе preview статичен */
  const pulse = bad ? 0.5 + 0.5 * Math.sin(this.time * TAU * BEAM_PULSE_HZ) : 0;
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(this.beamAng);
  ctx.globalAlpha = bad ? 0.45 + 0.4 * pulse : 0.7;
  ctx.fillStyle = bad ? '#a05252' : '#8b90a0';
  ctx.fillRect(-BEAM_LEN / 2, -BEAM_TH / 2, BEAM_LEN, BEAM_TH);
  ctx.globalAlpha = bad ? 0.55 + 0.45 * pulse : 0.9;
  ctx.strokeStyle = bad ? 'rgba(255,130,130,0.9)' : 'rgba(28,31,42,0.85)';
  ctx.lineWidth = bad ? 2 + 1.6 * pulse : 2;
  ctx.strokeRect(-BEAM_LEN / 2, -BEAM_TH / 2, BEAM_LEN, BEAM_TH);
  ctx.restore();
};

Game.prototype._hillLayer = function (ctx, par, baseY, amp, freq, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, VIEW_H);
  for (let sx = 0; sx <= VIEW_W; sx += 16) {
    const wx = sx + this.cam.x * par;
    const y = baseY - this.cam.y * par * 0.35
      + Math.sin(wx * freq) * amp
      + Math.sin(wx * freq * 2.7 + 1.3) * amp * 0.4;
    ctx.lineTo(sx, y);
  }
  ctx.lineTo(VIEW_W, VIEW_H);
  ctx.closePath();
  ctx.fill();
};

Game.prototype.drawWindStreaks = function (ctx) {
  const w = this.wind;
  if (Math.abs(w) < 0.6 || this.state === 'menu') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  const dir = Math.sign(w);
  for (let i = 0; i < 7; i++) {
    const y = (i * 137.5 + 40) % (VIEW_H - 120) + 60;
    const speed = 140 + i * 55;
    const span = VIEW_W + 240;
    let x = (this.time * speed + i * 313) % span;
    if (dir < 0) x = span - x;
    x -= 120;
    const len = 55 + (i % 3) * 35;
    const wob = Math.sin(this.time * 2 + i * 2) * 6;
    ctx.beginPath();
    ctx.moveTo(x, y + wob);
    ctx.lineTo(x + len * dir, y + wob + 3);
    ctx.stroke();
  }
  ctx.restore();
};

/* «боль в периферии»: когда кота ЛОКАЛЬНОЙ команды ударило, по краям экрана
   вспыхивает красная виньетка — боль своего кота чувствуется, даже если
   взгляд на прицеле (у кота при этом ещё и мигание, всплывающее «-N»
   и стоны — это к ним).
   Интенсивность следует за hurtT («боль» кота): резкая вспышка в момент
   удара и плавный сход за HURT_T секунд. У симулятора hurtT ставит
   damageCat (и утонение), у наблюдателя MP его выводит падение hp в
   applySnapshot — обе стороны видят одно и то же, протокол не тронут.
   В хот-сите «своя» команда — та, что ходит сейчас (localTeam).
   Рисуется эллиптическим градиентом (нормированные координаты через
   scale): одинаково сильна у всех краёв, центр кадра чистый.
   Верхний слой экранного пространства — поверх дождя и ветра. */
Game.prototype.drawHurtVignette = function (ctx) {
  if (this.state !== 'playing') return;
  const team = this.localTeam();
  let hurt = 0;
  for (const c of this.cats) {
    if (c.team === team && c.hurtT > hurt) hurt = c.hurtT;
  }
  if (hurt <= 0) return;
  const k = clamp(hurt / HURT_T, 0, 1);
  const a = 0.38 * Math.pow(k, 1.25); // вспышка в момент удара, мягкий сход
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(VIEW_W / 2, VIEW_H / 2); // единичный круг → эллипс по краям экрана
  const g = ctx.createRadialGradient(0, 0, 0.42, 0, 0, 1.0);
  g.addColorStop(0, 'rgba(150,16,20,0)');
  g.addColorStop(0.6, 'rgba(150,16,20,' + (a * 0.25).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(118,6,10,' + a.toFixed(3) + ')');
  ctx.fillStyle = g;
  ctx.fillRect(-1.3, -1.3, 2.6, 2.6); // с запасом: углы экрана — за границей эллипса
  ctx.restore();
};

/* Стрелка к СВОЕМУ активному коту у края экрана: мир широк 5200 px, а кадр —
   только его четверть, и камера часто смотрит НЕ на активного кота: на снаряд,
   воронку взрыва (camFree), самолёт развозки (фаза supply), у наблюдателя MP —
   на действие симулятора. Свой кот при этом остаётся вне кадра: в окне отхода
   не видно, где бежишь, при развозке — где твой кот, наблюдатель — где свой
   активный кот (имена над головами и миникарта помогают, но взгляд должен
   оставаться на бою).
   Правило — консервативное («где Я», а не «где враг»): стрелка рисуется,
   только если активный кот принадлежит ЛОКАЛЬНОЙ команде
   (turnTeam === localTeam()). В хот-сите localTeam() = turnTeam, поэтому
   стрелку видят оба игрока — на своего; в ИИ и MP — только на своём ходу.
   Геометрия: позиция клампится в прямоугольник с отступом OFF_ARROW_M от
   краёв кадра, направление — из центра кадра в кота (atan2). Цвет — цвет
   команды (MM_CAT_COL: те же точки миникарты и имена над головами), тёмная
   обводка читается и на ярком небе, и в тёмной пещере (прецедент: имена
   котов, бейдж фьюза мины). «Дыхание» — scale от this.time: фаза
   детерминирована (одинакова у обеих сторон MP), на паузе замирает вместе
   с боем (конвенция визуала: пузыри мыла, кольца полей). Координаты кота и
   камера локальны у обеих сторон — ПРОТОКОЛ НЕ ТРОНУТ; на симуляцию и сеть
   не влияет. Рисуется в экранном пространстве верхним слоем (после виньетки). */
const OFF_ARROW_M = 34;         // отступ стрелки от края кадра, px
const OFF_ARROW_PULSE_HZ = 0.8; // частота «дыхания» стрелки (Гц; прецедент BEAM_PULSE_HZ)

Game.prototype.drawActiveCatArrow = function (ctx) {
  if (this.state !== 'playing' || !this.terrain) return;
  if (this.turnTeam !== this.localTeam()) return; // «где Я», а не «где враг»
  const c = this.activeCat();
  if (!c || !c.alive) return;
  /* экранная позиция кота — тем же трансформатом, что и мир (cam + тряска) */
  const sx = c.x - this.cam.x + (this.shakeX || 0);
  const sy = c.y - this.cam.y + (this.shakeY || 0);
  if (sx >= 0 && sx <= VIEW_W && sy >= 0 && sy <= VIEW_H) return; // кот в кадре — стрелка не нужна
  const px = clamp(sx, OFF_ARROW_M, VIEW_W - OFF_ARROW_M);
  const py = clamp(sy, OFF_ARROW_M, VIEW_H - OFF_ARROW_M);
  const ang = Math.atan2(sy - VIEW_H / 2, sx - VIEW_W / 2);
  const s = 1 + 0.09 * Math.sin(this.time * TAU * OFF_ARROW_PULSE_HZ);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.scale(s, s);
  /* дротик, направленный локально в +x: кончик + хвостовая вырезка */
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-9, -10);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-9, 10);
  ctx.closePath();
  ctx.fillStyle = MM_CAT_COL[c.team] || MM_CAT_COL[0];
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(18,12,10,0.78)';
  ctx.stroke();
  ctx.restore();
};

/* ============================ Миникарта ============================
 * Отдельный маленький канвас в HUD (#minimap, index.html): весь архипелаг,
 * рамка камеры, точки котов (цветом команд), ящики припасов, самолёты
 * (чёрточки по kind) и горящие пятна (лава/огонь). Мир широк 5200 px,
 * а кадр — только его четверть; карта решает, куда идти и где враг.
 * Состояние (коты, ящики, самолёты, лава, камера, ландшафт) локально у
 * обеих сторон MP — ПРОТОКОЛ НЕ ТРОНУТ; гасится вместе с HUD (живёт
 * внутри #hud).
 * Кэш ландшафта перестраивается раз в MM_REBUILD_T секунд игрового времени
 * (на паузе this.time замирает — карта замирает вместе с бойем): кратеры и
 * затопления появляются с небольшой задержкой — для миникарты достаточно.
 * Огонь/лава рисуются ОВЕРЛЕЕМ (меняются каждый ход, кэш их не хранит). */

const MM_REBUILD_T = 0.5;   // период перестройки кэша ландшафта (с игрового времени)
const MM_BG = '#0d1424';   // подложка: небо/пещеры/пустоты — непрозрачная тьма
const MM_WATER_COL = '#274b77';   // цвет проливов/моря (пиксели маски воды)
const MM_CAT_COL = ['#e05555', '#4d8fe0'];  // точки котов — цвета команд (как teamCol в drawCat)
const MM_CRATE_COL = '#ffd479';   // ящики припасов — золотые
const MM_PLANE_SUPPLY_COL = '#ffd479'; // самолёт развозки — золотой (везёт ящик — тот же цвет)
const MM_PLANE_BOMB_COL = '#ff5c5c';   // бомбардировщик — красный (наведён удар; ярче
                                      // красного команды #e05555, чтобы не путать с котом)
const MM_LAVA_COL = '#ff6b35';   // лава — оранжевая (тон тела в drawLavaPatch 255,110,40;
                                 // от красного бомбера #ff5c5c отличается оттенком)
const MM_FIRE_COL = '#ffb042';  // пятно с флагом fire (огнемёт/коктейль) — яркое
                                // янтарное (тон тела 255,176,66); не путать с золотом
                                // ящиков #ffd479 — насыщеннее и темнее
const MM_DROP_PULSE_HZ = 1.1;   // «дыхание» кольца точки сброса развозки (Гц);
                                // фаза от this.time — детерминирована (одинаков у
                                // обеих сторон MP), на паузе замирает (конвенция
                                // визуала: BEAM_PULSE_HZ, OFF_ARROW_PULSE_HZ)

Game.prototype._buildMinimap = function () {
  const t = this.terrain;
  const el = this._mmEl;
  if (!t || !el) return;
  const W = el.width, H = el.height;
  let cv = this._mmCache;
  if (!cv) {
    cv = this._mmCache = document.createElement('canvas');
    cv.width = W; cv.height = H;
  }
  const c = cv.getContext('2d');
  /* Непрозрачная подложка: в прозрачных пикселях кэша (небо, пещеры, пустоты)
     просвечивал бы яркий мир игры за HUD — миникарта должна быть закрытой
     карточкой, а не окном в бой (грабля: полупрозрачный CSS-фон давал крапинчатую
     «грязь» поверх тёмных зон) */
  c.fillStyle = MM_BG;
  c.fillRect(0, 0, W, H);
  /* Вода — из маски (computeWater/updateFloods ведут её на месте; гость
     пересчитывает её локально в fromPNG): по строкам, Runs непрерывных
     ячеек mask=1 в центрах блоков (море — один run на строку, поэтому
     run-заливка дешевле попиксельной и не ломает headless-стабы) */
  const mask = t.waterMask;
  if (mask && t.w && t.h) {
    c.fillStyle = MM_WATER_COL;
    const sx = t.w / W, sy = t.h / H;
    for (let my = 0; my < H; my++) {
      const wy = Math.min(t.h - 1, ((my + 0.5) * sy) | 0);
      const row = wy * t.w;
      let run = -1;
      for (let mx = 0; mx <= W; mx++) {
        const on = mx < W && mask[row + Math.min(t.w - 1, ((mx + 0.5) * sx) | 0)];
        if (on) { if (run < 0) run = mx; }
        else if (run >= 0) { c.fillRect(run, my, mx - run, 1); run = -1; }
      }
    }
  }
  /* Сухая земля — даунскейл канваса ландшафта как есть (воздух прозрачен —
     проступают вода и фон панели); сглаживание смягчает берега */
  if (t.canvas) c.drawImage(t.canvas, 0, 0, W, H);
  this._mmBuiltT = this.time;
  this._mmTerrain = t;
};

Game.prototype.drawMinimap = function () {
  if (this.state !== 'playing') return; // в меню/финале HUD (и миникарта с ним) скрыт
  if (this._mmEl === undefined) this._mmEl = document.getElementById('minimap');
  const el = this._mmEl;
  if (!el) return;
  if (!this._mmCtx) this._mmCtx = el.getContext('2d');
  const c = this._mmCtx;
  const W = el.width, H = el.height;
  /* Кэш: перестройка на НОВОМ ландшафте (новая партия/размер карты) или раз
     в MM_REBUILD_T секунд игрового времени */
  if (!this._mmCache || this._mmTerrain !== this.terrain ||
      this.time - this._mmBuiltT > MM_REBUILD_T) this._buildMinimap();
  if (!this._mmCache) return;
  c.clearRect(0, 0, W, H);
  c.drawImage(this._mmCache, 0, 0);
  const kx = W / WORLD_W, ky = H / WORLD_H;
  /* Рамка камеры — где сейчас взгляд игрока */
  c.strokeStyle = 'rgba(255,255,255,0.75)';
  c.lineWidth = 1;
  c.strokeRect(this.cam.x * kx, this.cam.y * ky, VIEW_W * kx, VIEW_H * ky);
  /* Ящики припасов — золотые точки (падают и лежат — всё видно) */
  c.fillStyle = MM_CRATE_COL;
  for (const cr of this.crates) {
    c.beginPath(); c.arc(cr.x * kx, cr.y * ky, 2, 0, TAU); c.fill();
  }
  /* Огонь и лава — горящие пятна видны с карты: это зоны опасности (котов
     жжёт, грунт под ними оседает слоем земли). Оранжевая точка — лава,
     яркое янтарное — пятно с флагом fire (огнемёт/коктейль; lv.fire приходит
     симулятору от flameIgnite/molotov, наблюдателю — из снапшота, поле lb,
     5-е значение — протокол не тронут). РИСУЮТСЯ ПОД КОТАМИ: опасность не
     затмевает акторов. Оверлейный слой, а не кэш ландшафта: lavas меняются
     каждый ход, а кэш перестраивается раз в MM_REBUILD_T */
  for (const lv of this.lavas) {
    c.fillStyle = lv.fire ? MM_FIRE_COL : MM_LAVA_COL;
    c.beginPath(); c.arc(lv.x * kx, lv.y * ky, 2, 0, TAU); c.fill();
  }
  /* Коты — точки цветом команды; активный кот — белое кольцо */
  const act = this.activeCat();
  for (const cat of this.cats) {
    if (!cat.alive) continue;
    c.fillStyle = MM_CAT_COL[cat.team] || MM_CAT_COL[0];
    c.beginPath(); c.arc(cat.x * kx, cat.y * ky, 2.5, 0, TAU); c.fill();
    if (cat === act) {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1;
      c.beginPath(); c.arc(cat.x * kx, cat.y * ky, 4.5, 0, TAU); c.stroke();
    }
  }
  /* Метка точки сброса развозки: пока самолёт в пути — золотое ПОЛОЕ кольцо у x
     точки сброса: место приземления ящика известно с рождения самолёта
     (SUPPLY_FLY_T 2 с), а чёрточка самолёта показывает лишь, ГДЕ машина —
     без метки игрок узнаёт место только после сброса (тост + золотая точка).
     Кольцо рисует ПОД чёрточкой самолёта; после сброса метка исчезает (хост
     шлёт −1 — падающий ящик уже виден точкой). Источники x: симулятор —
     pl.drops[pl.done]; наблюдатель — dropX из снапшота (8-е поле pl; applySnapshot
     пишет его, старый хост без поля → метки нет). У y — МЕСТНЫЙ грунт через
     groundY (на PNG-карте гостя пиксельные данные есть — работает; ящик ложится
     на первый твёрдый пиксель под самолётом, мосты/свесы входят честно);
     грунта нет (пролив/пропасть) — ватерлиния OCEAN_Y (ящик тонет там же) */
  for (const pl of this.planes) {
    if (pl.kind !== 'supply') continue;
    const dx = (pl.drops && pl.done < pl.drops.length) ? pl.drops[pl.done] : pl.dropX;
    if (dx === undefined || dx === null || dx < 0) continue;
    const gyRaw = this.terrain ? this.terrain.groundY(dx, pl.y, WORLD_H - pl.y) : null;
    const gy = gyRaw === null || gyRaw === undefined ? OCEAN_Y : gyRaw;
    c.save();
    c.globalAlpha = 0.65 + 0.35 * Math.sin(this.time * TAU * MM_DROP_PULSE_HZ);
    c.strokeStyle = MM_CRATE_COL;
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(dx * kx, gy * ky, 4, 0, TAU); c.stroke();
    c.fillStyle = MM_CRATE_COL;
    c.beginPath(); c.arc(dx * kx, gy * ky, 1.2, 0, TAU); c.fill();
    c.restore();
  }
  /* Самолёты — короткие горизонтальные чёрточки цветом по kind: развозка
     золотая (везёт ящик — цвет как у ящиков), бомбардировщик красная
     (наведён авиаудар). Летят оба только по горизонтали (vx горизонтален),
     поэтому чёрточка без поворота; чёрточка, а не точка — чтобы не путать
     с точками котов/ящиков. Наблюдатель MP: kind приходит из снапшота
     (поле pl, applySnapshot собирает 'supply'/'bomb') — карта работает
     у обеих сторон; поле pl расширено 8-м значением (x точки сброса —
     см. метку выше), обратно совместимо в обе стороны. Самолёт может родиться
     за краем карты (у края мира) — канвас обрежет, падений нет */
  for (const pl of this.planes) {
    c.fillStyle = pl.kind === 'supply' ? MM_PLANE_SUPPLY_COL : MM_PLANE_BOMB_COL;
    c.fillRect(pl.x * kx - 2.5, pl.y * ky - 1, 5, 2);
  }
};

/* Метка точки сброса развозки НА САМОМ ПОЛЕ (идея бэклога №54): миникартное
   кольцо (248×72 на карту 5200 px) замечают не все, и ящик «приземляется
   в другом углу» без предупреждения — пока самолёт В ПУТИ, в МИРЕ рисуется
   пульсирующее золотое кольцо у x сброса на местном грунте. Тот же язык,
   что у миникартного кольца: радиус + «дыхание» альфы от this.time
   (детерминировано — одинакова у обеих сторон MP, на паузе замирает;
   частота та же, что у MM_DROP_PULSE_HZ — кольца двух карт пульсируют
   в такт). Источники x те же, что у миникарты: симулятор — pl.drops[pl.done],
   наблюдатель — dropX из снапшота (поле есть с 1.0.28) — обе стороны рисуют,
   ПРОТОКОЛ НЕ ТРОНУТ. y — местный грунт через groundY (на PNG-карте гостя
   пиксельные данные есть — работает; ящик ложится на первый твёрдый пиксель
   под самолётом, мосты/свесы входят честно); грунта нет (пролив/пропасть) —
   ватерлиния OCEAN_Y (ящик тонет там же). Тёмная подложка делает кольцо
   читаемым на любом фоне (яркое небо / тёмная пещера; прецедент: тёмная
   обводка имён котов и бейджей). Отсечение по кадру камеры: за кадром
   метка не рисуется. После сброса кольцо исчезает (падающий ящик уже
   виден), бомбардировщику метка не нужна (kind не 'supply' / dropX −1).
   Вызывается из render() в world-транслейте ПОСЛЕ drawBridge и ДО котов. */
const DROP_MARK_R = 11;          // радиус(world) золотого кольца метки, px
const DROP_MARK_PULSE_HZ = 1.1;  // «дыхание», Гц — та же конвенция, что MM_DROP_PULSE_HZ

Game.prototype.drawDropMarker = function (ctx) {
  if (this.state !== 'playing') return;
  for (const pl of this.planes) {
    if (pl.kind !== 'supply') continue;
    const dx = (pl.drops && pl.done < pl.drops.length) ? pl.drops[pl.done] : pl.dropX;
    if (dx === undefined || dx === null || dx < 0) continue;
    if (dx < this.cam.x - 60 || dx > this.cam.x + VIEW_W + 60) continue; // за кадром
    const gyRaw = this.terrain ? this.terrain.groundY(dx, pl.y, WORLD_H - pl.y) : null;
    const gy = gyRaw === null || gyRaw === undefined ? OCEAN_Y : gyRaw;
    ctx.save();
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(this.time * TAU * DROP_MARK_PULSE_HZ);
    /* Тёмная подложка: золото на ярком небе и на тёмной пещере — оба фона
       требуют контраста (один штрих шире золотого, тот же центр) */
    ctx.strokeStyle = 'rgba(18,12,10,0.55)';
    ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.arc(dx, gy, DROP_MARK_R, 0, TAU); ctx.stroke();
    ctx.strokeStyle = MM_CRATE_COL;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(dx, gy, DROP_MARK_R, 0, TAU); ctx.stroke();
    ctx.fillStyle = MM_CRATE_COL;
    ctx.beginPath(); ctx.arc(dx, gy, 2.5, 0, TAU); ctx.fill();
    ctx.restore();
  }
};

/* Дротик у края экрана — комплемент мирового кольца (идея №54): во время полёта
   развозки камера ведёт самолёт ВЫСОКО в небе, а грунт с мировым кольцом почти
   всегда НИЖЕ кадра (замер: поверхность выше 720 px — лишь ~0.7% сухих
   колонок), да и точка сброса часто впереди самолёта по горизонтали — кольцо
   на грунте невидимо. По конвенции drawActiveCatArrow: точка В кадре — дротика
   нет (его мировое кольцо видно); иначе — золотой дротик (цвет ящиков, не команды)
   у края с тем же отступом OFF_ARROW_M, направление — из центра кадра в точку,
   «дыхание» — scale от this.time на ЧАСТОТЕ МИРОВОГО КОЛЬЦА (DROP_MARK_PULSE_HZ —
   метки пульсируют в такт; фаза детерминирована, обе стороны MP синхронны,
   на паузе замирает). Источники dx/gy те же, что у кольца (симулятор —
   pl.drops[pl.done], наблюдатель — dropX снапшота); ПРОТОКОЛ НЕ ТРОНУТ.
   Вызывается из render() в экранном пространстве после drawActiveCatArrow. */
Game.prototype.drawDropEdgeMark = function (ctx) {
  if (this.state !== 'playing') return;
  for (const pl of this.planes) {
    if (pl.kind !== 'supply') continue;
    const dx = (pl.drops && pl.done < pl.drops.length) ? pl.drops[pl.done] : pl.dropX;
    if (dx === undefined || dx === null || dx < 0) continue;
    const gyRaw = this.terrain ? this.terrain.groundY(dx, pl.y, WORLD_H - pl.y) : null;
    const gy = gyRaw === null || gyRaw === undefined ? OCEAN_Y : gyRaw;
    /* экранная позиция точки — тем же трансформатом, что и мир (cam + тряска) */
    const sx = dx - this.cam.x + (this.shakeX || 0);
    const sy = gy - this.cam.y + (this.shakeY || 0);
    if (sx >= 0 && sx <= VIEW_W && sy >= 0 && sy <= VIEW_H) continue; // точка в кадре — видно мировое кольцо
    const px = clamp(sx, OFF_ARROW_M, VIEW_W - OFF_ARROW_M);
    const py = clamp(sy, OFF_ARROW_M, VIEW_H - OFF_ARROW_M);
    const ang = Math.atan2(sy - VIEW_H / 2, sx - VIEW_W / 2);
    const s = 1 + 0.09 * Math.sin(this.time * TAU * DROP_MARK_PULSE_HZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.scale(s, s);
    /* дротик, направленный локально в +x (та же фигура, что у drawActiveCatArrow) */
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-9, -10);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fillStyle = MM_CRATE_COL;   // золото ящиков — НЕ цвет команды (это не «свой/чужой»)
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(18,12,10,0.78)';
    ctx.stroke();
    ctx.restore();
  }
};

/* Дротик у края экрана к ПРИЗЕМЛИВШЕМУСЯ ящику (идея №67): миникарта (1.0.20)
   показывает золотую точку ящика, а поле — только когда ящик в кадре: на карте
   5200 px ящик на другом конце острова в фазе прицела легко пропустить, а
   камера в это время держит кота/снаряд/воронку. По конвенции дротиков
   (drawActiveCatArrow 1.0.27, drawDropEdgeMark 1.0.41): ящик В кадре — дротика
   нет (виден сам сундук с ореолом); есть приземлившийся ящик ВНЕ кадра —
   золотой дротик (цвет ящиков MM_CRATE_COL — тот же язык, что у метки сброса
   и точки миникарты) у края с отступом OFF_ARROW_M, направление — из центра
   кадра в ящик, «дыхание» — scale от this.time на частоте золотых меток
   (DROP_MARK_PULSE_HZ — пульсация в такт; фаза детерминирована, обе стороны MP
   синхронны, на паузе замирает). Ящиков несколько — дротик к БЛИЖАЙШЕМУ к
   центру кадра из внекадровых; в кадр во время показа — дротик переключается
   на следующий. НЕ цель по себе: мимик тоже получает дротик (зуб виден вблизи,
   решение о подходе — за игроком), золотой — так же (сам сундук рисует ореол).
   Падающий ящик (без landed) дротика не получает — его путь указывает метка
   сброса (кольцо + свой дротик); после приземления роль переходит этому.
   Источники — тот же массив crates: симулятор ведёт физику, наблюдатель лерпит
   снапшотом `sc` (поля не тронуты — ПРОТОКОЛ НЕ ТРОНУТ; позиции ящиков и
   камера локальны у обеих сторон). ИИ не мешает: ящики уже цель _aiCrate.
   Вызывается из render() в экранном пространстве после drawDropEdgeMark. */
Game.prototype.drawCrateEdgeMark = function (ctx) {
  if (this.state !== 'playing' || !this.crates || !this.crates.length) return;
  /* из ВНЕкадровых приземлившихся — ближайший к центру кадра (квадраты:
     корень не нужен, сравнение эквивалентно) */
  let bx = 0, by = 0, found = false, bestD = Infinity;
  for (const cr of this.crates) {
    if (!cr.landed) continue;
    /* экранная позиция ящика — тем же трансформатом, что и мир (cam + тряска) */
    const sx = cr.x - this.cam.x + (this.shakeX || 0);
    const sy = cr.y - this.cam.y + (this.shakeY || 0);
    if (sx >= 0 && sx <= VIEW_W && sy >= 0 && sy <= VIEW_H) continue; // ящик в кадре
    const dx = sx - VIEW_W / 2, dy = sy - VIEW_H / 2;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; bx = sx; by = sy; found = true; }
  }
  if (!found) return;
  const px = clamp(bx, OFF_ARROW_M, VIEW_W - OFF_ARROW_M);
  const py = clamp(by, OFF_ARROW_M, VIEW_H - OFF_ARROW_M);
  const ang = Math.atan2(by - VIEW_H / 2, bx - VIEW_W / 2);
  const s = 1 + 0.09 * Math.sin(this.time * TAU * DROP_MARK_PULSE_HZ);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.scale(s, s);
  /* дротик, направленный локально в +x (та же фигура, что у drawActiveCatArrow
     и drawDropEdgeMark) */
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-9, -10);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-9, 10);
  ctx.closePath();
  ctx.fillStyle = MM_CRATE_COL;   // золото ящиков — НЕ цвет команды (это не «свой/чужой»)
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(18,12,10,0.78)';
  ctx.stroke();
  ctx.restore();
};

/* ============================ Косметика: шляпы ============================
 * drawHatOn рисует шляпу на голове кота: голова в (hx, hy) радиусом 10 —
 * те же координаты, что в drawCat (вызывается уже в translate/scale кота).
 * kind — индекс в HATS; col — цвет команды (кепка/бант). Превью в меню
 * (main.js) зовёт ту же функцию — шляпа в выборе и на коте идентична.
 * Индекс шляпы команды едет в start-сообщении (hats), гость повторяет. */

const HATS = [
  { name: 'Без шляпы' },
  { name: 'Цилиндр' },
  { name: 'Кепка' },
  { name: 'Шлем викинга' },
  { name: 'Корона' },
  { name: 'Нимб' },
  { name: 'Рожки' },
  { name: 'Колпак' },
  { name: 'Каска' },
  { name: 'Шляпа-вертолёт' },
  { name: 'Ушанка' },
  { name: 'Бант' },
];

function drawHatOn(ctx, kind, t, hx, hy, col) {
  if (!kind) return;
  col = col || '#e05555';
  ctx.save();
  switch (kind | 0) {
    case 1: { // цилиндр
      ctx.fillStyle = '#23252e';
      ctx.beginPath(); ctx.ellipse(hx, hy - 10, 12.5, 3.2, 0, 0, TAU); ctx.fill();
      ctx.fillRect(hx - 7.5, hy - 25, 15, 15);
      ctx.beginPath(); ctx.ellipse(hx, hy - 25, 7.5, 2.2, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = col;
      ctx.fillRect(hx - 7.5, hy - 14.5, 15, 3.5);
      break;
    }
    case 2: { // кепка
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(hx, hy - 8, 9.5, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(hx + 8, hy - 8.5, 7, 2.4, -0.15, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(hx, hy - 17.5, 1.8, 0, TAU); ctx.fill();
      break;
    }
    case 3: { // шлем викинга с рогами
      ctx.fillStyle = '#f2eee4';
      ctx.beginPath();
      ctx.moveTo(hx - 9, hy - 10);
      ctx.quadraticCurveTo(hx - 17, hy - 14, hx - 15, hy - 23);
      ctx.quadraticCurveTo(hx - 12, hy - 16, hx - 5.5, hy - 12.5);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(hx + 9, hy - 10);
      ctx.quadraticCurveTo(hx + 17, hy - 14, hx + 15, hy - 23);
      ctx.quadraticCurveTo(hx + 12, hy - 16, hx + 5.5, hy - 12.5);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8f97a6';
      ctx.beginPath(); ctx.arc(hx, hy - 6, 10.5, Math.PI, 0); ctx.fill();
      ctx.fillRect(hx - 10.5, hy - 7, 21, 3.4);
      ctx.fillStyle = '#6e7686';
      ctx.fillRect(hx - 1.5, hy - 6, 3, 7);
      break;
    }
    case 4: { // корона
      ctx.fillStyle = '#ffcf4d';
      ctx.beginPath();
      ctx.moveTo(hx - 8, hy - 9);
      ctx.lineTo(hx - 8, hy - 18);
      ctx.lineTo(hx - 4, hy - 13);
      ctx.lineTo(hx, hy - 19.5);
      ctx.lineTo(hx + 4, hy - 13);
      ctx.lineTo(hx + 8, hy - 18);
      ctx.lineTo(hx + 8, hy - 9);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e05555';
      ctx.beginPath(); ctx.arc(hx, hy - 11.5, 1.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4d8fe0';
      ctx.beginPath(); ctx.arc(hx - 5, hy - 11, 1.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + 5, hy - 11, 1.2, 0, TAU); ctx.fill();
      break;
    }
    case 5: { // нимб: парит над головой и покачивается
      const bob = Math.sin(t * 2.5) * 1.6;
      ctx.strokeStyle = 'rgba(255,240,180,0.4)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(hx, hy - 21 + bob, 8, 2.6, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,120,0.95)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(hx, hy - 21 + bob, 8, 2.6, 0, 0, TAU); ctx.stroke();
      break;
    }
    case 6: { // рожки
      ctx.fillStyle = '#d43d3d';
      ctx.beginPath();
      ctx.moveTo(hx - 8.5, hy - 7.5);
      ctx.quadraticCurveTo(hx - 12.5, hy - 15, hx - 7, hy - 19);
      ctx.quadraticCurveTo(hx - 6, hy - 13, hx - 3, hy - 9.5);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(hx + 8.5, hy - 7.5);
      ctx.quadraticCurveTo(hx + 12.5, hy - 15, hx + 7, hy - 19);
      ctx.quadraticCurveTo(hx + 6, hy - 13, hx + 3, hy - 9.5);
      ctx.closePath(); ctx.fill();
      break;
    }
    case 7: { // колпак с помпоном
      ctx.fillStyle = '#7db4ff';
      ctx.beginPath();
      ctx.moveTo(hx - 7, hy - 9.5);
      ctx.lineTo(hx + 2, hy - 26);
      ctx.lineTo(hx + 7, hy - 8.5);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffd479';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hx - 4.8, hy - 13.5); ctx.lineTo(hx + 4.6, hy - 12.8);
      ctx.moveTo(hx - 2.4, hy - 18.5); ctx.lineTo(hx + 2.8, hy - 17.8);
      ctx.stroke();
      ctx.fillStyle = '#ff8fb3';
      ctx.beginPath(); ctx.arc(hx + 2, hy - 27, 3, 0, TAU); ctx.fill();
      break;
    }
    case 8: { // строительная каска
      ctx.fillStyle = '#ffcf3d';
      ctx.beginPath(); ctx.arc(hx, hy - 8, 9.5, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(hx, hy - 8, 12.5, 2.6, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#e0a81e';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(hx, hy - 17.4); ctx.lineTo(hx, hy - 8); ctx.stroke();
      break;
    }
    case 9: { // шляпа-вертолёт: лопасти «крутятся» сжатием по горизонтали
      ctx.fillStyle = '#66bb6a';
      ctx.beginPath(); ctx.arc(hx, hy - 9, 8.5, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = '#43804a';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(hx, hy - 17); ctx.lineTo(hx, hy - 22); ctx.stroke();
      ctx.save();
      ctx.translate(hx, hy - 22);
      ctx.scale(Math.cos(t * 9), 1);
      ctx.fillStyle = '#e05555';
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 2, 0, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffcf3d';
      ctx.beginPath(); ctx.arc(hx, hy - 22, 1.6, 0, TAU); ctx.fill();
      break;
    }
    case 10: { // ушанка
      ctx.fillStyle = '#8a5d3b';
      ctx.beginPath(); ctx.arc(hx, hy - 7, 10.5, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#d9c6b0';
      ctx.beginPath(); ctx.ellipse(hx, hy - 8, 11, 3, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#8a5d3b';
      ctx.beginPath(); ctx.ellipse(hx - 10, hy - 2.5, 3.4, 5.5, 0.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(hx + 10, hy - 2.5, 3.4, 5.5, -0.2, 0, TAU); ctx.fill();
      break;
    }
    case 11: { // бант на боку головы
      const bx = hx - 6, by = hy - 13;
      ctx.fillStyle = '#ff8fb3';
      ctx.beginPath();
      ctx.moveTo(bx, by); ctx.lineTo(bx - 8, by - 5); ctx.lineTo(bx - 7, by + 4);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx, by); ctx.lineTo(bx + 1, by - 9); ctx.lineTo(bx + 6.5, by - 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e86d99';
      ctx.beginPath(); ctx.arc(bx, by, 2.2, 0, TAU); ctx.fill();
      break;
    }
    default: break;
  }
  ctx.restore();
}

/* ==================== Оружие в лапах (сидящий кот) ====================
   Неподвижный активный кот садится на задницу (sitT анимирует
   game._updateHold) и держит оружие; пошёл шагом — встаёт. Своя команда
   держит СВОЙ выбор (selectedWeapon + aim); враг держит foeAim — в MP он
   едет снапшотом (поля sw/aa/ap), в режиме ИИ блокировку выстрела ставит
   aiLockAim за AI_AIM_T с до выстрела: враг виден как живой игрок, его
   ствол идёт за его прицелом. Классы
   (weaponHoldKind в game.js): 'throw' — метательное «как есть» в лапе (замах
   при наборе силы, бросковый жест после отпуска); 'tube' — плечная труба
   базукиного типа с закраинами (свой цвет каждому оружию); 'gun' — нормальная
   пушка (пулемёт/огнемёт/рейлган); 'radio' — рация с антенной для вызова
   авиаударов. Стволы идут за прицелом (в зеркальном пространстве кота, с
   клампом — не смотрят сквозь тело) и «поднимаются» вместе с sitT */

const HOLD_ARM_LEN = 10.5;   // длина руки (плечо → лапа), px
const HOLD_ARM_REST = -0.35; // угол руки в покое (вперёд, чуть вверх)
const HOLD_ARM_WIND = -2.5;  // полный замах — кисть над головой, сзади
const HOLD_AIM_MIN = -1.35;  // кламп ствола (рад, локальное пространство):
const HOLD_AIM_MAX = 0.35;   // не вниз в грунт и не за спину

/* Цвета труб базукиного типа по ключу оружия (fallback — базука):
   базука — армейская олива, рыбомёт — синий, флак — серый с золотыми
   закраинами, артобстрел — тёмно-вишнёвый с золотыми закраинами */
const TUBE_SKINS = {
  bazooka: { body: '#5f7a3d', dark: '#42552a', ring: '#93b264', sight: '#2e3a1e' },
  fishgun: { body: '#3f6fa8', dark: '#2b4d78', ring: '#8ab4e2', sight: '#1e3350' },
  flak:    { body: '#6b6f78', dark: '#41454e', ring: '#d7a84e', sight: '#292c33' },
  arty:    { body: '#94433c', dark: '#6b2c27', ring: '#d9a441', sight: '#4a1f1b' },
};

/* Угол прицела в зеркальном пространстве кота (+x — куда смотрит кот):
   при face = -1 всё рисуется под scale(-1, …), поэтому мирный угол
   разворачивается обратно (π − a) и нормализуется; кламп — ствол не смотрит
   сквозь тело и в грунт (целился назад — труба встанет вверх-вперёд).
   angle — свой aim.angle либо прицел врага (foeAim.a) */
Game.prototype._holdAimAngle = function (c, angle) {
  let la = c.face === 1 ? angle : Math.PI - angle;
  la = Math.atan2(Math.sin(la), Math.cos(la));
  return clamp(la, HOLD_AIM_MIN, HOLD_AIM_MAX);
};

/* Рука: от (x1,y1) к лапе (x2,y2) + подушечка лапы (цвет — как лапки) */
Game.prototype._holdArm = function (ctx, furD, x1, y1, x2, y2) {
  ctx.strokeStyle = furD; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.fillStyle = furD;
  ctx.beginPath(); ctx.arc(x2, y2, 2.6, 0, TAU); ctx.fill();
};

/* ============================ Тень кота на грунте ============================
 * У котов не было тени под ногами: в прыжках, откидках и подбросах пружиной
 * (vy −800 — подъём ~356 px) высоту не за что оценить, а над пропастью/океаном
 * тяжело понять, где кот приземлится. Теперь: мягкий тёмный эллипс на МЕСТНОЙ
 * поверхности под котом — луч вниз terrain.groundY от лап (склон, настил моста,
 * пол пещеры входят честно), размер и альфа гаснут с высотой (у земли — широкий
 * и тёмный, у предела — уже невидимый). Грунта нет в окне поиска (океан/пропасть)
 * — тени НЕТ (прецедент: идея №58 бэклога — тень падающего ящика). Грунт НИЖЕ ватерлинии,
 * а кот ВЫШЕ неё — тень легла бы в море/пролив (морское дно — твёрдый грунт):
 * тоже пропускаем; в сухой пещере ниже ватерлинии тень сохраняется (кот и пол
 * ниже — тьма пещеры тени не мешает). Мёртвых не рисуем. Отсечение по окну
 * камеры ±60 px. Картинка — чистая функция (позиция + ландшафт): this.time НЕ
 * читается, обе стороны MP рисуют одинаково из своих же позиций (коты лерпят
 * снапшотом — тени тоже); ПРОТОКОЛ НЕ ТРОНУТ. Вызывается из render() в
 * world-трансляции ПОСЛЕ скользких слоёв и ДО drawCats (тень — под котами). */
const CAT_SHADOW_PROBE = 420;  // окно поиска грунта вниз от лап, px (дальше тень всё равно невидима)
const CAT_SHADOW_MAX_H = 340;  // высота, на которой тень полностью гаснет, px
const CAT_SHADOW_A = 0.28;     // альфа тени у самой земли
const CAT_SHADOW_RX0 = 14;     // радиус тени у земли, px (ширина кота: r = 15)
const CAT_SHADOW_RX1 = 8;      // радиус тени на пределе гашения, px

Game.prototype.drawCatShadows = function (ctx) {
  const t = this.terrain;
  if (!t) return;
  const x0 = this.cam.x - 60, x1 = this.cam.x + VIEW_W + 60;
  for (const c of this.cats) {
    if (!c.alive) continue;
    if (c.x < x0 || c.x > x1) continue; // за кадром
    const feet = c.y + c.r;
    const gy = t.groundY(c.x, feet + 1, CAT_SHADOW_PROBE);
    if (gy === null || gy === undefined) continue; // океан/пропасть — тени нет
    if (feet < OCEAN_Y && gy > OCEAN_Y) continue;  // тень легла бы в воду
    const h = clamp(gy - feet, 0, CAT_SHADOW_MAX_H);
    const k = 1 - h / CAT_SHADOW_MAX_H; // 1 — у земли, 0 — на пределе гашения
    const a = CAT_SHADOW_A * k;
    if (a < 0.02) continue;
    const rx = CAT_SHADOW_RX1 + (CAT_SHADOW_RX0 - CAT_SHADOW_RX1) * k;
    ctx.fillStyle = 'rgba(12,9,18,' + a.toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(c.x, gy + 1, rx, rx * 0.32, 0, 0, TAU);
    ctx.fill();
  }
};

Game.prototype.drawCats = function (ctx) {
  for (const c of this.cats) {
    if (!c.alive) continue;
    this.drawCat(ctx, c);
    if (c.sleeping) {          // спящий: Zzz парит над головой
      const bob = Math.sin(this.time * 2.2 + c.idx * 1.7) * 3;
      ctx.font = '17px serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(217,194,255,0.95)';
      ctx.fillText('Zzz', c.x + 12, c.y - 30 + bob);
    }
    /* испуг у взрыва: «!» вспыхивает и тает (текст — ВНЕ зеркального
       трансформата кота, прецедент Zzz) */
    if (c.startleT > 0 && !c.sleeping) {
      const k = clamp(c.startleT / CAT_STARTLE_T, 0, 1);
      ctx.font = 'bold 17px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,232,130,' + (0.95 * Math.min(1, k * 2.5)).toFixed(2) + ')';
      ctx.fillText('!', c.x + 17, c.y - 32 - (1 - k) * 7);
    }
    /* шипит врагу: «ш-ш-ш!» пульсирует у пасти (тише и мельче Zzz) */
    if ((c.hiss || 0) > 0.45 && !c.sleeping) {
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      const a = 0.5 + 0.35 * Math.sin(this.time * 13 + c.idx * 2.3);
      ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
      ctx.fillText('ш-ш-ш!', c.x + c.face * 24, c.y - 30);
    }
    /* Имя над головой: в бою 5×5 на карте 5200 px своих и чужих различаешь
       только по цвету команды и шляпе — в сгущении боя (дым, лава, испуг) и
       в хот-сите непонятно, чей кот где. Имена одинаковы у обеих сторон MP
       (spawnCats из start-сообщения) — протокол не тронут, чистый визуал.
       Цвет — цвет команды (MM_CAT_COL, как точки миникарты), тёмная обводка
       делает текст читаемым и на небе, и в тёмной пещере (прецедент: бейдж
       фьюза мины); текст — ВНЕ зеркального трансформата кота (прецедент Zzz).
       Высота — НАД всем верхним стеком кота (drawCatOverhead: hp-полоска
       c.y-32..-26, золотая стрелка активного кота качается в c.y-57..-40,
       Zzz/«!»/«ш-ш-ш!» до c.y-45..-51): базовая линия c.y-62, чтобы имя не
       перекрещивалось ни с одним маркером. Пустое имя — пропуск (защитный
       guard: spawnCats имена всегда проставляет). */
    if (c.name) {
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(18,12,10,0.78)';
      /* бэклог №47: hp кота числом к имени (реальный hp, не hpGhost;
         округление + защита от отрицательных; эмодзи нет — прецедент жука) */
      const label = c.name + ' · ' + Math.max(0, Math.round(c.hp));
      ctx.strokeText(label, c.x, c.y - 62);
      ctx.fillStyle = MM_CAT_COL[c.team] || MM_CAT_COL[0];
      ctx.fillText(label, c.x, c.y - 62);
    }
  }
};

/* Векторный ранец на спине кота. Рисуется ВНУТРИ зеркального преобразования
   drawCat: локальный X поэтому умножаем на face при направлении факела.
   Эмодзи для canvas ненадёжны, поэтому backpack и пламя — простые формы. */
function drawJetpackOnCat(ctx, c, t) {
  ctx.save();
  ctx.translate(-12, 2);
  ctx.fillStyle = '#354154';
  ctx.fillRect(-5, -9, 10, 18);
  ctx.fillStyle = '#596b82';
  ctx.fillRect(-4, -8, 3, 15);
  ctx.strokeStyle = '#202938';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-5, -9, 10, 18);
  ctx.fillStyle = '#e0a44e';
  ctx.fillRect(-4, -5, 8, 3);
  ctx.fillStyle = '#202938';
  ctx.fillRect(-3, 8, 6, 3);
  const wx = Number(c.jetThrustX) || 0, wy = Number(c.jetThrustY) || 0;
  const len = Math.hypot(wx, wy);
  if (c.jetActive && c.jetFuel > 0 && len > 0) {
    /* факел направлен ПРОТИВ вектора тяги; пульсация детерминирована time */
    const fx = -(wx / len) * c.face, fy = -(wy / len);
    const flicker = 2 + Math.sin(t * 31 + c.x * 0.07) * 1.5;
    ctx.strokeStyle = 'rgba(255,126,45,0.72)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx * 5, fy * 5 + 8); ctx.lineTo(fx * (13 + flicker), fy * (13 + flicker) + 8); ctx.stroke();
    ctx.strokeStyle = '#ffe59a';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(fx * 5, fy * 5 + 8); ctx.lineTo(fx * (10 + flicker), fy * (10 + flicker) + 8); ctx.stroke();
  }
  ctx.restore();
}

Game.prototype.drawCat = function (ctx, c) {
  const t = this.time;
  let furCol = c.team === 0 ? '#e8a24c' : '#9aa0ad';
  let furDark = c.team === 0 ? '#c9823a' : '#767c89';
  let bellyCol = c.team === 0 ? '#f7d9ae' : '#ccd1da';
  let eyeCol = '#2e2418'; // цвет глаз (на чёрной шерсти тёмные не читались)
  let lidCol = '#33261a'; // цвет линий закрытых/спящих глаз
  const teamCol = c.team === 0 ? '#e05555' : '#4d8fe0';
  /* «Имена-легенды» (skinForName в game.js): 1 — «Бегемот» (отряд чёрный,
     глаза янтарные), 2 — «Матроскин» (серый с тёмными полосками — их рисуют
     блоки тела и головы ниже) */
  if (c.skin === 1) { furCol = '#33313a'; furDark = '#201e26'; bellyCol = '#4a4753'; eyeCol = '#e2a83e'; lidCol = '#a79fb5'; }
  else if (c.skin === 2) { furCol = '#a0a6b2'; furDark = '#5f6573'; bellyCol = '#d3d8e0'; }

  ctx.save();
  /* отдача тяжёлого выстрела: кот дёргается назад против направления выстрела
     и плавно возвращается (чистый визуал — позиции и физику не трогает) */
  let rcx = 0, rcy = 0;
  if (c.recoilT > 0) {
    const rp = c.recoilT / RECOIL_T;
    rcx = -Math.cos(c.recoilA) * 6 * rp;
    rcy = -Math.sin(c.recoilA) * 4 * rp;
  }
  ctx.translate(c.x + rcx, c.y + rcy);
  /* скользкое мыло: кот заваливается на сторону скольжения и побалтывает —
     как будто теряет лапы под собой (чистый визуал; физика — в game.js).
     Ось вращения — лапы; угол в мировых координатах (от переворота по face
     не зависит): едет вправо — заваливается вправо */
  if (c.slipT > 0 && c.onGround) {
    ctx.translate(0, 14);
    ctx.rotate(clamp(c.vx / 900, -0.2, 0.2) + Math.sin(t * 26) * 0.03);
    ctx.translate(0, -14);
  }
  if (c.hurtT > 0 && ((t * 18) | 0) % 2 === 0) ctx.globalAlpha = 0.5;
  /* squash & stretch: при приземлении кот приседает (pivot — лапки),
     в быстром падении — вытягивается; анимация делает бой живым */
  let sqx = 1, sqy = 1;
  if (c.squashT > 0) { const q = c.squashT / 0.18; sqy = 1 - 0.26 * q; sqx = 1 + 0.2 * q; }
  else if (!c.onGround && c.vy > 420) { const q = clamp((c.vy - 420) / 700, 0, 1); sqy = 1 + 0.1 * q; sqx = 1 - 0.07 * q; }
  ctx.translate(0, 14);
  ctx.scale(c.face * sqx, sqy);
  ctx.translate(0, -14);

  /* Посадка на задницу (оружие в лапах): s — сглаженный sitT (0 — стоит на
     лапах, 1 — сидит). Поза интерполируется стоя→сидя: корпус садится ниже
     и отклоняется назад, голова чуть приподнимается, задняя лапка складывается
     в бедро. Оружие рисуется в конце (_drawHoldWeapon) — поверх остального */
  const stR = clamp(c.sitT || 0, 0, 1);
  const s = stR * stR * (3 - 2 * stR);
  const hold = c.jetActive ? null : this._holdWeapon();
  const hw = (hold && hold.c === c && s > 0.02) ? hold : null;

  /* Настроение (чистый визуал, тикает updateCatMoods в game.js): h —
     интенсивность выгибания спины/шипения (враг рядом), fl — распушенность
     хвоста (взрыв рядом; гаснет в последние 0.5 с fluffT), yawnEnv —
     огибающая зевка (простая анимация) */
  const h = clamp(c.hiss || 0, 0, 1);
  const fl = c.fluffT > 0 ? clamp(c.fluffT / 0.5, 0, 1) : 0;
  let yawnEnv = 0;
  if (c.idleAnim && c.idleAnim.kind === 'yawn') {
    yawnEnv = Math.sin(Math.PI * clamp(1 - c.idleAnim.t / c.idleAnim.dur, 0, 1));
  }
  /* чес за ухом: scrEnv — огибающая подъёма задней лапы (0..1), scrDip —
     отдельный штрих: лапа РЕЗКО прижимается вниз (u < 0.3) и медленно
     возвращается; за всю анимацию — ЧЕТЫРЕ штриха. Голова кивает и глаза
     жмурятся В ТАКТ scrDip. Считается ДО головы — голова его использует */
  let scrEnv = 0, scrDip = 0;
  if (c.idleAnim && c.idleAnim.kind === 'scratch') {
    const p = clamp(1 - c.idleAnim.t / c.idleAnim.dur, 0, 1);
    scrEnv = clamp(Math.min(p * 5, (1 - p) * 5), 0, 1);
    const u = (p * 4) % 1;
    scrDip = (u < 0.3 ? Math.sin(u / 0.3 * Math.PI * 0.5) : 1 - (u - 0.3) / 0.7) * scrEnv;
  }

  if (c.jetActive || c.jetUsed) drawJetpackOnCat(ctx, c, t);

  // хвост (сидя — лежит вдоль земли за корпусом, кончик покачивается;
  // шипение/испуг — поднимается трубой и пушится)
  const tw = Math.sin(c.tailT * 2.4) * 7;
  const tU = clamp(h * 0.85 + fl * 0.8, 0, 1);
  ctx.strokeStyle = furDark; ctx.lineWidth = 5 + 3.4 * fl; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(lerp(-11, -9, s), lerp(5, 9, s));
  ctx.quadraticCurveTo(
    lerp(-24, -21, s) - 7 * tU,
    lerp(tw * 0.5, 13 + tw * 0.35, s) - 8 * tU,
    lerp(-19, -14, s) - 7 * tU,
    lerp(-15 + tw, 9 + tw * 0.5, s) - 19 * tU);
  ctx.stroke();

  /* тело: при посадке отклоняется назад; полоски и брюшко — ВНУТРИ трансла
     тела (следуют за его поворотом). Шипение: тело ПОДНЯТО, спина выгнута
     дугой — над хребтом горб (эллипс того же цвета, сплавляется с корпусом;
     пик смещён назад, к крупу), кот надувается */
  ctx.save();
  ctx.translate(lerp(0, -1.5, s), lerp(6, 7.5, s) - 2.5 * h);
  ctx.rotate(lerp(0, -0.4, s) + 0.2 * h);
  ctx.fillStyle = furCol;
  ctx.beginPath(); ctx.ellipse(0, 0, lerp(14, 12.5, s) * (1 + 0.05 * fl), lerp(11, 11.5, s) * (1 + 0.09 * h + 0.06 * fl), 0, 0, TAU); ctx.fill();
  if (h > 0.02) { // выгнутая спина: горб над хребтом (пик смещён НАЗАД —
    // иначе повёрнутый к голове корпус прячет его за опущенной головой)
    ctx.beginPath(); ctx.ellipse(-5, -6.5, 8, 5 + 8.5 * h, 0, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = bellyCol;
  ctx.beginPath(); ctx.ellipse(lerp(2, 3, s), lerp(3, 2.5, s), lerp(8, 7.5, s), 6, 0, 0, TAU); ctx.fill();
  /* «Матроскин»: тёмные полоски на спине — координаты ОТНОСИТЕЛЬНО центра
     тела (раньше тело было на (0,6), поэтому смещения −6 по y) */
  if (c.skin === 2) {
    ctx.strokeStyle = furDark; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-9.5, -3.5); ctx.quadraticCurveTo(-9, -6.5, -7.5, -8.5);
    ctx.moveTo(-5, -4.5); ctx.quadraticCurveTo(-4.5, -7.5, -3, -9.5);
    ctx.stroke();
  }
  ctx.restore();

  // лапки (сидя: задняя — бедро крупнее и выше, передняя — вытянута вперёд);
  // чес за ухом: ПОДНЯТАЯ лапа — и есть задняя, её палец гаснет по мере подъёма
  const walking = Math.abs(c.vx) > 25 && c.onGround;
  const step = walking ? Math.sin(t * 15) * 3 * (1 - s) : 0;
  ctx.fillStyle = furDark;
  ctx.save();
  if (scrEnv > 0.02) ctx.globalAlpha *= clamp(1 - scrEnv * 1.4, 0, 1);
  ctx.beginPath(); ctx.ellipse(lerp(-6, -4.5, s), lerp(15, 12.5, s) + step * 0.4, lerp(4.2, 6.2, s), lerp(3.4, 5.2, s), 0, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.ellipse(lerp(6, 8, s), lerp(15, 15.5, s) - step * 0.4, lerp(4.2, 4.6, s), 3.4, 0, 0, TAU); ctx.fill();

  /* голова (сидя — чуть выше и вперёд: кот выпрямляется; шипит — НИЗКО
     опущена и подана к врагу, спина при этом выгнута горбом; зевает —
     задирает вверх; чешет за ухом — кивает вниз В ТАКТ каждого штриха) */
  const hx = lerp(6, 7, s) + 2 * h;
  const hy = lerp(-8, -10, s) - 2.2 * yawnEnv + 5 * h + 1.8 * scrDip;
  ctx.fillStyle = furCol;
  ctx.beginPath(); ctx.arc(hx, hy, 10, 0, TAU); ctx.fill();
  // уши
  ctx.beginPath();
  ctx.moveTo(hx - 9, hy - 3); ctx.lineTo(hx - 10, hy - 15); ctx.lineTo(hx - 1, hy - 8); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(hx + 2, hy - 8); ctx.lineTo(hx + 7, hy - 15); ctx.lineTo(hx + 9, hy - 4); ctx.closePath(); ctx.fill();
  // внутренка ушей
  ctx.fillStyle = '#e8899a';
  ctx.beginPath();
  ctx.moveTo(hx - 7.5, hy - 5); ctx.lineTo(hx - 8, hy - 12); ctx.lineTo(hx - 3, hy - 7.5); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(hx + 3, hy - 7.5); ctx.lineTo(hx + 6, hy - 12); ctx.lineTo(hx + 7, hy - 5.5); ctx.closePath(); ctx.fill();
  /* Просто: чешет за ухом ЗАДНЕЙ лапой (дальней от головы; c.idleAnim
     'scratch') — лапка поднимается от бедра вдоль тела к уху и РЕЗКО
     шаракает ВНИЗ 3–4 раза (scrDip: быстрый прижим — медленный возврат),
     голова кивает в такт (см. hy). Рисруется до шляпы: лапка под полем */
  if (scrEnv > 0.02) {
    const px = lerp(-2, hx - 8.5, scrEnv), py = lerp(9, hy - 4 + 2.2 * scrDip, scrEnv);
    ctx.strokeStyle = furDark; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, 9); ctx.quadraticCurveTo(-9, 1, px, py); ctx.stroke();
    ctx.fillStyle = furDark;
    ctx.beginPath(); ctx.arc(px, py, 2.4, 0, TAU); ctx.fill();
  }
  /* «Матроскин»: три полоски на лбу между ушами (нижние концы не залезают
     на глаза — те рисжаются ниже и всё равно перекроют) */
  if (c.skin === 2) {
    ctx.strokeStyle = furDark; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx - 2.5, hy - 6.5); ctx.lineTo(hx - 2.5, hy - 4);
    ctx.moveTo(hx + 0.5, hy - 7); ctx.lineTo(hx + 0.5, hy - 4.5);
    ctx.moveTo(hx + 3.5, hy - 6.5); ctx.lineTo(hx + 3.5, hy - 4);
    ctx.stroke();
  }

  // Bandana команды
  ctx.fillStyle = teamCol;
  ctx.beginPath();
  ctx.moveTo(hx - 9, hy + 6);
  ctx.quadraticCurveTo(hx, hy + 10, hx + 9, hy + 6);
  ctx.lineTo(hx + 1, hy + 15);
  ctx.closePath(); ctx.fill();

  // Шляпа (косметика): та же функция, что и в превью меню
  drawHatOn(ctx, c.hat, t, hx, hy, teamCol);

  // глаза (спящий кот спит с закрытыми глазами; в панике/от боли/на мыле/
  // у взрыва/при шипении — распахнуты; при зевке — закрыты; при чесе за
  // ухом — ЖМУРИТСЯ: глаза сужаются в щёлочки, в такт штрихам — ещё сильнее)
  const shock = !!(c.panic || c.hurtT > 0 || c.slipT > 0 || c.startleT > 0 || h > 0.35);
  const squint = scrEnv * (0.45 + 0.55 * scrDip); // 0..1 — насколько жмурятся
  if (c.blink > 0 || c.sleeping || yawnEnv > 0.2) {
    ctx.strokeStyle = lidCol; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(hx - 6, hy - 1); ctx.lineTo(hx - 2, hy - 1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + 3, hy - 1); ctx.lineTo(hx + 7, hy - 1); ctx.stroke();
  } else {
    const er = shock ? 2.9 : 2.1;
    const ery = (er + 0.7) * (1 - 0.62 * squint); // прищур — глаза в щёлочки
    ctx.fillStyle = eyeCol;
    ctx.beginPath(); ctx.ellipse(hx - 4, hy - 1.5, er, ery, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(hx + 5, hy - 1.5, er, ery, 0, 0, TAU); ctx.fill();
    if (squint < 0.5) { // блики гаснут, когда глаз сузился в щёлочку
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(hx - 3.4, hy - 2.6, 0.8, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + 5.6, hy - 2.6, 0.8, 0, TAU); ctx.fill();
    }
  }
  // нос
  ctx.fillStyle = '#e8899a';
  ctx.beginPath();
  ctx.moveTo(hx + 8.5, hy + 1.5); ctx.lineTo(hx + 11, hy + 2.6); ctx.lineTo(hx + 8.5, hy + 3.8); ctx.closePath(); ctx.fill();
  // открытый рот, когда испуган или подбит (при шипении его заменяет рот
  // шипения — два стака не рисуются)
  if (shock && h <= 0.3 && !c.sleeping) {
    ctx.fillStyle = '#5a2a33';
    ctx.beginPath(); ctx.ellipse(hx + 6, hy + 5.6, 2.2, 2.7, 0, 0, TAU); ctx.fill();
  }
  /* шипит врагу: рот — ПО X МЕЖДУ ГЛАЗАМИ (середина между hx−4 и hx+5;
     боком он сползал к подбородку и кот становился похож на мышь), шире,
     чем при испуге, и два клыка от верхней губы — «ц-с-с» читается без звука */
  if (h > 0.3 && !c.sleeping) {
    const mry = 1.6 + 2.0 * h;      // полувысота рта
    const mtop = hy + 4.2 - mry;    // верхняя губа — от неё растут клыки
    ctx.fillStyle = '#5a2a33';
    ctx.beginPath(); ctx.ellipse(hx + 0.5, hy + 4.2, 2.4, mry, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(hx - 1.4, mtop + 0.5); ctx.lineTo(hx - 0.6, mtop + 2.5); ctx.lineTo(hx + 0.2, mtop + 0.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(hx + 0.8, mtop + 0.5); ctx.lineTo(hx + 1.6, mtop + 2.3); ctx.lineTo(hx + 2.4, mtop + 0.5); ctx.closePath(); ctx.fill();
  }
  /* зевает (простая анимация): рот открыт широко по огибающей — ПО X МЕЖДУ
     ГЛАЗАМИ (как у шипения), клыки от верхней губы */
  if (yawnEnv > 0.12) {
    const yry = 1.2 + 2.6 * yawnEnv;  // полувысота рта
    const ytop = hy + 4.4 - yry;      // верхняя губа
    ctx.fillStyle = '#5a2a33';
    ctx.beginPath(); ctx.ellipse(hx + 0.5, hy + 4.4, 2.7, yry, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(hx - 1.6, ytop + 0.5); ctx.lineTo(hx - 0.8, ytop + 2.5); ctx.lineTo(hx, ytop + 0.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(hx + 1.0, ytop + 0.5); ctx.lineTo(hx + 1.8, ytop + 2.3); ctx.lineTo(hx + 2.6, ytop + 0.5); ctx.closePath(); ctx.fill();
  }
  // капля пота у покалеченного кота (hp ≤ 35)
  if (c.hp > 0 && c.hp <= 35) {
    const sk = (t * 1.3) % 1;
    ctx.fillStyle = 'rgba(150,205,255,' + (0.85 - sk * 0.55).toFixed(2) + ')';
    ctx.beginPath(); ctx.ellipse(hx + 11, hy - 9 + sk * 6, 1.5, 2.2, 0, 0, TAU); ctx.fill();
  }
  // усы
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hx + 9, hy + 2); ctx.lineTo(hx + 17, hy);
  ctx.moveTo(hx + 9, hy + 3); ctx.lineTo(hx + 17, hy + 4);
  ctx.moveTo(hx + 9, hy + 4); ctx.lineTo(hx + 16, hy + 8);
  ctx.stroke();

  /* Оружие в лапах — поверх всего (руки и оружие перед грудью); только
     у сидящего кота с оружием в лапах (hw — своё ИЛИ врага: _holdWeapon) */
  if (hw) this._drawHoldWeapon(ctx, c, hw, s, furDark);

  ctx.restore();
  this.drawCatOverhead(ctx, c);
};

/* Диспетчер: класс оружия → своя отрисовка. Альфа умножается на прогресс
   посадки — оружие плавно проявляется в анимации усаживания (и тает при
   вставании) */
Game.prototype._drawHoldWeapon = function (ctx, c, hw, s, furD) {
  ctx.save();
  ctx.globalAlpha *= Math.min(1, s * 1.6);
  if (hw.kind === 'throw') this._drawHoldThrow(ctx, c, hw, s, furD);
  else if (hw.kind === 'tube') this._drawHoldTube(ctx, c, hw, s, furD);
  else if (hw.kind === 'gun') this._drawHoldGun(ctx, c, hw, s, furD);
  else this._drawHoldRadio(ctx, c, hw, s, furD);
  ctx.restore();
};

/* МЕТАТЕЛЬНОЕ — «как есть» в передней лапе. Плечо НИЗКО (у груди) и предмет
   вынесен ВПЕРЁД от головы — иначе лежит на щеке и сливается с шерстью.
   Замах (windT — сглаженная зарядка: свой aim.power / враг — foeAim.p,
   _updateHold): рука с оружием уходит
   назад-вверх, остриё предмета смотрит вверх; бросковый жест (throwT —
   ставит tryFire при отпуске): рука домашивает вперёд-вниз с ease-out из
   положения замаха момента отпуска (throwW). Предмет повёрнут по itemRot —
   той же дуге, что и рука */
Game.prototype._drawHoldThrow = function (ctx, c, hw, s, furD) {
  const w = hw.w;
  const la = this._holdAimAngle(c, hw.angle);
  const w0 = clamp(c.windT || 0, 0, 1);
  const q = c.throwT > 0 ? 1 - c.throwT / THROW_T : 0;
  let armA, itemRot;
  if (q > 0) {
    const e = q * (2 - q); // ease-out: быстро вперёд, в конце мягко
    armA = lerp(lerp(HOLD_ARM_REST, HOLD_ARM_WIND, clamp(c.throwW || 0, 0, 1)), 0.3, e);
    itemRot = lerp(-1.5, 0.35, e);
  } else {
    armA = lerp(HOLD_ARM_REST + la * 0.1, HOLD_ARM_WIND, w0);
    itemRot = lerp(-0.15, -1.5, w0);
  }
  armA = lerp(0.75, armA, s); // при вставании (s→0) рука опускается к бокам
  const px = 2 + Math.cos(armA) * HOLD_ARM_LEN;
  const py = 5 + Math.sin(armA) * HOLD_ARM_LEN;
  this._holdArm(ctx, furD, 2, 5, px, py);
  ctx.save();
  ctx.translate(px + 3, py - 1);
  ctx.rotate(itemRot);
  this._drawHoldItem(ctx, w);
  ctx.restore();
};

/* ТРУБА БАЗУКИНОГО ТИПА (базука/рыбомёт/артобстрел) — на плече, с
   характерными закраинами (приподнятыми кольцами); цвет — по оружию
   (TUBE_SKINS). Ось — плечо; ствол поднимается от почти горизонтального
   к углу прицела вместе с посадкой (s); при наборе силы — лёгкая дрожь
   и труба отъезжает назад по оси (натяжение) */
Game.prototype._drawHoldTube = function (ctx, c, hw, s, furD) {
  const w = hw.w;
  const sk = TUBE_SKINS[w.key] || TUBE_SKINS.bazooka;
  const la = this._holdAimAngle(c, hw.angle);
  const pw0 = (hw.charging && this.phase === 'aim' && !w.fixedPow) ? clamp(hw.power / 100, 0, 1) : 0;
  const ang = lerp(-0.12, la, s) + (pw0 > 0 ? Math.sin(this.time * 34) * 0.025 * pw0 : 0);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const px = 4, py = 1; // ось — плечо (НИЗКО: труба лежит на груди, не закрывает морду)
  ctx.save();
  ctx.translate(px - pw0 * 3 * ca, py - pw0 * 3 * sa);
  ctx.rotate(ang);
  // задняя воронка (раструб)
  ctx.fillStyle = sk.dark;
  ctx.beginPath(); ctx.moveTo(-14, -6.5); ctx.lineTo(-8, -4.5); ctx.lineTo(-8, 4.5); ctx.lineTo(-14, 6.5); ctx.closePath(); ctx.fill();
  // тело трубы + верхняя подсветка
  ctx.fillStyle = sk.body; ctx.fillRect(-8, -4.5, 30, 9);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(-8, -4.5, 30, 2.4);
  // закраины (приподнятые кольца)
  ctx.fillStyle = sk.ring;
  ctx.fillRect(-1, -6, 3, 12);
  ctx.fillRect(7, -6, 3, 12);
  ctx.fillRect(15, -6, 3, 12);
  // дульное кольцо и прицельная мушка
  ctx.fillStyle = sk.dark; ctx.fillRect(22, -5.5, 4, 11);
  ctx.fillStyle = sk.sight; ctx.fillRect(17, -8, 2, 3.5);
  ctx.restore();
  // руки: передняя — под серединой трубы, задняя — у рукояти (задняя рисуется первой)
  const fx = px + 12 * ca - 6 * sa, fy = py + 12 * sa + 6 * ca;
  const bx = px - 4 * ca - 6 * sa, by = py - 4 * sa + 6 * ca;
  this._holdArm(ctx, furD, 1, 3, bx, by);
  this._holdArm(ctx, furD, 3, 2, fx, fy);
};

/* ПУШКА (мяу-пулемёт/огнемёт/рейлган/травмат) — нормальное огнестрельное
   оружие в передней лапе: ствол, приёмник, рукоять, скоба спусковой скобы.
   Ствол поднимается от низкого «у бока» к углу прицела вместе с посадкой.
   Детали по оружию: пулемёт — перфорированный кожух и магазин; огнемёт —
   раструб и поджигающее пламя у дула; рейлган — гладкий ствол с синим
   сердечником и эмиттерами; травмат — отдельный компактный пистолет */
Game.prototype._drawHoldGun = function (ctx, c, hw, s, furD) {
  const w = hw.w;
  const la = this._holdAimAngle(c, hw.angle);
  const ang = lerp(0.3, la, s);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const px = 6, py = 1; // ось — передние лапы (грудь)
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  const steel = '#3c414d', steelD = '#272b33', steelL = '#6a7280';
  if (w.traumat) {
    /* травмат: компактный пистолет, а не длинный ствол пулемёта. Короткий
       затвор, наклонная рукоять, скоба и красная резиновая пуля в каморе —
       все детали векторные, без эмодзи на canvas */
    ctx.fillStyle = '#596273'; ctx.fillRect(-5, -3.5, 20, 7);
    ctx.fillStyle = '#8b96a8'; ctx.fillRect(-3, -3, 13, 1.6);
    ctx.fillStyle = steelD; ctx.fillRect(13, -2.5, 7, 5);
    ctx.fillStyle = '#d98c8c';
    ctx.beginPath(); ctx.arc(18, -4.2, 1.4, 0, TAU); ctx.fill();
    ctx.fillRect(1, -1, 3, 2); // резиновая пуля в каморе
    ctx.save(); ctx.translate(-1, 2); ctx.rotate(0.35);
    ctx.fillStyle = '#3f4652'; ctx.fillRect(-2, 0, 5, 10);
    ctx.fillStyle = '#596273'; ctx.fillRect(-1, 1, 2, 7);
    ctx.restore();
    ctx.strokeStyle = steelD; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(4, 4, 3, -0.5, Math.PI * 0.85); ctx.stroke();
  } else if (w.railgun) {
    ctx.fillStyle = steel; ctx.fillRect(-5, -3, 27, 6);
    ctx.fillStyle = steelD; ctx.fillRect(18, -4.5, 5, 9);
    const glow = 0.5 + 0.5 * Math.sin(this.time * 6);
    ctx.strokeStyle = 'rgba(120,190,255,' + (0.55 + 0.35 * glow).toFixed(2) + ')';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(17, 0); ctx.stroke();
    ctx.strokeStyle = '#7fc4ff'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(20.5, -3.2, 1.5, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(20.5, 3.2, 1.5, 0, TAU); ctx.stroke();
  } else {
    if (w.shotgun) {
      /* двустволка (обрез): два ствола столбиком — верхний светлее, нижний
         темнее; деревянное цевьё под стволами; мушка на верхнем */
      ctx.fillStyle = steel; ctx.fillRect(-4, -5.4, 21, 3.1);
      ctx.fillStyle = steelD; ctx.fillRect(-4, -1.7, 21, 3.1);
      ctx.fillStyle = steelL; ctx.fillRect(14.6, -5.9, 1.6, 2.4); // мушка
      ctx.fillStyle = '#5a3c26'; ctx.fillRect(3, 1.7, 9, 2.3);    // цевьё
    } else {
      // ствол с приёмником
      ctx.fillStyle = steel; ctx.fillRect(-4, -2.5, 22, 5);
      ctx.fillStyle = steelD;
      ctx.fillRect(15, -1.6, 6, 3.2);   // дуло
      ctx.fillRect(-2, -4.2, 3, 2);     // целик
      ctx.fillRect(16, -4.6, 1.6, 2.6); // мушка
    }
    // рукоять (деревянная, вниз-назад)
    ctx.save(); ctx.translate(-1, 2); ctx.rotate(0.35);
    ctx.fillStyle = '#5a3c26'; ctx.fillRect(-2, 0, 4.5, 9);
    ctx.restore();
    // скоба спусковой скобы
    ctx.strokeStyle = steelD; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(4, 4, 3, -0.5, Math.PI * 0.85); ctx.stroke();
    if (w.burst) {
      // пулемёт: перфорация кожуха + магазин
      ctx.fillStyle = steelL;
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(5.5 + i * 2.6, 0, 0.8, 0, TAU); ctx.fill(); }
      ctx.save(); ctx.translate(4, 2.5); ctx.rotate(0.12);
      ctx.fillStyle = steelD; ctx.fillRect(0, 0, 5, 8);
      ctx.restore();
    }
    if (w.flame) {
      // огнемёт: раструб + мерцающее поджигающее пламя (фаза от this.time —
      // одинакова у обеих сторон MP, на паузе замирает)
      ctx.fillStyle = steelD;
      ctx.beginPath(); ctx.moveTo(19, -3.5); ctx.lineTo(24, -1.8); ctx.lineTo(24, 1.8); ctx.lineTo(19, 3.5); ctx.closePath(); ctx.fill();
      const fl = 0.7 + 0.3 * Math.sin(this.time * 25);
      ctx.fillStyle = 'rgba(255,150,60,' + (0.75 * fl).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(25.5, 0, 1.4 + fl, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
  // руки: задняя — на рукояти, передняя — под стволом
  const gx = px - 7 * sa, gy = py + 7 * ca;
  const fx = px + 9 * ca - 4 * sa, fy = py + 9 * sa + 4 * ca;
  this._holdArm(ctx, furD, 1, 3, gx, gy);
  this._holdArm(ctx, furD, 3, 2, fx, fy);
};

/* РАЦИЯ для вызова авиаударов (авианалёт/лавовый удар/котаклизм): короб
   в передней лапе — динамик, ручка громкости, мигающий индикатор и длинная
   антенна с шариком. Акцент свой у каждого оружия (авианалёт — зелёный,
   лавовый — оранжевый); рация чуть покачивается вместе с антенной */
Game.prototype._drawHoldRadio = function (ctx, c, hw, s, furD) {
  const w = hw.w;
  const lava = !!w.lava;
  const body = lava ? '#6b4038' : '#49525f';
  const bodyD = lava ? '#482923' : '#313842';
  const acc = lava ? '#e8843c' : '#7fc47f';
  const rot = lerp(0.5, -0.12, s) + Math.sin(this.time * 2 + c.idx * 2.1) * 0.04;
  const px = 9, py = 0;
  // рука к рации (рисую до короба — сустав плеча прячется под ним)
  this._holdArm(ctx, furD, 3, 2, px - 2, py + 6);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(rot);
  // антенна: из заднего верхнего угла вверх-назад, шарик на конце
  ctx.strokeStyle = '#2a2e36'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4.5, -4); ctx.lineTo(-9.5, -17); ctx.stroke();
  ctx.fillStyle = '#2a2e36';
  ctx.beginPath(); ctx.arc(-9.5, -17, 1.4, 0, TAU); ctx.fill();
  // корпус
  ctx.fillStyle = body;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-6.5, -4.5, 13, 10, 2); else ctx.rect(-6.5, -4.5, 13, 10);
  ctx.fill();
  ctx.strokeStyle = bodyD; ctx.lineWidth = 1.2; ctx.stroke();
  // решётка динамика
  ctx.fillStyle = bodyD;
  for (let gy = 0; gy < 2; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      ctx.beginPath(); ctx.arc(-4.2 + gx * 2.2, -1.6 + gy * 2.7, 0.7, 0, TAU); ctx.fill();
    }
  }
  // ручка громкости (акцент) + мигающий индикатор (фаза от времени и кота —
  // одинакова у обеих сторон MP, на паузе замирает)
  ctx.fillStyle = acc;
  ctx.beginPath(); ctx.arc(3.2, -1.6, 1.6, 0, TAU); ctx.fill();
  const blink = Math.sin(this.time * 5 + c.idx * 1.7) > 0.2 ? 0.9 : 0.25;
  ctx.fillStyle = 'rgba(255,90,90,' + blink + ')';
  ctx.beginPath(); ctx.arc(3.2, 2.6, 1, 0, TAU); ctx.fill();
  ctx.restore();
};

/* Метательное «как есть» — компактные векторные дубликаты снарядов в лапе
   (эмодзи на canvas ненадёжны — тот же принцип, что у drawBug/drawBoomerang;
   часть оружия переиспользует СОБСТВЕННУЮ отрисовку снаряда — жук/пружина/
   мыло/бумеранг/коктейль — уменьшенную до размера лапы). Всё рисуется с
   центром в (0,0), «носом» по +x */
Game.prototype._drawHoldItem = function (ctx, w) {
  switch (w.key) {
    case 'fish': { // рыба: оранжевая, нос по +x; тёмная обводка — на фоне
        // оранжевой шерсти нужен silhouette-контраст (проверено витриной)
      ctx.fillStyle = '#e8843c';
      ctx.strokeStyle = '#8a4514'; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-5.5, 0); ctx.lineTo(-10.5, -3.5); ctx.lineTo(-10.5, 3.5); ctx.closePath();
      ctx.stroke(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, 0, 7, 4, 0, 0, TAU); ctx.stroke(); ctx.fill();
      ctx.fillStyle = '#c96a28';
      ctx.beginPath(); ctx.moveTo(-1, -3.5); ctx.lineTo(1.5, -6.5); ctx.lineTo(3, -3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2e2418';
      ctx.beginPath(); ctx.arc(4, -1, 0.9, 0, TAU); ctx.fill();
      break;
    }
    case 'yarn': { // клубок: сфера с нитками и хвостиком
      ctx.fillStyle = '#d458a8';
      ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#a83c84'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0.5, 0, 6.3, 0.7, 2.3); ctx.stroke();
      ctx.beginPath(); ctx.arc(-0.5, 0.5, 4, 2.9, 5.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(5.5, 3.5); ctx.quadraticCurveTo(9, 6.5, 12, 5.5); ctx.stroke();
      break;
    }
    case 'milk': { // стакан молока
      ctx.fillStyle = 'rgba(235,242,250,0.92)';
      ctx.beginPath(); ctx.moveTo(-4.5, -6.5); ctx.lineTo(4.5, -6.5); ctx.lineTo(3.2, 6.5); ctx.lineTo(-3.2, 6.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-3.9, -2.5); ctx.lineTo(3.9, -2.5); ctx.lineTo(3.2, 6); ctx.lineTo(-3.2, 6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(140,165,195,0.9)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-4.5, -6.5); ctx.lineTo(4.5, -6.5); ctx.lineTo(3.2, 6.5); ctx.lineTo(-3.2, 6.5); ctx.closePath(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-2.8, -5); ctx.lineTo(-2.2, 4.5); ctx.stroke();
      break;
    }
    case 'rock': { // тяжёлый корм: глыба с гранями
      ctx.fillStyle = '#8d8f96';
      ctx.beginPath(); ctx.moveTo(-6.5, 3.5); ctx.lineTo(-4.5, -4); ctx.lineTo(1.5, -6.5); ctx.lineTo(6.5, -1.5); ctx.lineTo(4.5, 4.5); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5f6168'; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4.5, -4); ctx.lineTo(0, 0.5); ctx.lineTo(6.5, -1.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.moveTo(-4.5, -4); ctx.lineTo(1.5, -6.5); ctx.lineTo(0, 0.5); ctx.closePath(); ctx.fill();
      break;
    }
    case 'pot': { // горшок земли: терракота с ободком
      ctx.fillStyle = '#b5623a';
      ctx.beginPath(); ctx.moveTo(-5.5, -3); ctx.lineTo(5.5, -3); ctx.lineTo(4, 6.5); ctx.lineTo(-4, 6.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#c97248'; ctx.fillRect(-7, -6, 14, 3.6);
      ctx.strokeStyle = 'rgba(90,45,25,0.6)'; ctx.lineWidth = 1; ctx.strokeRect(-7, -6, 14, 3.6);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-3.5, -1.5); ctx.lineTo(-2.8, 5); ctx.stroke();
      break;
    }
    case 'mouse': { // заводная мышь: серый силуэт + ключ на спинке
      ctx.fillStyle = '#9aa0ad';
      ctx.beginPath(); ctx.ellipse(-0.5, 1.5, 6, 4, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(4.8, 0, 2.8, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(3.4, -3.2, 1.9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e8899a';
      ctx.beginPath(); ctx.arc(3.4, -3.2, 0.9, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2e2418';
      ctx.beginPath(); ctx.arc(6, -0.6, 0.8, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#9aa0ad'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-6, 2.5); ctx.quadraticCurveTo(-9.5, 4.5, -10.5, 1.5); ctx.stroke();
      ctx.strokeStyle = '#d9a441'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-1.5, -2.5); ctx.lineTo(-1.5, -6); ctx.stroke();
      ctx.beginPath(); ctx.arc(-1.5, -7.2, 1.5, 0, TAU); ctx.stroke();
      break;
    }
    case 'mint': { // мятный шарик: конфета с завитком
      ctx.fillStyle = '#cdeeda';
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#5fae7d'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 4, 0.3, 3.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.5, 0.5, 1.8, 3.5, 6.2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(-1.5, -1.5, 4.6, 3.6, 4.8); ctx.stroke();
      break;
    }
    case 'mine': { // мина-«Овсянка»: шар с колпачком и фитилём
      ctx.fillStyle = '#2e3138';
      ctx.beginPath(); ctx.arc(0, 1, 6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#565b66'; ctx.fillRect(-2, -7.5, 4, 3);
      ctx.strokeStyle = '#8a6a3c'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -7.5); ctx.quadraticCurveTo(2.5, -10.5, 5, -9.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.arc(-2, -1, 1.9, 0, TAU); ctx.fill();
      break;
    }
    case 'cluster': { // кластер-рыбка: мелкая тропическая
      ctx.fillStyle = '#57c8d8';
      ctx.beginPath(); ctx.ellipse(0.5, 0, 5.5, 3.2, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(-8.5, -3); ctx.lineTo(-8.5, 3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3aa8bc';
      ctx.beginPath(); ctx.moveTo(0, -2.8); ctx.lineTo(2, -5.5); ctx.lineTo(3.5, -2.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#1e3a52';
      ctx.beginPath(); ctx.arc(3.2, -0.8, 0.8, 0, TAU); ctx.fill();
      break;
    }
    case 'valerian': { // валерьяновый дым: фиолетовый флакон с клубком пара
      ctx.fillStyle = 'rgba(150,110,200,0.92)';
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(-3.5, -2, 7, 9, 2); ctx.fill(); }
      else ctx.fillRect(-3.5, -2, 7, 9);
      ctx.fillRect(-1.5, -6, 3, 4.5);
      ctx.fillStyle = '#6b4a8f'; ctx.fillRect(-2.2, -7.6, 4.4, 2);
      const ph = (this.time * 1.3) % 1;
      ctx.strokeStyle = 'rgba(205,205,220,' + (0.55 * (1 - ph)).toFixed(2) + ')';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(0, -8.5); ctx.quadraticCurveTo(2.2, -10.5 - ph * 3, 0.3, -12.5 - ph * 4); ctx.stroke();
      break;
    }
    case 'balloon': { // мыльный пузырь: полупрозранная сфера с бликами
      ctx.fillStyle = 'rgba(190,225,255,0.32)';
      ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(215,238,255,0.9)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(-1, -1, 3.6, Math.PI * 0.95, Math.PI * 1.55); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,190,230,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0.5, 0.5, 5, Math.PI * 0.15, Math.PI * 0.6); ctx.stroke();
      break;
    }
    case 'cuke': { // огурец: вытянутый, с точками и хвостиком
      ctx.save();
      ctx.rotate(-0.45);
      ctx.fillStyle = '#4e8f3a';
      ctx.beginPath(); ctx.ellipse(0, 0, 8, 3.2, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#3a6e2b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, 8, 3.2, 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#3a6e2b';
      ctx.beginPath(); ctx.arc(-3, -1, 0.6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(0.5, 1, 0.6, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(3.5, -0.8, 0.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#6aa84f'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(10.5, -1.2); ctx.stroke();
      ctx.restore();
      break;
    }
    case 'bug': { // супер-жук: собственная отрисовка снаряда (лапки болтаются — st=0)
      ctx.save();
      ctx.scale(0.72, 0.72);
      this.drawBug(ctx, { st: 0, x: 0 });
      ctx.restore();
      break;
    }
    case 'blackhole': { // black hole: a dark core with an accretion disk
      ctx.fillStyle = '#171226';
      ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#8a5cf0'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(0, 0.5, 8.5, 2.6, -0.35, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#b78cff';
      ctx.beginPath(); ctx.arc(6.5, -3.5, 0.9, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-6, 3, 0.7, 0, TAU); ctx.fill();
      break;
    }
    case 'nest': { // wasp nest: a paper ball (unlike the in-flight one, it doesn't spin — it's being held)
      ctx.fillStyle = '#b98d54';
      ctx.beginPath(); ctx.ellipse(0, 0.5, 6.5, 5.8, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(122,88,48,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0.5, 4.4, 0.4, 2.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(-0.5, 1, 5.6, 2.8, 5.0); ctx.stroke();
      ctx.fillStyle = '#3a2a18';
      ctx.beginPath(); ctx.ellipse(0.5, 3.6, 2.1, 1.3, 0, 0, TAU); ctx.fill();
      break;
    }
    case 'spring': { // пружина: собственная отрисовка снаряда (торчком)
      ctx.save();
      ctx.scale(0.68, 0.68);
      this.drawSpring(ctx, { x: 0 }, false);
      ctx.restore();
      break;
    }
    case 'soap': { // скользкое мыло: брусок (_soapBar — без пузырящего хвоста)
      this._soapBar(ctx, 0, 0, -0.15);
      break;
    }
    case 'boomerang': { // рыбный бумеранг: собственная отрисовка снаряда с рыбой
      ctx.save();
      ctx.scale(0.72, 0.72);
      this.drawBoomerang(ctx, { x: 0 });
      ctx.restore();
      break;
    }
    case 'snow': { // snowball: a white sphere with snowflake specks
      ctx.fillStyle = '#f2f7ff';
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#d7e6f7';
      ctx.beginPath(); ctx.ellipse(0.5, 2.5, 4.2, 2.4, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#bcd2ea'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-2, -2.5, 0.8, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(2.5, -1, 0.7, 0, TAU); ctx.fill();
      break;
    }
    case 'molotov': { // коктейль Мурзикова: собственная отрисовка снаряда с пламенем (уменьшенная)
      ctx.save();
      ctx.scale(0.6, 0.6);
      this.drawMolotov(ctx, { x: 0 });
      ctx.restore();
      break;
    }
    default: { // unknown key (a custom host table): a generic gray pellet
      ctx.fillStyle = '#9aa0ad';
      ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU); ctx.fill();
    }
  }
};

Game.prototype.drawCatOverhead = function (ctx, c) {
  const topY = c.y - 32;
  // hp-полоска
  const w = 34, h = 5;
  const x = c.x - w / 2;
  ctx.fillStyle = 'rgba(10,12,20,0.72)';
  ctx.fillRect(x - 1, topY - 1, w + 2, h + 2);
  const frac = clamp(c.hp / 100, 0, 1);
  ctx.fillStyle = frac > 0.6 ? '#6fdc6f' : frac > 0.3 ? '#ffc95c' : '#ff6b6b';
  ctx.fillRect(x, topY, w * frac, h);
  /* призрак полоски HP — белая полоса «до/после» урона (конвенция файтингов):
     стоит на СТАРОМ значении ~HP_GHOST_HOLD с, потом ползёт к текущему hp
     (_tickHpGhost в game.js). c.hpGhost — визуальное поле кота (как hurtT —
     по сети НЕ едет: наблюдатель выводит его из падения hp в applySnapshot),
     ПРОТОКОЛ НЕ ТРОНУТ. Лечение снапит призрак на новом значении — белой
     полосы сверху нет. Мёртвых не рисуем (drawCats их пропускает). Порог
     0.5 hp — субпиксельную полоску не дорисовываем */
  const gh = c.hpGhost === undefined ? c.hp : c.hpGhost;
  if (gh > c.hp + 0.5) {
    const gfrac = clamp(gh / 100, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x + w * frac, topY, w * (gfrac - frac), h);
  }
  /* Индикатор остатка бака: отдельная тонкая полоса под HP. После конца хода
     jetUsed сбрасывается и индикатор исчезает вместе с ранцем. */
  if (c.jetActive || c.jetUsed) {
    const maxFuel = this.jetpackConfig(WEAPONS[JETPACK_WI]).fuel;
    const fy = topY + 8, jf = clamp((c.jetFuel || 0) / maxFuel, 0, 1);
    ctx.fillStyle = 'rgba(10,12,20,0.72)';
    ctx.fillRect(x - 1, fy - 1, w + 2, 5);
    ctx.fillStyle = jf > 0.25 ? '#ffc95c' : '#ff6b6b';
    ctx.fillRect(x, fy, w * jf, 3);
  }
  // маркер активного кота
  if (this.state === 'playing' && this.phase !== 'over' && this.turnTeam === c.team && this.turnIdx === c.idx) {
    const bob = Math.sin(this.time * 5) * 4;
    const y = topY - 12 + bob;
    ctx.fillStyle = '#ffd479';
    ctx.beginPath();
    ctx.moveTo(c.x - 7, y - 9);
    ctx.lineTo(c.x + 7, y - 9);
    ctx.lineTo(c.x, y);
    ctx.closePath();
    ctx.fill();
  }
};

Game.prototype.drawProjectiles = function (ctx) {
  for (const p of this.projectiles) {
    const w = WEAPONS[p.w];
    ctx.save();
    ctx.translate(p.x, p.y);

    /* квадратик с обратным отсчётом над зарядами с задержкой; у ос
       (st=4) fuse — время жизни роя, не «заряд», и бейдж был бы шумом
       на трёх одинаковых кружках — им не рисуем; у снежного кома fuse —
       время жизни кома, но индикатор роста уже есть — сам ком (размер
       от fuse), бейдж был бы шумом; у пикселей огненной струи fuse —
       остаток жизни пикселя, а их десятки в одной струе: цифры на каждом
       превратили бы огонь в табло */
    if (p.fuse !== undefined && p.fuse > 0 && !(w.hive && p.st === 4) && !w.snow && !w.flame && !w.traumat) this.drawFuseBadge(ctx, p);

    /* кольцо поля мятного шарика / пузыря / воронка чёрной дыры */
    if (w.field && p.st === 3) {
      const pr = 0.5 + 0.5 * Math.sin(this.time * 6);
      if (w.field === 'suck') {
        // чёрная дыра: тёмное ядро со свиноющим аккреционным диском
        const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
        g.addColorStop(0, 'rgba(5,3,12,0.95)');
        g.addColorStop(0.55, 'rgba(34,14,56,0.8)');
        g.addColorStop(1, 'rgba(70,24,100,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 34, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(190,140,255,0.55)';
        ctx.lineWidth = 2;
        for (let s = 0; s < 3; s++) {
          const a0 = this.time * 3.6 + s * (TAU / 3);
          ctx.beginPath();
          ctx.arc(0, 0, 13 + s * 7, a0, a0 + 1.7);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(160,110,240,' + (0.14 + 0.12 * pr).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, w.fieldR * (0.92 + 0.06 * pr), 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, w.fieldR * (0.55 + 0.05 * pr), 0, TAU); ctx.stroke();
      } else {
        ctx.strokeStyle = w.field === 'pull'
          ? 'rgba(140,240,190,' + (0.16 + 0.14 * pr).toFixed(3) + ')'
          : 'rgba(190,225,255,' + (0.16 + 0.14 * pr).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, w.fieldR * (0.92 + 0.06 * pr), 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, w.fieldR * (0.55 + 0.05 * pr), 0, TAU); ctx.stroke();
      }
    }

    if (w.flame) {
      /* пиксель огненной струи огнемёта — ВЕКТОРНО (эмодзи на canvas
         ненадёжны, прецедент жука): капля огня с языком пламени назад по
         полёту и тёплым ореолом; язык и ядро тают вместе с fuse (пиксель
         «догорает»), мерцание — от this.time и позиции, поэтому обе стороны
         MP видят одинаковый огонь */
      this.drawFlamePixel(ctx, p, w);
      ctx.restore();
      continue;
    }
    if (p.kind === 'bullet' && w.traumat) {
      /* резиновая пуля — отдельный векторный арт: красноватый овал по
         направлению полёта и короткий мягкий след, не жёлтая пуля MG */
      ctx.rotate(Math.atan2(p.vy || 0, p.vx || 1));
      ctx.strokeStyle = 'rgba(217,140,140,0.35)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-4, 0); ctx.stroke();
      ctx.fillStyle = '#d98c8c'; ctx.strokeStyle = '#7d4545'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, 4.2, 2.6, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f4c4c4';
      ctx.beginPath(); ctx.arc(1.5, -0.8, 0.8, 0, TAU); ctx.fill();
      ctx.restore();
      continue;
    }
    if (p.kind === 'bullet') {
      ctx.strokeStyle = '#ffe9a0'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-p.vx * 0.022, -p.vy * 0.022);
      ctx.lineTo(0, 0);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    if (p.kind === 'bomb') {
      ctx.fillStyle = '#3a3f4d';
      ctx.beginPath(); ctx.ellipse(0, 0, 7, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#20242e';
      ctx.fillRect(-10, -2, 4, 4);
      ctx.restore();
      continue;
    }
    if (w.meteor) {
      /* КОТАКЛИЗМ: горящий метеорит — векторно (эмодзи ☄️ на canvas часть
         систем превращает в пустой квадрат, как и жук): тёмное каменное ядро
         с раскалённой кромкой по полёту, огненный ореол и сужающийся хвост
         вдоль вектора скорости; пламя хвоста мерцает */
      const ang = Math.atan2(p.vy || 0, p.vx || 1);
      ctx.rotate(ang);
      const fl = 0.75 + 0.25 * Math.sin(this.time * 31 + p.x * 0.13);
      const tg = ctx.createLinearGradient(-52 * fl, 0, 2, 0);
      tg.addColorStop(0, 'rgba(255,107,53,0)');
      tg.addColorStop(0.6, 'rgba(255,157,60,0.55)');
      tg.addColorStop(1, 'rgba(255,233,160,0.9)');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(-52 * fl, 0);
      ctx.quadraticCurveTo(-22, -8, 2, -6.5);
      ctx.lineTo(2, 6.5);
      ctx.quadraticCurveTo(-22, 8, -52 * fl, 0);
      ctx.closePath(); ctx.fill();
      const hg = ctx.createRadialGradient(0, 0, 2, 0, 0, 17);
      hg.addColorStop(0, 'rgba(255,243,192,0.95)');
      hg.addColorStop(0.55, 'rgba(255,157,60,0.7)');
      hg.addColorStop(1, 'rgba(255,107,53,0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(0, 0, 17, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4a2c17'; // каменное ядро
      ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffdf9e'; // раскалённая кромка навстречу полёту
      ctx.beginPath(); ctx.arc(2, -1, 3.2, 0, TAU); ctx.fill();
      ctx.restore();
      continue;
    }
    if (p.kind === 'yarn') {
      // клубок с нитками + искра фьюза
      ctx.rotate((p.t || this.time) * 7 * Math.sign(p.vx || 1));
      ctx.fillStyle = '#d9576a';
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#a83c4e'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, 6, 0.4, 2.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(1, -1, 8, 2.8, 5.2); ctx.stroke();
      ctx.restore();
      if (p.fuse !== undefined && p.fuse < 1.2) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 25);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.strokeStyle = 'rgba(255,90,60,' + (0.4 + 0.5 * pulse) + ')';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 13 + pulse * 3, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      continue;
    }
    if (w.cuke && p.st === 2) {
      // огурец-страшилка: пульсирующее кольцо зоны пуга и сам огурец боком
      const pr = 0.5 + 0.5 * Math.sin(this.time * 4);
      ctx.strokeStyle = 'rgba(150,230,140,' + (0.10 + 0.09 * pr).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, w.zone * (0.94 + 0.05 * pr), 0, TAU); ctx.stroke();
      ctx.rotate(-0.45);
      ctx.font = '19px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🥒', 0, 0);
      ctx.restore();
      continue;
    }
    if (w.spring && p.st === 2) {
      // пружина: тусклое тёплое кольцо зоны подброса + сжатая пружина,
      // которая едва заметно «дрожит» в ожидании
      const pr = 0.5 + 0.5 * Math.sin(this.time * 3);
      ctx.strokeStyle = 'rgba(255,215,110,' + (0.09 + 0.08 * pr).toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, w.triggerR * (0.96 + 0.04 * pr), 0, TAU); ctx.stroke();
      this.drawSpring(ctx, p, true);
      ctx.restore();
      continue;
    }
    if (w.spring) {
      // пружина в полёте: кувыркается (p.t в снапшотах не едет — как у
      // клубка, вращение от глобального времени со знаком скорости)
      ctx.rotate((p.t || this.time) * 7 * Math.sign(p.vx || 1));
      this.drawSpring(ctx, p, false);
      ctx.restore();
      continue;
    }
    if (w.soap) {
      // мыло в полёте: брусок кувыркается (прецедент клубка), пузыри следом
      // (лежащего мыла больше нет — лопнувший брусок рассыпает слой пикселей)
      ctx.rotate((p.t || this.time) * 7 * Math.sign(p.vx || 1));
      this.drawSoap(ctx, p);
      ctx.restore();
      continue;
    }
    if (w.molotov) {
      /* коктейль Мурзикова: бутылка кувыркается в полёте (прецедент
         мыла/пружины — вращение от ГЛОБАЛЬНОГО времени со знаком скорости;
         p.t в снапшотах не едет), горелка на шее мерцает */
      ctx.rotate((p.t || this.time) * 7 * Math.sign(p.vx || 1));
      this.drawMolotov(ctx, p);
      ctx.restore();
      continue;
    }
    if (w.boomerang) {
      /* рыбный бумеранг: векторный (эмодзи 🪃 — Unicode 13, на части систем
         пустой квадрат — прецедент жука); накручивается вокруг своей оси
         (вращение от ГЛОБАЛЬНОГО времени со знаком скорости — как у клубка/
         пружины: p.t в снапшотах не едет, у наблюдателя всегда 0) */
      ctx.rotate(this.time * 13 * Math.sign(p.vx || 1));
      this.drawBoomerang(ctx, p);
      ctx.restore();
      continue;
    }
    if (w.snow) {
      /* снежный ком: ВЕКТОРНЫЙ — белый шар с голубоватой тенью и снежными
         крапинками. Размер РАСТЁТ по мере таяния fuse (fuse едет по сети:
         snowRadius одинаков у симулятора и наблюдателя без доп. полей);
         вращение — от пройденного пути (p.x: у наблюдателя позиция едет
         лерпом/экстраполяцией — крапинки крутятся так же; знак не нужен:
         при движении влево p.x убывает и ком крутится в обратную сторону —
         как и должно быть при качении.
         У земли — снежные брызги из-под кома (фаза детерминирована от
         this.time — как у пузырей мыла, одинакова у обеих сторон) */
      const r = snowRadius(p, w.snow);
      ctx.save();
      ctx.rotate(p.x * 0.055);
      // шар: белый с голубоватой тенью к нижнему краю
      const sg = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.2, 0, 0, r * 1.05);
      sg.addColorStop(0, '#ffffff');
      sg.addColorStop(0.62, '#eef4ff');
      sg.addColorStop(1, '#bcd2ea');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(140,170,205,0.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // снежные крапинки на поверхности (крутятся вместе с комом)
      ctx.fillStyle = 'rgba(150,182,218,0.5)';
      ctx.beginPath(); ctx.arc(r * 0.42, -r * 0.22, r * 0.15, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-r * 0.38, r * 0.34, r * 0.12, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-r * 0.12, -r * 0.52, r * 0.09, 0, TAU); ctx.fill();
      ctx.restore();
      // блик (источник света неподвижен — не вращаем)
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.ellipse(-r * 0.34, -r * 0.42, r * 0.24, r * 0.13, -0.5, 0, TAU); ctx.fill();
      // брызги при катении: ком у земли — снежная крошка из-за борта
      if (this.terrain && this.terrain.isSolid(p.x, p.y + r + 5)) {
        const dir = p.vx >= 0 ? 1 : -1;
        for (let k = 0; k < 3; k++) {
          const ph = (this.time * 2.2 + k * 0.37) % 1;
          ctx.fillStyle = 'rgba(240,248,255,' + (0.5 * (1 - ph)).toFixed(2) + ')';
          ctx.beginPath();
          ctx.arc(-dir * (r * 0.5 + ph * 15), r * 0.55 - ph * 9 + (k - 1) * 2.5, 1.4 + ph * 1.9, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
      continue;
    }
    if (w.dynamite) {
      // динамит: шашка в грунте с горящим фитилём и отсчётом в десятых
      this.drawDynamite(ctx, p, false);
      ctx.restore();
      continue;
    }
    if (w.mine && p.st === 2) {
      ctx.font = '20px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('💣', 0, 0);
      const bl = 0.5 + 0.5 * Math.sin(this.time * 10);
      ctx.fillStyle = 'rgba(255,70,60,' + (0.4 + 0.6 * bl).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(0, -9, 2.6, 0, TAU); ctx.fill();
      /* замедлитель заведён: красное пульсирующее кольцо зоны + обратный
         отсчёт в десятых секунды над миной (fuseT едет снапшотом —
         наблюдатель видит те же цифры; писк — Sfx.mineTick, тикает по
         десятых у обеих сторон, game.js _updateMineBeeps) */
      if (p.fuseT > 0) {
        const pr = 0.5 + 0.5 * Math.sin(this.time * 14);
        ctx.strokeStyle = 'rgba(255,80,60,' + (0.22 + 0.33 * pr).toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, w.triggerR * (0.92 + 0.06 * pr), 0, TAU); ctx.stroke();
        ctx.font = 'bold 16px monospace';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(25,12,10,0.85)';
        ctx.strokeText(p.fuseT.toFixed(1), 0, -28);
        ctx.fillStyle = '#ff6a50';
        ctx.fillText(p.fuseT.toFixed(1), 0, -28);
      }
      ctx.restore();
      continue;
    }
    if (p.kind === 'mouse') { this.drawMouse(ctx, p); ctx.restore(); continue; }
    if (w.bug) {
      // супер-жук: векторное тело; в полёте — корпус по вектору скорости,
      // штрихи позади и взмахи крыльев
      if (p.st === 2) {
        const ang = Math.atan2(p.vy || 0, p.vx || 1);
        ctx.rotate(ang);
        if (Math.cos(ang) < 0) ctx.scale(1, -1);
        ctx.strokeStyle = 'rgba(255,220,120,0.5)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-14, -4); ctx.lineTo(-27, -4);
        ctx.moveTo(-14, 4); ctx.lineTo(-25, 4);
        ctx.stroke();
      } else {
        ctx.rotate(clamp((p.vy || 0) / 700, -0.6, 0.6));
        if (p.st === 1) ctx.rotate(Math.sin(this.time * 30) * 0.12);
        if (p.face === -1) ctx.scale(-1, 1);
      }
      this.drawBug(ctx, p);
      ctx.restore();
      continue;
    }
    if (w.bazooka && !p.small) {
      // базука: векторная ракета, нос смотрит по вектору скорости (эмодзи 🚀
      // не ориентировался по движению); при полёте влево переворот по вертикали.
      // !p.small — осколки кластера (рыбомёт) ракетой НЕ являются: падают
      // ниже эмодзи-веткой
      const ang = Math.atan2(p.vy || 0, p.vx || 1);
      ctx.rotate(ang);
      if (Math.cos(ang) < 0) ctx.scale(1, -1);
      this.drawRocket(ctx, p);
      ctx.restore();
      continue;
    }
    if (w.hive && p.st === 4) {
      // оса («Осиное гнездо»): векторная — эмодзи 🐝 в разных шрифтах
      // по-разному смотрит в сторону (прецедент жука); корпус по вектору
      // скорости (drawWasp рисует нос по +x — поворот и переворот здесь,
      // как у жука и базуки), крылья трепещут
      const ang = Math.atan2(p.vy || 0, p.vx || 1);
      ctx.rotate(ang);
      if (Math.cos(ang) < 0) ctx.scale(1, -1);
      this.drawWasp(ctx, p);
      ctx.restore();
      continue;
    }
    if (w.hive) {
      // гнездо в полёте: бумажный шарик с ульем-входом и тёплым светом внутри
      this.drawNest(ctx, p);
      ctx.restore();
      continue;
    }
    const tilt = clamp((p.vy || 0) / 700, -0.6, 0.6);
    ctx.rotate(tilt);
    if (p.kind === 'mouse' && p.st === 1) ctx.rotate(Math.sin(this.time * 30) * 0.12);
    const sizes = { milk: 21, rock: 22, pot: 22, mouse: 20, mint: 20, mine: 20, cuke: 20, cluster: p.small ? 14 : 20, valerian: 20, balloon: 20, blackhole: 24 };
    ctx.font = (sizes[p.kind] || 21) + 'px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (p.kind === 'mouse' && p.face === -1) ctx.scale(-1, 1);
    // осколки кластера ВСЕГДА рыбка (у носителя рыбомёта иконка — 🎣)
    ctx.fillText(p.small ? '🐠' : w.icon, 0, 1);
    ctx.restore();
  }
  /* самолёты авиаудара */
  for (const pl of this.planes) this.drawPlane(ctx, pl);
  /* ящики развозки припасов */
  for (const cr of this.crates) this.drawCrate(ctx, cr);
  for (const fx of this.chestFx) this.drawChestFx(ctx, fx);
  /* падающие кучки лавы и горящие пятна */
  for (const b of this.lavaBlobs) this.drawLavaBlob(ctx, b);
  for (const lv of this.lavas) this.drawLavaPatch(ctx, lv);
  /* капельки «Коктейля Мурзикова», летящие к местам воспламенения */
  for (const d of this.molotovDrops) this.drawMolotovDrop(ctx, d);
  /* точка лазерной указки */
  if (this.pointer) this.drawPointer(ctx, this.pointer);
};

/* маленький квадратик с остатком фьюза: мышь, мина, клубок, поля */
Game.prototype.drawFuseBadge = function (ctx, p) {
  const s = String(Math.ceil(p.fuse));
  const urgent = p.fuse < 3.05;
  ctx.save();
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const bw = Math.max(15, ctx.measureText(s).width + 9), bh = 15, bx = -bw / 2, by = -31;
  ctx.fillStyle = urgent ? 'rgba(122,22,16,0.85)' : 'rgba(16,18,28,0.72)';
  ctx.strokeStyle = urgent ? '#ff6b57' : '#ffd76a';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 4);
  else ctx.rect(bx, by, bw, bh);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = urgent ? '#ffd9d2' : '#fff2cc';
  ctx.fillText(s, 0, by + bh / 2 + 0.5);
  ctx.restore();
};

/* заводная мышь: бежит по земле, крутит ключом, пшется при взрыве.
   Вызывается уже в транслейте снаряда — не транслируем повторно! */
Game.prototype.drawMouse = function (ctx, p) {
  const t = this.time;
  const run = p.st === 1;
  const face = p.face || (p.vx >= 0 ? 1 : -1);
  ctx.save();
  if (!run) ctx.rotate(Math.sin(p.t * 10) * 0.25); // в полёте кувыркается
  ctx.scale(face, 1);

  // хвост
  ctx.strokeStyle = '#e8a0a8'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-9, 2);
  ctx.quadraticCurveTo(-16, 2 + Math.sin(t * 8) * 2.5, -20, -2 + Math.sin(t * 8) * 2.5);
  ctx.stroke();

  // тело и животик
  ctx.fillStyle = '#b7ada6';
  ctx.beginPath(); ctx.ellipse(0, 0, 10, 7, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#e6ddd4';
  ctx.beginPath(); ctx.ellipse(1, 3, 6, 3.5, 0, 0, TAU); ctx.fill();

  // мордочка
  ctx.fillStyle = '#b7ada6';
  ctx.beginPath();
  ctx.moveTo(6, -4);
  ctx.quadraticCurveTo(13, -2, 14.5, 1);
  ctx.lineTo(6, 3);
  ctx.closePath(); ctx.fill();

  // ушко
  ctx.beginPath(); ctx.arc(3.5, -6, 3.4, 0, TAU); ctx.fill();
  ctx.fillStyle = '#e8a0a8';
  ctx.beginPath(); ctx.arc(3.5, -6, 1.8, 0, TAU); ctx.fill();

  // глаз и нос
  ctx.fillStyle = '#2e2418';
  ctx.beginPath(); ctx.arc(9, -1.5, 1.1, 0, TAU); ctx.fill();
  ctx.fillStyle = '#e87080';
  ctx.beginPath(); ctx.arc(14.5, 1, 1.2, 0, TAU); ctx.fill();

  // лапки: семенят при беге
  ctx.strokeStyle = '#8f867f'; ctx.lineWidth = 2;
  const ph = run ? Math.sin(t * 26) : 0.3;
  ctx.beginPath();
  ctx.moveTo(-4, 5); ctx.lineTo(-4 + ph * 3, 9);
  ctx.moveTo(4, 5); ctx.lineTo(4 - ph * 3, 9);
  ctx.stroke();

  // заводной ключ
  ctx.save();
  ctx.translate(-3, -8);
  ctx.rotate(run ? t * 9 : t * 3);
  ctx.strokeStyle = '#d9b44a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(0, 5); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, -2, 4.2, 2.2, 0, 0, TAU); ctx.stroke();
  ctx.restore();

  // красная лампа: вот-вот хлюпнет
  if (run && p.fuse < 1.2 && ((t * 12) | 0) % 2 === 0) {
    ctx.fillStyle = 'rgba(255,80,60,0.9)';
    ctx.beginPath(); ctx.arc(-3, -11, 2.2, 0, TAU); ctx.fill();
  }
  ctx.restore();
};

/* векторный супер-жук: на системах без эмодзи 🪲 тот превращается в
   пустой квадрат, поэтому тело рисуем сами — купол надкрылий, голова,
   усики, лапки (семенят при беге), в полёте — взмахи крыльев */
Game.prototype.drawBug = function (ctx, p) {
  const t = this.time;
  const fly = p.st === 2;
  const run = p.st === 1;
  const swing = run ? Math.sin(t * 26) : 0;
  ctx.lineCap = 'round';

  // лапки
  ctx.strokeStyle = '#20401f';
  ctx.lineWidth = 1.6;
  for (let i = -1; i <= 1; i++) {
    const lx = i * 5;
    const ph = swing * (i === 0 ? -2 : 2);
    ctx.beginPath();
    ctx.moveTo(lx, 2);
    ctx.lineTo(lx - 3 + ph, 8);
    ctx.stroke();
  }

  // крыло в полёте: полупрозрачное, трепещет
  if (fly) {
    ctx.save();
    ctx.translate(-2, -5);
    ctx.rotate(-0.6 + Math.sin(t * 42) * 0.5);
    ctx.fillStyle = 'rgba(215,238,255,0.55)';
    ctx.beginPath(); ctx.ellipse(0, -6, 3.5, 7.5, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // надкрылья с швом и крапинками
  ctx.fillStyle = '#2f7d3a';
  ctx.strokeStyle = '#1d5426';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(-1, -1, 9, 6.5, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-1, -7); ctx.lineTo(-1, 5); ctx.stroke();
  ctx.fillStyle = '#1d5426';
  ctx.beginPath(); ctx.arc(-4.5, -2, 1.6, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(3, 0.5, 1.4, 0, TAU); ctx.fill();

  // голова, усики и глаз
  ctx.fillStyle = '#264f2c';
  ctx.beginPath(); ctx.arc(8.5, -1.5, 4, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#264f2c';
  ctx.beginPath();
  ctx.moveTo(10.5, -4); ctx.lineTo(13.5, -7);
  ctx.moveTo(9.5, -5); ctx.lineTo(11.5, -8.5);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(10, -2.5, 1.2, 0, TAU); ctx.fill();
};

/* векторная ракета базуки: нос по +x (вызывается уже в транслейте и
   повёрнутая по вектору скорости — не транслируем и не крутим повторно) */
Game.prototype.drawRocket = function (ctx, p) {
  // корпус
  ctx.fillStyle = '#d8dde6';
  ctx.strokeStyle = '#8a93a3';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-9, -3.5);
  ctx.lineTo(4, -3.5);
  ctx.quadraticCurveTo(10, -2, 12, 0);
  ctx.quadraticCurveTo(10, 2, 4, 3.5);
  ctx.lineTo(-9, 3.5);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // носовой конус
  ctx.fillStyle = '#e05545';
  ctx.beginPath();
  ctx.moveTo(6, -2.6);
  ctx.quadraticCurveTo(11, -1.4, 12.5, 0);
  ctx.quadraticCurveTo(11, 1.4, 6, 2.6);
  ctx.closePath(); ctx.fill();
  // плавники
  ctx.beginPath(); ctx.moveTo(-9, -3.5); ctx.lineTo(-12, -6.5); ctx.lineTo(-7.5, -1); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-9, 3.5); ctx.lineTo(-12, 6.5); ctx.lineTo(-7.5, 1); ctx.closePath(); ctx.fill();
  // иллюминатор
  ctx.fillStyle = '#7fb2e5';
  ctx.beginPath(); ctx.arc(1, 0, 1.8, 0, TAU); ctx.fill();
  // хвостовое пламя (дрожит)
  const fl = 4 + Math.sin(this.time * 40) * 1.6;
  ctx.fillStyle = 'rgba(255,170,60,0.85)';
  ctx.beginPath(); ctx.moveTo(-9, -2); ctx.lineTo(-9 - fl, 0); ctx.lineTo(-9, 2); ctx.closePath(); ctx.fill();
};

/* оса из «Осиного гнезда»: векторная (вызывается уже в транслейте — не
   транслируем повторно); нос по +x, вызывающий повернул по вектору скорости
   и сделал переворот при полёте влево. Жёлтое тело с чёрными полосами
   (полосы — клипом по эллипсу), тёмная голова, жало и два полупрозрачных
   крыла, трепещущие на своей частоте (у каждой осы свой сдвиг фазы от x) */
Game.prototype.drawWasp = function (ctx, p) {
  const t = this.time;
  // крылья: быстрый трепет, чуть смещены назад от центра
  const fl = Math.sin(t * 55 + p.x * 0.7);
  ctx.fillStyle = 'rgba(225,240,255,' + (0.38 + 0.22 * Math.abs(fl)).toFixed(3) + ')';
  ctx.beginPath(); ctx.ellipse(-1.5, -4.5 - fl, 4.6, 2.3, -0.45, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(1.5, -4 + fl, 3.8, 1.9, -0.3, 0, TAU); ctx.fill();
  // тело: жёлтый овал с чёрными полосами
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, 6, 3.6, 0, 0, TAU); ctx.clip();
  ctx.fillStyle = '#ffcf3f'; ctx.fillRect(-6, -4, 12, 8);
  ctx.fillStyle = '#2a2118';
  ctx.fillRect(-3.8, -4, 1.9, 8);
  ctx.fillRect(-0.5, -4, 1.9, 8);
  ctx.restore();
  // голова и жало
  ctx.fillStyle = '#2a2118';
  ctx.beginPath(); ctx.arc(5.6, 0, 2.2, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-6, -1.1); ctx.lineTo(-9.5, 0); ctx.lineTo(-6, 1.1); ctx.closePath(); ctx.fill();
};

/* «Осиное гнездо» в полёте: бумажный шарик — охристая сфера с «бумажными»
   дугами-волокнами и входным отверстием снизу; из отверстия пробивается
   тёплое пульсирующее свечение (осы внутри уже злые). Вращение в полёте —
   от ГЛОБАЛЬНОГО времени (направление от знак скорости): снапшоты время
   снаряда не несут, у наблюдателя p.t всегда 0 — гнездо крутилось бы
   только у симулятора */
Game.prototype.drawNest = function (ctx, p) {
  ctx.rotate(this.time * 5 * Math.sign(p.vx || 1));
  ctx.fillStyle = '#b98d54';
  ctx.beginPath(); ctx.ellipse(0, 0, 9, 8, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(122,88,48,0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(0, 0, 6.5, 0.4, 2.4); ctx.stroke();
  ctx.beginPath(); ctx.arc(-1, 1, 8, 2.8, 5.0); ctx.stroke();
  ctx.beginPath(); ctx.arc(1, -1, 4.5, 3.6, 5.8); ctx.stroke();
  // входное отверстие + пульсирующий свет осиного роя внутри
  ctx.fillStyle = '#3a2a18';
  ctx.beginPath(); ctx.ellipse(0, 4.5, 3.2, 2, 0, 0, TAU); ctx.fill();
  const gl = 0.5 + 0.5 * Math.sin(this.time * 9);
  ctx.fillStyle = 'rgba(255,207,63,' + (0.25 + 0.35 * gl).toFixed(3) + ')';
  ctx.beginPath(); ctx.ellipse(0, 4.5, 1.8, 1.1, 0, 0, TAU); ctx.fill();
};

/* «Пружина»: игрушечная пружина — деревянное основание, стальной витой
   винт (зигзаг) и красная верхняя площадка. Лежащая (lying) — сжатая и
   чуть дрожжит в ожидании; в полёте крутится (поворот делает вызывающий —
   как у клубка). Вызывается уже в транслейте снаряда — не транслируем! */
Game.prototype.drawSpring = function (ctx, p, lying) {
  const h = lying ? 11 : 17; // высота винта: лёжа сжата, в полёте растянута
  const wob = lying ? Math.sin(this.time * 2.6 + p.x * 0.13) * 0.7 : 0;
  // деревянное основание (двойной эллипс — верх и тень)
  ctx.fillStyle = '#6e4623';
  ctx.beginPath(); ctx.ellipse(0, 9.2, 11, 2.4, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#8a5a33';
  ctx.beginPath(); ctx.ellipse(0, 7.8, 11, 3.2, 0, 0, TAU); ctx.fill();
  // стальной винт: зигзаг от основания к верхней площадке
  ctx.strokeStyle = '#c8d2e0';
  ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-7, 6.5);
  for (let k = 0; k < 3; k++) {
    const ya = 6.5 - h * (2 * k + 1) / 6;
    const yb = 6.5 - h * (2 * k + 2) / 6;
    ctx.lineTo(7 + (k % 2 ? -wob : wob) * 0.5, ya);
    ctx.lineTo(-7 + (k % 2 ? wob : -wob) * 0.5, yb);
  }
  ctx.stroke();
  // красная площадка (с лёгким перекосом вместе с дрожью)
  ctx.save();
  ctx.translate(wob * 0.6, 6 - h);
  ctx.rotate(wob * 0.035);
  ctx.fillStyle = '#d9576a';
  ctx.beginPath(); ctx.ellipse(0, 0, 10, 3.4, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(-3, -1, 4, 1.4, -0.3, 0, TAU); ctx.fill();
  ctx.restore();
};

/* Скользкое мыло в полёте: ВЕКТОРНО (прецедент пружины/жука — эмодзи на
   canvas часть систем рисует непредсказуемо) — кувыркающийся брусок с
   пузырями-хвостом. Пузыри детерминированы от this.time (p.t в снапшотах
   не едет) — одинаковы у симулятора и наблюдателя. Лежащего мыла больше
   нет: лопнувший брусок рассыпает тонкий скользкий слой пикселей
   (drawSlipPatch), скольжение наступает наступлением на пиксель */
Game.prototype.drawSoap = function (ctx, p) {
  this._soapBar(ctx, 0, 0, 0);
  // пузыри-хвост за кувыркающимся бруском
  for (let k = 0; k < 3; k++) {
    const ph = (this.time * 1.7 + k * 0.33) % 1;
    ctx.fillStyle = 'rgba(235,245,255,' + (0.5 * (1 - ph)).toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(-11 - ph * 15, (k - 1) * 4.5 + Math.sin(this.time * 6 + k * 2.4) * 2, 1.4 + ph * 1.8, 0, TAU);
    ctx.fill();
  }
};

/* брусок мыла: скруглённый белок с бликом и отпечатком лапы (подушечка +
   три пальца) — «кошачья» подпись на общем виде бруска */
Game.prototype._soapBar = function (ctx, x, y, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = '#f4f9ff';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-9, -5.5, 18, 11, 4);
  else ctx.rect(-9, -5.5, 18, 11);
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,175,210,0.85)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.ellipse(-3.5, -2.6, 3.8, 1.5, -0.25, 0, TAU); ctx.fill();
  // отпечаток лапы
  ctx.fillStyle = 'rgba(150,185,220,0.8)';
  ctx.beginPath(); ctx.ellipse(1.5, 1.8, 2.6, 2.0, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(-1.4, -0.8, 0.9, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(1.5, -1.4, 0.9, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(4.4, -0.8, 0.9, 0, TAU); ctx.fill();
  ctx.restore();
};

/* Коктейль Мурзикова: зелёная стеклянная бутылка с зажжённой запонкой в
   горлышке — ВЕКТОРНО (прецедент жука/пружины/динамита: эмодзи на canvas
   часть систем превращает в пустой квадрат). Бутылка рисуется «стоя»
   (туловище внизу, горлышко вверху) — кувыркает её вызывающий (ветка
   w.molotov в drawProjectiles); пламя мерцает (фаза от this.time и p.x —
   одинакова у обеих сторон MP, на паузе замирает), тёплый ореол у запонки */
Game.prototype.drawMolotov = function (ctx, p) {
  ctx.save();
  // туловище: скруглённое зелёное стекло с обводкой
  ctx.fillStyle = 'rgba(98,168,98,0.92)';
  ctx.strokeStyle = 'rgba(46,98,54,0.9)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-5, -4, 10, 15, 3.5);
  else ctx.rect(-5, -4, 10, 15);
  ctx.fill(); ctx.stroke();
  // горлышко
  ctx.fillRect(-2.2, -10, 4.4, 7);
  ctx.strokeRect(-2.2, -10, 4.4, 7);
  // блик стекла
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.fillRect(-3.4, -2, 1.8, 10);
  // запонка: светлая тряпка, торчащая из горлышка
  ctx.strokeStyle = '#e8dcc0';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(1.6, -13.5); ctx.stroke();
  // пламя: тёплый ореол + две мерцающие капли
  const fl = 0.75 + 0.25 * Math.sin(this.time * 27 + (p.x || 0) * 0.11);
  const fg = ctx.createRadialGradient(1.6, -17, 1, 1.6, -17, 9);
  fg.addColorStop(0, 'rgba(255,190,90,' + (0.5 * fl).toFixed(3) + ')');
  fg.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.arc(1.6, -17, 9, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ff8c3a';
  ctx.beginPath();
  ctx.moveTo(1.6, -22 - 3 * fl);
  ctx.quadraticCurveTo(4.6, -17.5, 1.6, -14.5);
  ctx.quadraticCurveTo(-1.4, -17.5, 1.6, -22 - 3 * fl);
  ctx.fill();
  ctx.fillStyle = '#ffe9a0';
  ctx.beginPath();
  ctx.moveTo(1.6, -19.5 - 2 * fl);
  ctx.quadraticCurveTo(3.1, -17, 1.6, -15.2);
  ctx.quadraticCurveTo(0.1, -17, 1.6, -19.5 - 2 * fl);
  ctx.fill();
  ctx.restore();
};

/* Капелька «Коктейля Мурзикова»: горящая капля брызг, летящая дугой к месту
   воспламенения — светящееся ядро с тёплым ореолом и короткий хвост по
   вектору скорости (ВЕКТОРНО, прецедент drawMolotov/drawLavaBlob — эмодзи на
   canvas ненадёжны). Рисуют обе стороны MP: капельки симулятора по прилёту
   зажигают кучку лавы, капельки наблюдателя — чисто визуальны (цели приехали
   событием molotovPop, дуги те же — molotovDropArc) */
Game.prototype.drawMolotovDrop = function (ctx, d) {
  const vx = d.vx || 0, vy = d.vy || 0;
  const sp = Math.hypot(vx, vy) || 1;
  // хвост: три затухающие точки позади капли (вдоль обратной скорости)
  for (let k = 3; k >= 1; k--) {
    ctx.fillStyle = 'rgba(255,150,60,' + (0.28 - k * 0.07).toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(d.x - vx / sp * k * 3.2, d.y - vy / sp * k * 3.2, 1.7 - k * 0.35, 0, TAU);
    ctx.fill();
  }
  // тёплый ореол + светлое ядро
  const g = ctx.createRadialGradient(d.x, d.y, 0.5, d.x, d.y, 6);
  g.addColorStop(0, 'rgba(255,200,110,0.85)');
  g.addColorStop(1, 'rgba(255,110,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(d.x, d.y, 6, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath(); ctx.arc(d.x, d.y, 1.9, 0, TAU); ctx.fill();
};

/* Динамит: ВЕКТОРНО (прецедент пружины/жука) — красная шашка, воткнутая в
   грунт под лёгким наклоном, с горящим фитилём: длина фитиля пропорциональна
   остатку отсчёта (fuseT едет снапшотом — у обеих сторон одинакова), искра
   на конце мерцает и сыплет искрами/дымком (фаза детерминирована от
   this.time — как у пузырей мыла; на паузе замирает вместе с картинкой).
   Над шашкой — отсчёт в десятых (те же цифры, что у мины). preview=true —
   превью прицела: фитиль полный, без цифр */
Game.prototype.drawDynamite = function (ctx, p, preview) {
  const w = WEAPONS[p.w];
  const full = (w && w.dynFuse) || 3;
  const k = preview ? 1 : clamp((p.fuseT === undefined ? full : p.fuseT) / full, 0, 1);
  // шашка: скруглённый брусок с обёрткой (две тёмные полосы) и бликом
  ctx.save();
  ctx.rotate(-0.14);
  ctx.fillStyle = '#c8403a';
  ctx.strokeStyle = '#7e2622';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-4.5, -10, 9, 20, 3);
  else ctx.rect(-4.5, -10, 9, 20);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(126,38,34,0.85)';
  ctx.fillRect(-4.5, -6.5, 9, 2.2);
  ctx.fillRect(-4.5, 4.3, 9, 2.2);
  ctx.fillStyle = 'rgba(255,255,255,0.30)';
  ctx.fillRect(-3.2, -9, 1.8, 18);
  ctx.restore();
  // фитиль: сгорает к шашке по мере отсчёта (низ — у макушки, конь — искра)
  const len = 3.5 + 9.5 * k;
  const tipX = 2 + 2.5 * Math.sin(this.time * 2.2 + p.x * 0.13);
  const tipY = -10 - len;
  ctx.strokeStyle = '#8a6a4a';
  ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0.5, -9.5);
  ctx.quadraticCurveTo(3 + len * 0.3, -10 - len * 0.55, tipX, tipY);
  ctx.stroke();
  // искра на конце: мерцающее ядро с тёплым ореолом
  const fl = 0.8 + 0.2 * Math.sin(this.time * 27 + p.x * 0.13);
  const g = ctx.createRadialGradient(tipX, tipY, 0.5, tipX, tipY, 7 * fl);
  g.addColorStop(0, 'rgba(255,246,216,0.95)');
  g.addColorStop(0.5, 'rgba(255,157,60,0.55)');
  g.addColorStop(1, 'rgba(255,107,53,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(tipX, tipY, 7 * fl, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fff6d8';
  ctx.beginPath(); ctx.arc(tipX, tipY, 1.8, 0, TAU); ctx.fill();
  // искры в стороны (детерминированные фазы — одинаковы у обеих сторон)
  for (let i = 0; i < 3; i++) {
    const ph = (this.time * 2.8 + i * 0.37) % 1;
    const ang = -1.2 - i * 0.9 + Math.sin(this.time * 1.3 + i * 2.1) * 0.35;
    const d = 2 + ph * 8;
    ctx.fillStyle = 'rgba(255,210,92,' + (0.9 * (1 - ph)).toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(tipX + Math.cos(ang) * d, tipY + Math.sin(ang) * d, 1.2 * (1 - ph * 0.5), 0, TAU);
    ctx.fill();
  }
  // дымок над искрой
  const sm = (this.time * 0.8 + 0.3) % 1;
  ctx.fillStyle = 'rgba(150,150,150,' + (0.22 * (1 - sm)).toFixed(2) + ')';
  ctx.beginPath();
  ctx.arc(tipX + Math.sin(this.time * 1.7) * 3, tipY - 4 - sm * 12, 2 + sm * 3, 0, TAU);
  ctx.fill();
  // отсчёт в десятых над шашкой (как у мины: контур + тёплая цифра)
  if (!preview && p.fuseT > 0) {
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(25,12,10,0.85)';
    ctx.strokeText(p.fuseT.toFixed(1), 0, -38);
    ctx.fillStyle = '#ffb054';
    ctx.fillText(p.fuseT.toFixed(1), 0, -38);
  }
};

/* «Рыбный бумеранг»: векторный — две деревянные лапы-V (тёмный контур +
   светлая сердцевина + красные полоски у концов) и маленькая рыба
   на леске у правого конца («рыбный» в названии); рыба покачивается от
   this.time и x снаряда (прецедент фазы bubbles мыла — одинакова у обеих
   сторон). Вызывается уже в транслейте (и повёрнутым накруткой) — не
   транслируем и не крутим повторно! */
Game.prototype.drawBoomerang = function (ctx, p) {
  ctx.lineCap = 'round';
  // лапы-V: из центра вверх-влево и вверх-вправо (квадратичные кривые — лёгкий изгиб)
  const arms = () => {
    ctx.beginPath();
    ctx.moveTo(-12, -9);
    ctx.quadraticCurveTo(-5, -4, 0, 3);
    ctx.quadraticCurveTo(5, -4, 12, -9);
    ctx.stroke();
  };
  ctx.strokeStyle = '#6e4623'; // тёмное дерево — контур
  ctx.lineWidth = 7;
  arms();
  ctx.strokeStyle = '#c98d4b'; // светлое дерево — сердцевина
  ctx.lineWidth = 4;
  arms();
  // красные полоски у концов
  ctx.strokeStyle = '#e05545';
  ctx.lineWidth = 4.2;
  ctx.beginPath(); ctx.moveTo(-11.6, -8.8); ctx.lineTo(-10, -7.7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(11.6, -8.8); ctx.lineTo(10, -7.7); ctx.stroke();
  // рыбка на леске у правого конца (покачивается)
  ctx.strokeStyle = 'rgba(240,240,240,0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(12, -9); ctx.lineTo(14.6, -3.6); ctx.stroke();
  ctx.save();
  ctx.translate(15.2, -1.6);
  ctx.rotate(0.5 + Math.sin(this.time * 9 + p.x * 0.11) * 0.25);
  ctx.fillStyle = '#6fb7e8';
  ctx.beginPath(); ctx.ellipse(0, 0, 3.4, 2, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(-5.6, -1.8); ctx.lineTo(-5.6, 1.8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1e3a52';
  ctx.beginPath(); ctx.arc(1.6, -0.5, 0.6, 0, TAU); ctx.fill();
  ctx.restore();
};

/* самолёт авиаудара: cartoon-борт с котом-пилотом и винтом */
Game.prototype.drawPlane = function (ctx, pl) {
  const t = this.time;
  ctx.save();
  ctx.translate(pl.x, pl.y);
  ctx.scale(pl.dir, 1);

  // хвостовое оперение
  ctx.fillStyle = '#5d87b8';
  ctx.beginPath();
  ctx.moveTo(-24, -2); ctx.lineTo(-36, -15); ctx.lineTo(-18, -2);
  ctx.closePath(); ctx.fill();

  // фюзеляж
  ctx.fillStyle = '#7fa8d9';
  ctx.beginPath(); ctx.ellipse(0, 0, 34, 10, 0, 0, TAU); ctx.fill();

  // нос
  ctx.fillStyle = '#5d87b8';
  ctx.beginPath(); ctx.ellipse(26, 0, 9, 7.5, 0, 0, TAU); ctx.fill();

  // крыло
  ctx.fillStyle = '#4a6f9c';
  ctx.beginPath();
  ctx.moveTo(-8, 1); ctx.lineTo(10, 1); ctx.lineTo(1, 13);
  ctx.closePath(); ctx.fill();

  // кабина с котом-пилотом
  ctx.fillStyle = 'rgba(210,232,255,0.85)';
  ctx.beginPath(); ctx.arc(8, -7, 6.5, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#e8a24c';
  ctx.beginPath(); ctx.arc(8, -8, 3.8, 0, TAU); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(5.8, -10); ctx.lineTo(6.2, -14.5); ctx.lineTo(9, -11.5); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(9, -11.5); ctx.lineTo(11, -14.5); ctx.lineTo(11.8, -10); ctx.closePath(); ctx.fill();

  // винт (размытие от вращения)
  ctx.strokeStyle = 'rgba(50,60,80,0.5)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  const pr = Math.sin(t * 40) * 10;
  ctx.beginPath(); ctx.moveTo(34, -pr); ctx.lineTo(34, pr); ctx.stroke();
  ctx.fillStyle = '#39445c';
  ctx.beginPath(); ctx.arc(34, 0, 2.6, 0, TAU); ctx.fill();

  // груз в отсеке, пока не сброшен: бомба или ящик припасов
  // (у гостя drops пуст — для развозки смотрим на done)
  const hasLoad = pl.kind === 'supply' ? pl.done === 0 : pl.done < (pl.drops ? pl.drops.length : 4);
  if (hasLoad) {
    if (pl.kind === 'supply') {
      // мини-сундук под фюзеляжем, пока не сброшен
      ctx.fillStyle = '#a9743f';
      ctx.fillRect(-12, 11, 16, 10);
      ctx.strokeStyle = '#6e4623'; ctx.lineWidth = 1.5;
      ctx.strokeRect(-12, 11, 16, 10);
      ctx.fillStyle = '#b57e46'; // крышка-свод
      ctx.beginPath();
      ctx.moveTo(-12, 11); ctx.quadraticCurveTo(-4, 4, 4, 11);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd479'; // замок
      ctx.fillRect(-6, 12, 4, 5);
    } else {
      ctx.fillStyle = '#3a3f4d';
      ctx.beginPath(); ctx.ellipse(-4, 10, 5, 3, 0, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
};

/* «нервный» тик мимика (идея №80): единственный видимый признак мимика —
   едва заметный зуб из-под крышки, в шуме боя его легко не разглядеть, а
   укус 25 не прощает. Приземлившийся мимик изредка дёргается: раз в 4–7 с
   на ~0.25 с крышка подпрыгивает на 1–2 px (быстрый синус) и зуб на миг
   становится заметнее — внимательный игрок успеет уйти, невнимательный не
   заметит (баланс: тик РЕЖЕ и СКРОМНЕЕ, чем «подсказка» — мимик остаётся
   ловушкой для спешащих). Состояние НЕ вводится: фаза — ЧИСТАЯ функция
   this.time и Math.round(cr.x) (конвенция пузырей мыла/лавы/меток: одинакова
   у обеих сторон MP, на паузе замирает); cr.x по сети уже округлён
   (Math.round в sc снапшота) — хэш одинаков у обеих сторон. Падает только
   на landed (в полёте ящик и так покачивается). ИИ не тронут (детект
   мимика честный — cr.mimic) */
const MIMIC_TWITCH_MIN = 4;     // минимальный промежуток между тиками, с
const MIMIC_TWITCH_MAX = 7;     // максимальный промежуток между тиками, с
const MIMIC_TWITCH_T = 0.25;    // длительность тика, с
const MIMIC_TWITCH_LIFT = 1.6;  // высота подпрыгивания крышки, px
Game.prototype.drawCrate = function (ctx, cr) {
  const bob = cr.landed ? Math.sin(this.time * 3 + cr.x * 0.01) * 2 : 0;
  ctx.save();
  ctx.translate(cr.x, cr.y + bob);
  const g = 0.5 + 0.5 * Math.sin(this.time * 4);
  if (cr.golden) {
    /* золотой ящик: ореол ярче и крупнее + искорки над крышкой — редкий
       дроп должен замечаться с другой стороны карты */
    ctx.fillStyle = 'rgba(255,212,121,' + (0.16 + 0.14 * g).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(0, 2, 30 + g * 6, 0, TAU); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255,212,121,' + (0.08 + 0.10 * g).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(0, 2, 26 + g * 5, 0, TAU); ctx.fill();
  }
  if (!cr.landed) ctx.rotate(Math.sin(cr.t * 6) * 0.06); // в полёте покачивается
  /* тик мимика: фаза от времени и округлённого x — см. константы выше */
  let lidOpen = 0, toothK = 0;
  if (cr.landed && cr.mimic) {
    const h = Math.imul(Math.round(cr.x) ^ 0x9e3779b9, 2654435761) >>> 0;
    const period = MIMIC_TWITCH_MIN + (h % 1000) / 1000 * (MIMIC_TWITCH_MAX - MIMIC_TWITCH_MIN);
    const off = ((h >>> 10) % 1000) / 1000 * period;
    const u = (this.time + off) % period;
    if (u < MIMIC_TWITCH_T) {
      const k = Math.sin((u / MIMIC_TWITCH_T) * Math.PI); // 0→1→0 — быстрый прыжок
      lidOpen = k * (MIMIC_TWITCH_LIFT / 10); // _chestLid: подъём = open·10 px
      toothK = k;
    }
  }
  this._chestBody(ctx, false, cr.golden);
  this._chestLid(ctx, lidOpen, false, cr.golden);
  this._chestLock(ctx, cr.golden);
  if (cr.golden) this._chestGlitter(ctx);
  if (cr.mimic) { // едва заметный зуб из-под крышки (во время тика — заметнее на миг)
    ctx.fillStyle = 'rgba(242,238,228,' + (0.8 + 0.2 * toothK).toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(4, -4); ctx.lineTo(6.5, 1 + toothK * 1.4); ctx.lineTo(9, -4);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
};

/* корпус сундука: дерево, доски, оковки; gold — золотой ящик (секретное
   оружие): литой металл вместо дерева, светлые оковки; полость с зубами
   рисуется до корпуса (jaw — пасть мимика, видна только при открытой крышке) */
Game.prototype._chestBody = function (ctx, jaw, gold) {
  if (jaw) { // пасть: тёмный зев и зубы верхнего края корпуса
    ctx.fillStyle = '#4a1420';
    ctx.fillRect(-13, -7, 26, 5);
    ctx.fillStyle = '#f2eee4';
    for (let x = -12; x <= 6; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, -7); ctx.lineTo(x + 3, -12); ctx.lineTo(x + 6, -7);
      ctx.closePath(); ctx.fill();
    }
  } else {
    ctx.fillStyle = gold ? '#7a4d10' : '#3a2417';
    ctx.fillRect(-13, -7, 26, 5);
  }
  ctx.fillStyle = gold ? '#e2a63d' : '#a9743f';
  ctx.fillRect(-16, -4, 32, 18);
  ctx.strokeStyle = gold ? '#a06a1c' : '#6e4623'; ctx.lineWidth = 2;
  ctx.strokeRect(-16, -4, 32, 18);
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-16, 5); ctx.lineTo(16, 5); ctx.stroke();
  ctx.fillStyle = gold ? '#fff0c0' : '#8f97a6'; // оковки
  ctx.fillRect(-13, -4, 3, 18);
  ctx.fillRect(10, -4, 3, 18);
};

/* крышка: свод с окованной кромкой; open 0..1 — приоткрыта/открыта (шарнир
   у верхнего края корпуса); jaw — зубы на внутренней стороне крышки;
   gold — золотой ящик */
Game.prototype._chestLid = function (ctx, open, jaw, gold) {
  ctx.save();
  ctx.translate(0, -6 - open * 10);
  ctx.rotate(-open * 0.3);
  ctx.fillStyle = gold ? '#f0b84e' : '#b57e46';
  ctx.beginPath();
  ctx.moveTo(-16, 0); ctx.quadraticCurveTo(0, -14, 16, 0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = gold ? '#a06a1c' : '#6e4623'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = gold ? '#fff0c0' : '#8f97a6';
  ctx.fillRect(-16, -1, 32, 3);
  if (jaw && open > 0.2) { // зубы нижней стороны крышки
    ctx.fillStyle = '#f2eee4';
    for (let x = -12; x <= 6; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, 2); ctx.lineTo(x + 3, 8); ctx.lineTo(x + 6, 2);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
};

/* замок на корпусе — вместо звезды: «внутри тайна»; gold — золотой ящик */
Game.prototype._chestLock = function (ctx, gold) {
  ctx.fillStyle = gold ? '#fff3c0' : '#ffd479';
  ctx.fillRect(-4, -5, 8, 9);
  ctx.strokeStyle = gold ? '#8a5a17' : '#6e4623'; ctx.lineWidth = 1;
  ctx.strokeRect(-4, -5, 8, 9);
  ctx.fillStyle = gold ? '#8a5a17' : '#6e4623';
  ctx.beginPath(); ctx.arc(0, -1, 1.6, 0, TAU); ctx.fill();
  ctx.fillRect(-0.8, -1, 1.6, 4);
};

/* искорки над золотым ящиком: три мерцающие искры-звёздочки всплывают и
   тают — сверкание видно с другой стороны карты (золотой ящик редкий,
   его должны замечать). Чисто декоративный слой поверх крышки */
Game.prototype._chestGlitter = function (ctx) {
  ctx.fillStyle = '#fff3c0';
  for (let i = 0; i < 3; i++) {
    const ph = this.time * 1.9 + i * 2.1;
    const sx = Math.sin(ph * 1.3 + i) * 13;
    const rise = (ph * 9) % 16;               // всплывает и обнуляется
    const sy = -12 - rise;
    ctx.globalAlpha = Math.max(0, (1 - rise / 16)) * (0.5 + 0.5 * Math.cos(ph * 2.2));
    ctx.beginPath();
    ctx.moveTo(sx, sy - 2.6); ctx.lineTo(sx + 1.3, sy); ctx.lineTo(sx, sy + 2.6); ctx.lineTo(sx - 1.3, sy);
    ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;
};

/* золотые искорки из открытого сундука (анимация подбора) */
Game.prototype._chestSparkle = function (ctx, t) {
  ctx.fillStyle = '#ffd479';
  for (let i = 0; i < 3; i++) {
    const ph = (t * 20 + i * 7) % 14;
    ctx.globalAlpha = Math.max(0, 1 - ph / 14);
    ctx.beginPath();
    ctx.arc(-8 + i * 8 + Math.sin(t * 5 + i * 2) * 2, -8 - ph, 1.6, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
};

/* анимация смерти сундука: open — крышка открывается, сундук тает с
   искорками; bite — зубастая крышка раскрывается, дрожит и ХЛОПАЕТ как
   челюсть, потом сундук тает. Тикается в updateChestFx у обеих сторон.
   gold — золотой ящик (цвет сундука при открытии совпадает с подобраничным) */
Game.prototype.drawChestFx = function (ctx, fx) {
  const t = fx.t;
  const bite = fx.kind === 'bite';
  let open = 0, alpha = 1, dx = 0;
  if (bite) {
    if (t < 0.12) open = t / 0.12;                    // щёлк — раскрылась
    else if (t < 0.45) open = 1 + Math.sin(t * 42) * 0.04; // дрожит, готовая укусить
    else if (t < 0.55) { const k = (t - 0.45) / 0.10; open = 1 - k * k; } // ХЛОП
    else {
      open = 0;
      if (t < 0.8) dx = Math.sin(t * 60) * 1.6 * (0.8 - t) / 0.35; // отдача
    }
    if (t > 0.75) alpha = Math.max(0, 1 - (t - 0.75) / 0.25);
  } else {
    const k = Math.min(1, t / 0.3);
    open = k * k * (3 - 2 * k);                       // плавно открылся
    if (t > 0.5) alpha = Math.max(0, 1 - (t - 0.5) / 0.3);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(fx.x + dx, fx.y);
  this._chestBody(ctx, bite, fx.gold);
  this._chestLid(ctx, open, bite, fx.gold);
  if (!bite) this._chestLock(ctx, fx.gold);
  if (!bite && open > 0.3) this._chestSparkle(ctx, t);
  ctx.restore();
};

/* Пиксель огненной струи (огнемёт): рисуется в локальных координатах
   (drawProjectiles уже перенёс начало счёта в p.x,p.y). Капля огня: светящееся
   ядро с тёплым ореолом и язык пламени, тянущийся НАЗАД по вектору скорости.
   Размер и длина языка привязаны к fuse — остатку жизни пикселя (едет
   снапшотом, поэтому «догорание» одинаково у обеих сторон MP); мерцание — от
   this.time и позиции пикселя (фаза детерминирована, прецедент пузырей мыла и
   лавового пятна: на паузе замирает вместе с картинкой) */
Game.prototype.drawFlamePixel = function (ctx, p, w) {
  const fc = w.flame || {};
  const life = fc.life || 0.8;
  const k = clamp(p.fuse === undefined ? 1 : p.fuse / life, 0, 1); // 1 — свежий, 0 — догорает
  const sp = Math.hypot(p.vx || 0, p.vy || 0);
  const fl = 0.75 + 0.25 * Math.sin(this.time * 27 + p.x * 0.21 + p.y * 0.17);
  const r = (3.0 + 3.2 * k) * (0.85 + 0.3 * fl);
  if (sp > 1) {
    ctx.save();
    ctx.rotate(Math.atan2(p.vy, p.vx));
    const tg = ctx.createLinearGradient(-14 * k - 3, 0, 0, 0);
    tg.addColorStop(0, 'rgba(255,107,53,0)');
    tg.addColorStop(0.55, 'rgba(255,157,60,0.5)');
    tg.addColorStop(1, 'rgba(255,233,160,0.85)');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(-14 * k - 3, 0);
    ctx.quadraticCurveTo(-6, -r * 0.95, 0, -r * 0.7);
    ctx.lineTo(0, r * 0.7);
    ctx.quadraticCurveTo(-6, r * 0.95, -14 * k - 3, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, r * 2.6);
  g.addColorStop(0, 'rgba(255,248,214,0.95)');
  g.addColorStop(0.35, 'rgba(255,190,80,0.8)');
  g.addColorStop(0.7, 'rgba(255,110,40,0.32)');
  g.addColorStop(1, 'rgba(255,80,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r * 2.6, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,240,190,' + (0.7 + 0.25 * fl).toFixed(3) + ')';
  ctx.beginPath(); ctx.arc(0, -0.6, r * 0.55, 0, TAU); ctx.fill();
};

/* падающий сгусток лавы: кучка светящихся пикселей (форма из seed,
   та же что у осевшего слоя) */
Game.prototype.drawLavaBlob = function (ctx, b) {
  const prof = this.terrain.lavaProfile(b.seed);
  ctx.save();
  for (let dx = -prof.hw; dx <= prof.hw; dx++) {
    const hgt = prof.heights[dx + prof.hw];
    const x = Math.round(b.x + dx), y = Math.round(b.y);
    ctx.fillStyle = '#ff8c3a';
    ctx.fillRect(x, y - hgt, 1, hgt);
    ctx.fillStyle = '#ffd479';
    ctx.fillRect(x, y - hgt, 1, Math.max(1, hgt >> 1));
  }
  ctx.restore();
};

/* горящее пятно на земле: светящиеся пиксели на поверхности + свечение.
   ДВА вида источника, механика одна (лава и ОГОНЬ огнемёта): огонь светлее
   (жёлто-белая кромка) и мерцает чаще — игрок различает, что под ним горит,
   и откуда придёт урон */
Game.prototype.drawLavaPatch = function (ctx, lv) {
  const prof = this.terrain.lavaProfile(lv.seed);
  const fire = !!lv.fire;
  const fl = 0.5 + 0.5 * Math.sin(this.time * (fire ? 15 : 9) + lv.x);
  const body = fire ? '255,176,66' : '255,110,40';
  const core = fire ? '255,240,176' : '255,220,120';
  ctx.save();
  for (let dx = -prof.hw; dx <= prof.hw; dx++) {
    const hgt = prof.heights[dx + prof.hw];
    const x = Math.round(lv.x + dx);
    const gy = this.terrain.groundY(x, lv.y - 90, 180);
    const surf = gy !== null ? gy : lv.y;
    ctx.fillStyle = 'rgba(' + body + ',' + (0.75 + 0.25 * fl).toFixed(3) + ')';
    ctx.fillRect(x, surf - hgt + 1, 1, hgt);
    ctx.fillStyle = 'rgba(' + core + ',' + (0.5 + 0.4 * fl).toFixed(3) + ')';
    ctx.fillRect(x, surf - hgt + 1, 1, Math.max(1, hgt >> 1));
  }
  ctx.fillStyle = 'rgba(' + body + ',' + (0.16 + 0.10 * fl).toFixed(3) + ')';
  ctx.beginPath(); ctx.ellipse(lv.x, lv.y + 2, prof.hw + 6, 8, 0, 0, TAU); ctx.fill();
  ctx.restore();
};

/* Скользкий слой мыла: тонкая бледно-голубая плёнка из пикселей по
   поверхности (прецедент drawLavaPatch — форма из seed, но тоньше и шире:
   это «покрытие» рельефа, а не сгусток). Пиксели ложатся на МЕСТНУЮ
   поверхность колонки — взрыв смыл грунт, смывает и плёнку; колонок
   вне кадра не рисуем (слой широкий). Сверху — мерцающий блик и редкие
   восходящие пузыри (фаза детерминирована от this.time и x слоя —
   одинакова у обеих сторон MP) */
Game.prototype.drawSlipPatch = function (ctx, s) {
  const prof = s.prof || this.terrain.slipProfile(s.seed, soapSpread());
  const shim = 0.5 + 0.5 * Math.sin(this.time * 2.4 + s.x * 0.07);
  const cx0 = this.cam.x - 8, cx1 = this.cam.x + VIEW_W + 8; // колонки за кадром не рисуем
  ctx.save();
  for (let x = Math.max(Math.ceil(s.x - prof.hw), Math.floor(cx0)); x <= Math.min(s.x + prof.hw, cx1); x++) {
    const hgt = prof.heights[x - s.x + prof.hw];
    const gy = this.terrain.groundY(x, s.y - 40, 80);
    if (gy === null) continue;
    ctx.fillStyle = 'rgba(173,214,246,0.60)';
    ctx.fillRect(x, gy - hgt + 1, 1, hgt);
    ctx.fillStyle = 'rgba(238,247,255,' + (0.5 + 0.35 * shim).toFixed(2) + ')';
    ctx.fillRect(x, gy - hgt + 1, 1, 1);
  }
  // редкие пузыри, поднимающиеся над плёнкой (фаза от x слоя — у обеих сторон одинакова)
  for (let k = 0; k < 5; k++) {
    const bx = s.x - prof.hw + ((k * 137) % (prof.hw * 2));
    if (bx < cx0 || bx > cx1) continue;
    const gy = this.terrain.groundY(bx, s.y - 40, 80);
    if (gy === null) continue;
    const ph = (this.time * 0.4 + k * 0.41 + s.x * 0.013) % 1;
    ctx.fillStyle = 'rgba(235,245,255,' + (0.5 * (1 - ph)).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(bx, gy - 4 - ph * 16, 1.4 + (k % 3) * 0.6, 0, TAU); ctx.fill();
  }
  ctx.restore();
};

/* лазерная указка: луч от кота-стрелка, пульсирующая точка и кольцо
   радиуса приманки */
Game.prototype.drawPointer = function (ctx, pt) {
  const pw = WEAPONS[pt.w] || {};
  const R = pw.dotR || 110;
  const c = this.catAt(pt.team, pt.idx);
  const pulse = 0.5 + 0.5 * Math.sin(this.time * 8);
  ctx.save();
  if (c && c.alive) { // луч от кота к точке
    ctx.strokeStyle = 'rgba(255, 70, 60, 0.30)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(c.x, c.y - 6); ctx.lineTo(pt.x, pt.y); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 80, 70,' + (0.16 + 0.10 * pulse).toFixed(3) + ')';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(pt.x, pt.y, R, 0, TAU); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 60, 50,' + (0.14 + 0.12 * pulse).toFixed(3) + ')';
  ctx.beginPath(); ctx.arc(pt.x, pt.y, 12 + pulse * 3, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ff3b30';
  ctx.beginPath(); ctx.arc(pt.x, pt.y, 4, 0, TAU); ctx.fill();
  ctx.restore();
};

/* положение курсора в долях от центра экрана (-0.5..0.5) — для прокрутки под авиаудар */
Game.prototype.cursorNorm = function () {
  if (!this.aim.screen) return null;
  const r = canvas.getBoundingClientRect();
  if (!r.width) return null;
  return {
    nx: (this.aim.screen.x - r.left) / r.width - 0.5,
    ny: (this.aim.screen.y - r.top) / r.height - 0.5,
  };
};

/* экранная точка курсора -> мировые координаты (с учётом прокрутки камеры) */
Game.prototype.worldFromScreen = function (s) {
  if (!s) return null;
  const r = canvas.getBoundingClientRect();
  if (!r.width) return null;
  return {
    x: clamp((s.x - r.left) * (VIEW_W / r.width) + this.cam.x, 0, WORLD_W),
    y: clamp((s.y - r.top) * (VIEW_H / r.height) + this.cam.y, 0, WORLD_H),
  };
};

Game.prototype.drawAimUI = function (ctx) {
  if (this.state !== 'playing' || this.phase !== 'aim') return;
  if (!this.canLocalControl()) return;
  const c = this.activeCat();
  if (!c || !c.alive) return;
  const w = WEAPONS[this.selectedWeapon];
  /* Ранец не имеет прицела и снаряда: стрелка траектории не рисуется,
     а во время полёта не показываем и прицел другого выбранного оружия. */
  if (w.jetpack || c.jetActive) return;
  /* fixedPow (стрелковое, рыбомёт/артобстрел, авиаудары, телепорт):
     сила не регулируется — стрелка и подсказка траектории ВСЕГДА на
     фиксированном максимуме, а не растут от удержания кнопки */
  const power = w.fixedPow ? 100 : (this.aim.charging ? this.aim.power : 50);
  const a = this.aim.angle;

  /* авиаудар, лава, молния, телепорт и котаклизм: прицел в точке курсора
     по карте, выбор фиксируется при отпускании (следует за курсором даже
     при прокрутке). У метеорита — золотой
     перекрестие: секретное оружие должно различаться с первого взгляда */
  if (w.plane || w.lava || w.zap || w.teleport || w.meteor) {
    const tgt = this.airTarget || this.worldFromScreen(this.aim.screen);
    if (!tgt) return;
    /* молния: пунктирное кольцо ОКРЕСТНОСТИ удара (радиус w.radius) — разряд
       бьёт в самую высокую точку по X внутри него (под землёй и под навесом
       накрыть нельзя). ТОЧКУ удара НЕ показываем — игрок знает лишь ширину
       зоны поиска, куда именно уйдёт разряд, решают рельеф и случайность */
    if (w.zap) {
      ctx.save();
      ctx.strokeStyle = this.aim.charging ? 'rgba(159,208,255,0.85)' : 'rgba(159,208,255,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -this.time * 22;
      ctx.beginPath(); ctx.arc(tgt.x, tgt.y, w.radius, 0, TAU); ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = w.meteor
      ? (this.aim.charging ? 'rgba(255,170,70,0.95)' : 'rgba(255,212,121,0.6)')
      : (this.aim.charging ? 'rgba(255,212,121,0.9)' : 'rgba(255,255,255,0.5)');
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tgt.x, tgt.y, 26, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tgt.x - 36, tgt.y); ctx.lineTo(tgt.x + 36, tgt.y);
    ctx.moveTo(tgt.x, tgt.y - 36); ctx.lineTo(tgt.x, tgt.y + 36);
    ctx.stroke();
    return;
  }
  /* квантовый котик: ни стрелки, ни траектории — цель обмена выбирается
     кликом по котам. Кольцо на коте под курсором (кого схватим), яркое
     пульсирующее кольцо на выбранном коте, пунктирный «квантовый поводок»
     к курсору и значок обмена над котом (векторный — эмодзи на canvas
     ненадёжны, прецедент жука/бумеранга) */
  if (w.swap) {
    const pr = w.pickR || 55;
    const cur = this.worldFromScreen(this.aim.screen);
    let hover = null;
    if (cur) {
      let bd = pr;
      for (const k of this.cats) {
        if (!k.alive) continue;
        const d = dist(cur.x, cur.y, k.x, k.y - 6);
        if (d < bd) { bd = d; hover = k; }
      }
    }
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.5);
    if (hover && hover !== this.swapPick) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.3 + 0.25 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hover.x, hover.y - 6, 28, 0, TAU); ctx.stroke();
    }
    if (this.swapPick) {
      const pk = this.swapPick;
      ctx.strokeStyle = 'rgba(217,184,255,' + (0.7 + 0.3 * pulse).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -this.time * 26;
      ctx.beginPath(); ctx.arc(pk.x, pk.y - 6, 28 + pulse * 3, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      if (cur) {
        ctx.strokeStyle = 'rgba(217,184,255,0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 6]);
        ctx.beginPath(); ctx.moveTo(pk.x, pk.y - 6); ctx.lineTo(cur.x, cur.y); ctx.stroke();
        ctx.setLineDash([]);
      }
      // значок «обмен» над котом: две стрелки в разные стороны
      const gx = pk.x, gy = pk.y - 42;
      ctx.strokeStyle = 'rgba(217,184,255,0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gx - 8, gy - 3); ctx.lineTo(gx + 6, gy - 3);
      ctx.moveTo(gx + 6, gy - 3); ctx.lineTo(gx + 2, gy - 7);
      ctx.moveTo(gx + 6, gy - 3); ctx.lineTo(gx + 2, gy + 1);
      ctx.moveTo(gx + 8, gy + 4); ctx.lineTo(gx - 6, gy + 4);
      ctx.moveTo(gx - 6, gy + 4); ctx.lineTo(gx - 2, gy);
      ctx.moveTo(gx - 6, gy + 4); ctx.lineTo(gx - 2, gy + 8);
      ctx.stroke();
    }
    return;
  }
  /* динамит: шашка не летит и ставится ВСЕГДА прямо перед котом (в сторону
     его взгляда — куда смотрит прицел, на место не влияет); если под точкой
     нет грунта — шашка упадёт вертикально вниз, превью показывает линию
     падения (пунктир со стрелкой). Превью — только сама шашка в месте
     установки, БЕЗ кольца области поражения. Тот же drawDynamite
     (фитиль полный, без цифр) */
  if (w.dynamite) {
    const spot = this.dynamiteSpot(c);
    ctx.save();
    ctx.translate(spot.x, spot.y);
    this.drawDynamite(ctx, { x: spot.x, y: spot.y, w: this.selectedWeapon, fuseT: w.dynFuse || 3 }, true);
    if (spot.fall) { // грунта нет — шашка падает: пунктирная линия падения под шашкой
      ctx.strokeStyle = 'rgba(255,176,84,0.55)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(0, 50);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(-4, 45);
      ctx.lineTo(0, 52);
      ctx.lineTo(4, 45);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  /* огнемёт: ни стрелки мощности, ни точек траектории — снаряда нет, а дальность
     струи задаёт торможение огня, а не набор силы. Превью — КОНУС струи на
     flame.reach px с разбросом ±spread и пунктирная дуга дальности: «куда
     дотянет огонь» читается сразу, и видно, что кот дотянет лишь до ближайшего
     бугра */
  if (w.flame) {
    const fc = w.flame;
    const R = fc.reach || 170;
    const sp = fc.spread || 0.14;
    const hot = this.aim.charging;
    const ox = c.x, oy = c.y - 4;
    ctx.save();
    const g = ctx.createRadialGradient(ox, oy, 10, ox, oy, R);
    g.addColorStop(0, hot ? 'rgba(255,214,121,0.34)' : 'rgba(255,190,90,0.20)');
    g.addColorStop(0.65, hot ? 'rgba(255,120,40,0.18)' : 'rgba(255,120,40,0.10)');
    g.addColorStop(1, 'rgba(255,80,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox + Math.cos(a) * 16, oy + Math.sin(a) * 16);
    ctx.arc(ox, oy, R, a - sp, a + sp);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hot ? 'rgba(255,214,121,0.85)' : 'rgba(255,190,120,0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -this.time * 20; // дуга «бежит» — превью живое, на паузе замирает
    ctx.beginPath(); ctx.arc(ox, oy, R, a - sp, a + sp); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }
  /* пулемёт: веер пуль */
  if (w.burst) {
    ctx.strokeStyle = this.aim.charging ? 'rgba(255,212,121,0.8)' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    for (const da of [-w.burst.spread, 0, w.burst.spread]) {
      ctx.beginPath();
      ctx.moveTo(c.x + Math.cos(a + da) * 26, c.y - 4 + Math.sin(a + da) * 26);
      ctx.lineTo(c.x + Math.cos(a + da) * 160, c.y - 4 + Math.sin(a + da) * 160);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    return;
  }
  /* двустволка: веер дроби — как у пулемёта, но шире и длиннее (дробь летит
     быстрее и дальше); общую подсказку траектории пропускаем (для разброса
     единая дуга была бы враньём), а фиксированную стрелку рисует общая ветка ниже */  if (w.shotgun) {
    const sp = w.shotgun.spread || 0.1;
    ctx.strokeStyle = this.aim.charging ? 'rgba(255,212,121,0.8)' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    for (const da of [-sp, 0, sp]) {
      ctx.beginPath();
      ctx.moveTo(c.x + Math.cos(a + da) * 26, c.y - 4 + Math.sin(a + da) * 26);
      ctx.lineTo(c.x + Math.cos(a + da) * 180, c.y - 4 + Math.sin(a + da) * 180);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /* рейлган — БЕЗ отдельного превью: прицел общий, как у базуки/пулемёта —
     фиксированная стрелка орудия (fixedPow не растёт при удержании) +
     короткая ПРЯМАЯ подсказка луча (общая ветка ниже). Прежнее «читерское» превью (пунктирный луч на всю
     дальность 3840 px + свободная прокрутка камеры) убрано по просьбе
     владельца: линия огня больше не видна целиком */

  /* короткая подсказка траектории (с учётом ветра): точки только на
     расстояние ДВУХ стрелок мощности (2·(34+power·0.9) px) — хватает, чтобы
     поймать угол и начало дуги, но полный полёт всё ещё «на глаз» (прежняя
     полная траектория убиралась по желанию игрока). Балке и указке не рисуем —
     они не летят баллистически. Рейлгану рисуем ту же подсказку, но ПРЯМУЮ:
     у него grav/wind нулевые, луч летит по прямой — точки ложатся вдоль неё
     (скорость 900 — только для шага подсказки, на форму не влияет) */
  if (!w.shotgun && (w.minV > 0 || w.maxV > 0 || w.railgun)) {
    const v = (w.minV > 0 || w.maxV > 0) ? lerp(w.minV, w.maxV, power / 100) : 900;
    let x = c.x + Math.cos(a) * 24, y = c.y - 4 + Math.sin(a) * 24;
    let vx = Math.cos(a) * v, vy = Math.sin(a) * v;
    const dt = 1 / 40;
    const hintLen = 2 * (34 + power * 0.9);
    let traveled = 0, nextDot = 18;
    ctx.fillStyle = this.aim.charging ? 'rgba(255,224,130,0.9)' : 'rgba(255,255,255,0.32)';
    for (let i = 0; i < 240 && traveled < hintLen; i++) {
      const ox = x, oy = y;
      vx += this.wind * 30 * w.wind * dt;
      vy += GRAV * w.grav * dt;
      x += vx * dt; y += vy * dt;
      traveled += Math.hypot(x - ox, y - oy);
      if (this.terrain.isSolid(x, y) || x < -100 || x > WORLD_W + 100 || y > WORLD_H) break;
      if (traveled >= nextDot) {
        ctx.beginPath(); ctx.arc(x, y, this.aim.charging ? 3.2 : 2.2, 0, TAU); ctx.fill();
        nextDot += 18;
      }
    }
  }

  // стрелка орудия
  const len = 34 + power * 0.9;
  const ax = c.x + Math.cos(a) * len, ay = c.y - 4 + Math.sin(a) * len;
  const col = this.aim.charging ? '#ffd479' : 'rgba(255,255,255,0.85)';
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(c.x + Math.cos(a) * 20, c.y - 4 + Math.sin(a) * 20);
  ctx.lineTo(ax, ay);
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.translate(ax, ay); ctx.rotate(a);
  ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-4, -6.5); ctx.lineTo(-4, 6.5); ctx.closePath(); ctx.fill();
  ctx.restore();
};

Game.prototype.drawParticles = function (ctx) {
  for (const p of this.particles) {
    const k = p.life / p.max;
    const alpha = 1 - k;
    ctx.save();
    if (p.kind === 'flash') {
      const r = Math.max(1, p.size * (0.5 + k * 0.9));
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      if (p.color === '#fff3c0') { // обычный взрыв: тёплая вспышка
        g.addColorStop(0, 'rgba(255,246,200,' + (0.9 * alpha).toFixed(3) + ')');
        g.addColorStop(0.5, 'rgba(255,180,80,' + (0.5 * alpha).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,140,60,0)');
      } else { // молния/телепорт: холодный оттенок
        g.addColorStop(0, 'rgba(255,255,255,' + (0.9 * alpha).toFixed(3) + ')');
        g.addColorStop(0.5, hexA(p.color, 0.55 * alpha));
        g.addColorStop(1, hexA(p.color, 0));
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    } else if (p.kind === 'smoke') {
      ctx.globalAlpha = 0.35 * alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
    } else if (p.kind === 'ring') {
      // ударная волна: расходящееся тонкое кольцо
      const r = Math.max(1, p.size * (0.3 + k * 1.15));
      ctx.globalAlpha = (1 - k) * 0.5;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1 + 3 * (1 - k);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
    } else if (p.kind === 'spark') {
      // электрическая искра: короткий светящийся штрих по скорости
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.size * 0.5);
      ctx.beginPath();
      ctx.moveTo(p.x - p.vx * 0.016, p.y - p.vy * 0.016);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    } else if (p.kind === 'confetti') {
      ctx.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.life * 6 + p.size);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    } else if (p.kind === 'soul') {
      ctx.globalAlpha = Math.min(1, alpha * 1.6);
      this.drawGhost(ctx, p.x, p.y, p.size);
    } else if (p.kind === 'fire') {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.5, p.size * (1 - k * 0.6)), 0, TAU); ctx.fill();
    } else if (p.kind === 'trail') {
      // «хвост кометы»: мягкая светящаяся точка — ореол + ядро, сжимаются и тают
      const r = Math.max(0.6, p.size * (1 - k * 0.7));
      ctx.fillStyle = p.color;
      ctx.globalAlpha = (1 - k) * 0.28;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, TAU); ctx.fill();
      ctx.globalAlpha = (1 - k) * 0.85;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    } else {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.restore();
  }
};

/* Хит-маркер «твоё попадание зашло»: белое ✕ в позиции врага, куда попала
   ЛОКАЛЬНАЯ команда (спавнит damageCat — только симулятор). Четыре косые
   штриха слегка расходятся и гаснут за HITMARK_T с; два прохода — тёмная
   подложка + белое ядро: читается и на ярком небе, и в тёмной пещере
   (конвенция обводки имён и стрелки у края). Картинка — чистая функция
   (x, y, t): детерминирована, на паузе замирает вместе с t */
Game.prototype.drawHitmarks = function (ctx) {
  for (const m of this.hitmarkers) {
    const k = clamp(m.t / HITMARK_T, 0, 1);
    const a = 1 - k;                     // затухание
    const r0 = 4 + 8 * k, r1 = r0 + 5;   // лёгкое расходится
    ctx.save();
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0
        ? 'rgba(18,12,10,' + (0.7 * a).toFixed(3) + ')'
        : 'rgba(255,255,255,' + a.toFixed(3) + ')';
      ctx.lineWidth = pass === 0 ? 4 : 2;
      ctx.beginPath();
      for (let q = 0; q < 4; q++) {
        const ang = Math.PI / 4 + q * Math.PI / 2; // ✕: четыре штриха по диагоналям
        const cx = Math.cos(ang), cy = Math.sin(ang);
        ctx.moveTo(m.x + cx * r0, m.y + cy * r0);
        ctx.lineTo(m.x + cx * r1, m.y + cy * r1);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
};

/* «Память выстрела» (идея бэклога №84): редкие белые точки шлейфа — альфа
   и радиус гаснут к хвосту квадратично (молодой участок читаемый, старый
   почти невидим). Картинка — чистая функция точек и их возраста (this.time
   НЕ читается — детерминизм: обе стороны MP рисуют одинаково из своих же
   точек; на паузе замирает вместе с картинкой). Точки за окном камеры
   пропускаем — шлейф может быть шире кадра */
Game.prototype.drawShotTrail = function (ctx) {
  if (!this.shotPath || !this.shotPath.length) return;
  const x0 = this.cam.x - 20, x1 = this.cam.x + VIEW_W + 20;
  for (const pt of this.shotPath) {
    if (pt.x < x0 || pt.x > x1) continue;
    const k = clamp(pt.t / SHOT_TRAIL_T, 0, 1);
    const a = 0.55 * (1 - k) * (1 - k);
    if (a < 0.03) continue;
    ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.3 + 1.3 * (1 - k), 0, TAU);
    ctx.fill();
  }
};

Game.prototype.drawGhost = function (ctx, x, y, s) {
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(x, y - s * 0.2, s * 0.55, Math.PI, 0);
  ctx.lineTo(x + s * 0.55, y + s * 0.5);
  ctx.quadraticCurveTo(x + s * 0.28, y + s * 0.28, x, y + s * 0.5);
  ctx.quadraticCurveTo(x - s * 0.28, y + s * 0.72, x - s * 0.55, y + s * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a5a72';
  ctx.beginPath(); ctx.ellipse(x - s * 0.2, y - s * 0.25, s * 0.07, s * 0.11, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x + s * 0.2, y - s * 0.25, s * 0.07, s * 0.11, 0, 0, TAU); ctx.fill();
};

Game.prototype.drawFloaters = function (ctx) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 17px "Segoe UI", sans-serif';
  for (const f of this.floaters) {
    const k = f.life / f.max;
    ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10,12,20,0.8)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.restore();
};
