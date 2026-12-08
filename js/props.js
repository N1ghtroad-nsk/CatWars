/* ============================================================================
   КОРОБКИ И КОШАЧЬИ ДОМИКИ — объекты ландшафта в ТРИ СЛОЯ.

   Грузится ПОСЛЕ util.js (нужны TAU, mulberry32) и ДО terrain.js: класс
   Terrain берёт отсюда PROP_ART. Никаких импортов — классический скрипт,
   top-level const/function видны всем файлам через глобальную область.

   Каждый вариант рисуется ТРЕМЯ проходами в один штамп w×h (местные
   координаты 0..w, 0..h; низ на 8 px уходит в грунт):

     draw  → A_SOLID (254)  твёрдый остов: коллизия, взрывы, метка
                            «пиксель объекта» для computeSurfaceRef;
     back  → A_BACK  (252)  нутро — тёплая тёмная «нора». Рисуется вместе
                            с ландшафтом, то есть ЗА котами, и НЕ твёрдое:
                            кот стоит внутри, и за спиной у него стена,
                            а не небо;
     front → A_FRONT (251)  ближняя деталь — занавеска, перила, оторванная
                            стенка коробки. Рисуется чанками ПЕРЕД котами
                            (render.drawTerrainFront) и тоже НЕ твёрдое:
                            кот за ней прячется.

   Правило: ТВЁРДЫМ рисуем только то, во что кот реально УПИРАЕТСЯ (крыша,
   обод коробки, одна боковая стенка). Всё остальное — проходимое, иначе в
   домик нельзя войти.

   Порядок штампов — back → draw → front: твёрдое затирает задник, а в
   проёмах (prCarve) задник остаётся виден. Слои едут гостю тем же PNG
   карты: PNG хранит альфу побитово (как и метку 254).
   ========================================================================== */

function prRR(tc, x, y, w, h, r) {
  tc.beginPath();
  tc.moveTo(x + r, y);
  tc.arcTo(x + w, y, x + w, y + h, r);
  tc.arcTo(x + w, y + h, x, y + h, r);
  tc.arcTo(x, y + h, x, y, r);
  tc.arcTo(x, y, x + w, y, r);
  tc.closePath();
}
function prPoly(tc, pts) {
  tc.beginPath();
  tc.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) tc.lineTo(pts[i][0], pts[i][1]);
  tc.closePath();
}
/* вырезает область: fn() строит путь (и/или рисует). fill() вызываем всегда —
   иначе fn(), который только построил путь, ничего не прорежет. fillStyle —
   Непрозрачный: destination-out режет альфой заливки, и полупрозрачный цвет
   предыдущей операции вырезал бы дыру «напросвет» (на 16 %, а не на 100). */
function prCarve(tc, fn) {
  tc.save(); tc.globalCompositeOperation = 'destination-out';
  tc.fillStyle = '#000'; tc.globalAlpha = 1;
  fn(); tc.fill(); tc.restore();
}

const PR_CARD = {
  front: '#c69a68', top: '#dcbb87', side: '#a97c4f', edge: '#8a6136',
  core: '#e8cda3', dark: '#6d4c2b', tape: '#e3d0a4', tapeEdge: '#c9b47f'
};
const PR_WOOD = { plank: '#b6763f', plank2: '#a96b37', seam: '#8a5a2c', dark: '#6f4522' };
const PR_PAINT = { wall: '#4f8f8a', wall2: '#468179', seam: '#3a6d67', dark: '#2c534f' };

/* ---- картон/доски/плетение ---- */
function prCrate(tc, x, y, w, h, d) {
  tc.fillStyle = PR_CARD.top;
  prPoly(tc, [[x, y], [x + d, y - d], [x + w + d, y - d], [x + w, y]]); tc.fill();
  tc.fillStyle = PR_CARD.side;
  prPoly(tc, [[x + w, y], [x + w + d, y - d], [x + w + d, y + h - d], [x + w, y + h]]); tc.fill();
  tc.fillStyle = PR_CARD.front;
  tc.fillRect(x, y, w, h);
  tc.fillStyle = PR_CARD.edge;
  tc.fillRect(x, y + h - 3, w, 3);
  tc.fillRect(x + w - 2, y, 2, h);
  tc.fillStyle = 'rgba(255,240,215,0.35)';
  tc.fillRect(x, y, w, 2);
}
function prCardGrain(tc, x, y, w, h, rng) {
  tc.fillStyle = 'rgba(150,110,70,0.45)';
  for (let i = 0; i < (w * h) / 90; i++) {
    tc.fillRect((x + rng() * (w - 3)) | 0, (y + rng() * (h - 2)) | 0, 1 + ((rng() * 3) | 0), 1);
  }
}
function prCorrugate(tc, x, y, w) {
  tc.fillStyle = PR_CARD.core;
  for (let sx = x + 1; sx < x + w - 1; sx += 2) tc.fillRect(sx, y, 1, 2);
}
function prFish(tc, cx, cy, s, col) {
  tc.fillStyle = col;
  tc.beginPath(); tc.ellipse(cx, cy, 6 * s, 3.2 * s, 0, 0, TAU); tc.fill();
  prPoly(tc, [[cx + 5 * s, cy], [cx + 9 * s, cy - 3.4 * s], [cx + 9 * s, cy + 3.4 * s]]); tc.fill();
  tc.fillStyle = 'rgba(255,255,255,0.7)';
  tc.beginPath(); tc.arc(cx - 3 * s, cy - .6 * s, .9 * s, 0, TAU); tc.fill();
}
function prPaw(tc, cx, cy, s, col) {
  tc.fillStyle = col;
  tc.beginPath(); tc.ellipse(cx, cy + 1.4 * s, 2.8 * s, 2.2 * s, 0, 0, TAU); tc.fill();
  const P = [[-2.8, -2], [-1, -3.1], [1, -3.1], [2.8, -2]];
  for (const p of P) { tc.beginPath(); tc.ellipse(cx + p[0] * s, cy + p[1] * s, .85 * s, 1.1 * s, 0, 0, TAU); tc.fill(); }
}
function prYarn(tc, cx, cy, r, col, col2) {
  tc.fillStyle = col;
  tc.beginPath(); tc.arc(cx, cy, r, 0, TAU); tc.fill();
  tc.save();
  tc.beginPath(); tc.arc(cx, cy, r, 0, TAU); tc.clip();
  tc.strokeStyle = col2; tc.lineWidth = 1.4;
  for (let k = -2; k <= 2; k++) {
    tc.beginPath(); tc.ellipse(cx, cy, r * .95, r * .36, k * .6, 0, TAU); tc.stroke();
  }
  tc.restore();
  tc.fillStyle = 'rgba(255,255,255,0.35)';
  tc.beginPath(); tc.arc(cx - r * .35, cy - r * .4, r * .22, 0, TAU); tc.fill();
}
function prPlanks(tc, x, y, w, h, base, base2, seam, rng) {
  tc.fillStyle = base; tc.fillRect(x, y, w, h);
  for (let sx = x; sx < x + w; sx += 11) {
    tc.fillStyle = base2; tc.fillRect(sx, y, 5, h);
    tc.fillStyle = seam; tc.fillRect(sx + 5, y, 1, h);
  }
  tc.fillStyle = 'rgba(0,0,0,0.15)';
  for (let i = 0; i < w / 6; i++) tc.fillRect((x + rng() * (w - 4)) | 0, (y + rng() * (h - 6)) | 0, 2 + ((rng() * 5) | 0), 1);
}
/* тёплая «нора» в заднике: тёмная, чтобы светлые передники (занавески, перила,
   колокольчики) не сливались с нутром. Светлеет к низу — там лежит подушка. */
function prDen(tc, x, y, w, h, top, bot) {
  const g = tc.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top || '#241708'); g.addColorStop(1, bot || '#43301d');
  tc.fillStyle = g; tc.fillRect(x, y, w, h);
  tc.fillStyle = 'rgba(0,0,0,0.34)';                    // потолок в тени
  tc.fillRect(x, y, w, 5);
  tc.fillStyle = 'rgba(0,0,0,0.20)';                    // бока темнее — арка «обнимает» кота
  tc.fillRect(x, y, 4, h); tc.fillRect(x + w - 4, y, 4, h);
  tc.fillStyle = 'rgba(255,214,160,0.05)';
  tc.fillRect(x, y + h - 6, w, 6);
}
/* подушка-лежанка (обычно в заднике — кот сидит ПОВЕРХ неё); тон приглушённый,
   чтобы не спорить с передним планом */
function prCushion(tc, x, y, w, h, col, col2) {
  tc.fillStyle = col; prRR(tc, x, y, w, h, 3); tc.fill();
  tc.fillStyle = col2; prRR(tc, x + 2, y, w - 4, h * 0.4, 2); tc.fill();
}

/* ============================== КОРОБКИ ================================== */

/* 1. Открытая коробка-пенал: задник — внутренняя стенка картона */
function prBoxOpen(tc, rng) {
  const W = 104, H = 58;
  tc.fillStyle = PR_CARD.front;
  tc.fillRect(14, 14, 12, H - 14);
  tc.fillRect(78, 14, 12, H - 14);
  prCardGrain(tc, 14, 14, 12, H - 14, rng);
  prCardGrain(tc, 78, 14, 12, H - 14, rng);
  tc.fillStyle = PR_CARD.edge;
  tc.fillRect(14, 14, 2, H - 14);
  tc.fillRect(88, 14, 2, H - 14);
  prCorrugate(tc, 16, 14, 10); prCorrugate(tc, 80, 14, 10);
  tc.fillStyle = PR_CARD.dark;
  tc.fillRect(26, 14, 4, 36);
  tc.fillRect(74, 14, 4, 36);
  // отогнутые клапаны
  tc.fillStyle = PR_CARD.top;
  prPoly(tc, [[14, 14], [26, 14], [20, 2], [2, 4]]); tc.fill();
  prPoly(tc, [[78, 14], [90, 14], [102, 4], [84, 2]]); tc.fill();
  tc.fillStyle = PR_CARD.edge;
  prPoly(tc, [[2, 4], [20, 2], [20, 4], [3, 6]]); tc.fill();
  prPoly(tc, [[102, 4], [84, 2], [84, 4], [101, 6]]); tc.fill();
  tc.fillStyle = PR_CARD.side;
  prPoly(tc, [[14, 14], [18, 14], [8, 4], [2, 4]]); tc.fill();
  prPoly(tc, [[90, 14], [86, 14], [96, 4], [102, 4]]); tc.fill();
  tc.strokeStyle = PR_CARD.edge; tc.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    tc.beginPath(); tc.moveTo(17 + i * 3, 36); tc.lineTo(23 + i * 3, 27); tc.stroke();
  }
}
function prBoxOpenBack(tc, rng) {
  prDen(tc, 30, 14, 44, 40, '#33220f', '#5a3d22');
  tc.fillStyle = 'rgba(0,0,0,0.4)';                     // сгиб гофрокартона
  tc.fillRect(30, 30, 44, 2);
  tc.fillStyle = 'rgba(255,232,196,0.08)';
  tc.fillRect(30, 32, 44, 2);
  prFish(tc, 52, 22, 1, 'rgba(255,224,180,0.14)'); // штамп на дальней стенке
  tc.fillStyle = 'rgba(0,0,0,0.4)';                     // донышко
  tc.fillRect(30, 48, 44, 6);
}
/* ближняя стенка — ПЕРЕДНИК: ниже боковых, кот сидит за ней, торчат только уши */
function prBoxOpenFront(tc, rng) {
  tc.fillStyle = PR_CARD.front;
  prPoly(tc, [[14, 26], [40, 23], [64, 27], [90, 24], [90, 58], [14, 58]]); tc.fill();
  prCardGrain(tc, 14, 26, 76, 32, rng);
  tc.fillStyle = PR_CARD.core;                             // рваный срез: видна гофра
  prPoly(tc, [[14, 26], [40, 23], [64, 27], [90, 24], [90, 20], [64, 23], [40, 19], [14, 22]]); tc.fill();
  tc.fillStyle = 'rgba(120,86,50,0.55)';
  for (let sx = 17; sx < 90; sx += 2) tc.fillRect(sx, 21, 1, 3);
  tc.fillStyle = 'rgba(0,0,0,0.22)';                    // тень под срезом
  tc.fillRect(14, 26, 76, 2);
  tc.fillStyle = PR_CARD.edge;
  tc.fillRect(14, 55, 76, 3);
  tc.fillStyle = 'rgba(255,240,215,0.18)';
  tc.fillRect(14, 28, 76, 1);
}

/* 2. Заклеенный ящик — сплошной */
function prBoxTape(tc, rng) {
  prCrate(tc, 2, 14, 56, 48, 14);
  prCardGrain(tc, 2, 14, 56, 48, rng);
  tc.fillStyle = '#b0875a';
  prPoly(tc, [[2, 14], [17, 14], [2, 31]]); tc.fill();
  tc.fillStyle = PR_CARD.tape;
  prPoly(tc, [[26, 14], [40, 0], [52, 0], [38, 14]]); tc.fill();
  tc.fillRect(26, 14, 12, 45);
  tc.fillStyle = PR_CARD.tapeEdge;
  tc.fillRect(26, 14, 1, 45); tc.fillRect(37, 14, 1, 45);
  prPoly(tc, [[26, 14], [40, 0], [42, 0], [28, 14]]); tc.fill();
  tc.fillStyle = PR_CARD.tape;
  for (let i = 0; i < 4; i++) {
    prPoly(tc, [[26 + i * 3, 59], [27.5 + i * 3, 62], [29 + i * 3, 59]]); tc.fill();
  }
  prFish(tc, 14, 42, 1, PR_CARD.edge);
  tc.fillStyle = PR_CARD.edge;
  for (let i = 0; i < 2; i++) {
    const ax = 48 + i * 8;
    prPoly(tc, [[ax, 36], [ax + 3, 41], [ax + 1.2, 41], [ax + 1.2, 47], [ax - 1.2, 47], [ax - 1.2, 41], [ax - 3, 41]]); tc.fill();
  }
  tc.fillStyle = PR_CARD.edge; tc.fillRect(2, 14, 56, 1);
  prCorrugate(tc, 4, 15, 20);
}

/* 3. Две коробки — сплошная двухступенчатая площадка */
function prBoxStack(tc, rng) {
  prCrate(tc, 4, 44, 64, 40, 14);
  prCardGrain(tc, 4, 44, 64, 40, rng);
  tc.fillStyle = PR_CARD.tape; tc.fillRect(30, 44, 10, 36);
  tc.fillStyle = PR_CARD.tapeEdge; tc.fillRect(30, 44, 1, 36); tc.fillRect(39, 44, 1, 36);
  tc.fillStyle = PR_CARD.edge;
  prPoly(tc, [[4, 44], [18, 30], [22, 30], [8, 44]]); tc.fill();
  prFish(tc, 18, 66, .9, PR_CARD.edge);
  tc.strokeStyle = '#b39a72'; tc.lineWidth = 2;
  tc.beginPath(); tc.moveTo(4, 58); tc.lineTo(68, 58); tc.stroke();
  tc.fillStyle = 'rgba(90,60,32,0.45)';
  prPoly(tc, [[16, 44], [26, 34], [66, 34], [56, 44]]); tc.fill();
  prCrate(tc, 16, 12, 40, 26, 10);
  prCardGrain(tc, 16, 12, 40, 26, rng);
  tc.fillStyle = PR_CARD.tape;
  prPoly(tc, [[30, 12], [40, 2], [48, 2], [38, 12]]); tc.fill();
  tc.fillRect(30, 12, 8, 24);
  tc.fillStyle = PR_CARD.tapeEdge; tc.fillRect(30, 12, 1, 24);
  prCorrugate(tc, 18, 13, 10);
}

/* 4. Рваная коробка с пробоиной. Твёрдые — только верхний обод и ОДНА боковая
   стенка: кот заходит со свободной стороны и упругается в стенку. Ближняя
   стенка — передник с рваной дырой: сквозь неё видно нутро (заник) и кота
   внутри. flip = true — зеркальный вариант (boxTornR): вход справа,
   сплошная стенка слева. */
function prBoxTorn(tc, rng, flip) {
  const W = 82, H = 66;
  if (flip) { tc.save(); tc.translate(W, 0); tc.scale(-1, 1); }
  // верхний обод — твёрдая площадка 12 px, с отогнутым клапаном
  tc.fillStyle = PR_CARD.front; tc.fillRect(0, 14, W, 12);
  prCardGrain(tc, 0, 14, W, 12, rng);
  tc.fillStyle = PR_CARD.top;
  prPoly(tc, [[0, 14], [22, 14], [16, 3], [0, 6]]); tc.fill();
  tc.fillStyle = PR_CARD.edge; tc.fillRect(0, 3, 17, 2);
  tc.fillStyle = 'rgba(255,240,215,0.3)'; tc.fillRect(0, 14, W, 2);
  // рваный низ обода: торчит гофра
  tc.fillStyle = PR_CARD.core;
  for (let sx = 0; sx < W; sx += 4) tc.fillRect(sx, 24, 3, 2 + (sx % 3));
  tc.fillStyle = 'rgba(120,86,50,0.5)';
  for (let sx = 1; sx < W; sx += 2) tc.fillRect(sx, 22, 1, 2);
  // правая стенка — твёрдая, в неё кот и упирается
  tc.fillStyle = PR_CARD.side; tc.fillRect(W - 14, 26, 14, H - 26);
  prCardGrain(tc, W - 14, 26, 14, H - 26, rng);
  tc.fillStyle = PR_CARD.edge; tc.fillRect(W - 3, 26, 3, H - 26);
  tc.fillStyle = 'rgba(255,240,215,0.2)'; tc.fillRect(W - 14, 26, 2, H - 26);
  prCorrugate(tc, W - 12, 28, 10);
  prFish(tc, W - 7, 44, .7, 'rgba(90,60,32,0.6)');
  if (flip) tc.restore();
}
function prBoxTornBack(tc, rng, flip) {
  const W = 82, H = 66;
  if (flip) { tc.save(); tc.translate(W, 0); tc.scale(-1, 1); }
  prDen(tc, 0, 26, W - 14, H - 26, '#2b1c0d', '#4d351b');
  tc.fillStyle = 'rgba(255,232,196,0.07)';              // сгиб картона изнутри
  tc.fillRect(0, 38, W - 14, 2);
  prFish(tc, 30, 34, 1.2, 'rgba(255,224,180,0.13)');
  tc.fillStyle = 'rgba(0,0,0,0.42)';                    // донышко
  tc.fillRect(0, H - 8, W - 14, 8);
  if (flip) tc.restore();
}
/* ближняя стенка — ПЕРЕДНИК: проходимая, с рваной дырой в 3/4 высоты.
   Кот внутри виден ровно в дыре; всё, что закрыто стенкой, — скрыто. */
function prBoxTornFront(tc, rng, flip) {
  const W = 82, H = 66;
  if (flip) { tc.save(); tc.translate(W, 0); tc.scale(-1, 1); }
  tc.fillStyle = PR_CARD.front; tc.fillRect(0, 26, W - 14, H - 26);
  prCardGrain(tc, 0, 26, W - 14, H - 26, rng);
  tc.fillStyle = 'rgba(0,0,0,0.2)'; tc.fillRect(0, 26, W - 14, 2);
  tc.fillStyle = PR_CARD.edge; tc.fillRect(0, H - 3, W - 14, 3);
  tc.fillStyle = 'rgba(255,240,215,0.16)'; tc.fillRect(0, 28, W - 14, 1);
  const hole = (grow) => {
    const n = 20, wob = [1, .95, 1.04, .93, 1.02, .97, 1.05, .94, 1.01, .96, 1.03, .92,
                         1.0, .97, 1.05, .93, 1.02, .95, 1.04, .94];
    tc.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const rad = (16 + grow) * wob[i % wob.length];
      const px = 32 + Math.cos(a) * rad * 1.2, py = 46 + Math.sin(a) * rad;
      i ? tc.lineTo(px, py) : tc.moveTo(px, py);
    }
    tc.closePath();
  };
  prCarve(tc, () => { hole(0); tc.fill(); });             // именно fill: путь сам по себе не режет
  tc.fillStyle = PR_CARD.core;                             // лохмотья по краю дыры
  const FL = [[.2, 2], [.9, 3], [1.6, 2], [2.4, 3], [3.1, 2], [3.8, 3], [4.6, 2], [5.3, 3], [6.0, 2]];
  for (const [a, len] of FL) {
    const x1 = 32 + Math.cos(a) * 19.2, y1 = 46 + Math.sin(a) * 16;
    const x2 = 32 + Math.cos(a) * (19.2 + len), y2 = 46 + Math.sin(a) * (16 + len);
    tc.save(); tc.translate((x1 + x2) / 2, (y1 + y2) / 2); tc.rotate(a);
    tc.fillRect(-2, -1.4, 4.5, 2.8); tc.restore();
  }
  if (flip) tc.restore();
}

/* 5. Коробка-когтеточка в бечёвке: витки ДИАГОНАЛЬЮ, а не «жалюзи» */
function prBoxTwine(tc, rng) {
  prCrate(tc, 6, 14, 52, 44, 12);
  prCardGrain(tc, 6, 14, 52, 44, rng);
  const strand = (x0, y0, x1, y1, sag) => {
    tc.strokeStyle = '#a08a63'; tc.lineWidth = 3;
    tc.beginPath(); tc.moveTo(x0, y0 + 1); tc.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag + 1, x1, y1 + 1); tc.stroke();
    tc.strokeStyle = '#d3bb92'; tc.lineWidth = 2;
    tc.beginPath(); tc.moveTo(x0, y0); tc.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag, x1, y1); tc.stroke();
  };
  tc.save();
  prPoly(tc, [[6, 14], [58, 14], [58, 58], [6, 58]]); tc.clip();
  for (let k = -1; k < 4; k++) strand(6, 30 + k * 15, 58, 8 + k * 15, 3);
  for (let k = 0; k < 3; k++) strand(6, 22 + k * 16, 58, 46 + k * 16, 2.5);
  tc.restore();
  tc.save();
  prPoly(tc, [[58, 14], [70, 2], [70, 46], [58, 58]]); tc.clip();
  for (let k = 0; k < 3; k++) strand(58, 26 + k * 16, 70, 14 + k * 16, 1.5);
  tc.restore();
  tc.save();
  prPoly(tc, [[6, 14], [18, 2], [70, 2], [58, 14]]); tc.clip();
  for (let k = 0; k < 2; k++) strand(14 + k * 26, 14, 32 + k * 26, 2, 0);
  tc.restore();
  tc.strokeStyle = '#d9536a'; tc.lineWidth = 1.6;
  tc.beginPath(); tc.moveTo(63, 55); tc.quadraticCurveTo(55, 60, 46, 56); tc.stroke();
  prYarn(tc, 70, 50, 9, '#d9536a', '#a83a52');
}

/* ============================ ДОМИКИ ====================================
   Общее правило слоёв: ТВЁРДАЯ ТОЛЬКО КРЫША (платформа, о которую кот
   реально упирается). Всё ниже карниза — проходимые задник (стены и нутро,
   рисуются ЗА котами) и передник (занавеска, перила, сосулька — ПЕРЕД
   котами). Поэтому кот заходит в домик с любой стороны и стоит внутри,
   видимый на тёмном нутре. */

/* 1. Двускатный домик: твёрдые фронтон и дранка; нора — задник; колокольчик — передник */
function prHouseGable(tc, rng) {
  tc.fillStyle = '#8e4a44';
  prPoly(tc, [[0, 36], [44, 8], [88, 36], [79, 36], [44, 16], [9, 36]]); tc.fill();
  tc.save();
  prPoly(tc, [[0, 36], [44, 8], [88, 36], [79, 36], [44, 16], [9, 36]]); tc.clip();
  for (let ry = 0; ry < 4; ry++) {
    tc.fillStyle = ry % 2 ? '#a8564d' : '#87433d';
    tc.fillRect(0, 8 + ry * 8, 88, 4);
    tc.fillStyle = '#6f3630';
    tc.fillRect(0, 11 + ry * 8, 88, 1);
    for (let sx = (ry % 2) * 6; sx < 88; sx += 12) tc.fillRect(sx, 8 + ry * 8, 1, 4);
  }
  tc.restore();
  tc.fillStyle = '#6f3630'; tc.fillRect(38, 5, 12, 5);  // конёк
  tc.fillStyle = 'rgba(0,0,0,0.25)'; tc.fillRect(0, 34, 88, 2);
}
function prHouseGableBack(tc, rng) {
  const H = 90;
  prPlanks(tc, 10, 34, 68, H - 34, PR_WOOD.plank, PR_WOOD.plank2, PR_WOOD.seam, rng);
  // нора: свод + прямые бока до земли (кот стоит ПОВЕРХ этого)
  tc.fillStyle = '#1d1208';
  tc.beginPath(); tc.arc(44, 60, 22, 0, TAU); tc.fill();
  tc.fillRect(22, 60, 44, H - 60);
  const g = tc.createLinearGradient(0, 40, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(120,84,48,0.55)');
  tc.fillStyle = g;
  tc.beginPath(); tc.arc(44, 60, 22, 0, TAU); tc.fill();
  tc.fillRect(22, 60, 44, H - 60);
  tc.strokeStyle = PR_WOOD.dark; tc.lineWidth = 3;         // наличник свода
  tc.beginPath(); tc.arc(44, 60, 23.5, Math.PI, 0); tc.stroke();
  tc.fillStyle = 'rgba(255,226,180,0.06)';              // доски изнутри
  for (let sx = 14; sx < 74; sx += 11) tc.fillRect(sx, 36, 1, 12);
  prPaw(tc, 60, 48, 1.1, 'rgba(255,222,180,0.13)');
  prCushion(tc, 26, H - 14, 36, 10, '#8e3b4e', '#ad4a5d');
}
function prHouseGableFront(tc, rng) {
  tc.strokeStyle = '#d8b184'; tc.lineWidth = 1.4;       // верёвочка
  tc.beginPath(); tc.moveTo(44, 42); tc.lineTo(44, 54); tc.stroke();
  tc.fillStyle = '#e8c46a';                             // колокольчик
  tc.beginPath(); tc.arc(44, 58, 4.2, Math.PI, 0); tc.fill();
  tc.fillRect(40, 57.5, 8, 2.6);
  tc.fillStyle = '#b2912f'; tc.fillRect(43, 60, 2, 2.4);
}

/* 2. Иглу: твёрдая купольная крыша выше линии 44 px, ниже — проходимые
   блоки стены и тёмный лаз; сугроб и сосулька — передник */
function prHouseIgloo(tc, rng) {
  const cx = 40, cy = 66, rx = 38, ry = 58;
  const dome = () => { tc.beginPath(); tc.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU); tc.closePath(); };
  tc.save(); dome(); tc.clip();
  tc.rect(-10, 44, 110, 60); tc.clip();                 // ТВЁРДАЯ только «крыша»
  tc.fillStyle = '#e9f1f8'; tc.fillRect(0, 0, 80, 74);
  tc.fillStyle = '#c8d8e8';
  for (let i = 1; i <= 3; i++) tc.fillRect(cx - rx, cy - ry + i * 14, rx * 2, 2);
  for (let row = 0; row < 4; row++)
    for (let sx = cx - rx + 4 + (row % 2) * 9; sx < cx + rx; sx += 18)
      tc.fillRect(sx, cy - ry + row * 14, 2, 14);
  tc.fillStyle = 'rgba(150,178,205,0.45)';
  tc.beginPath(); tc.ellipse(cx + 20, cy - 6, 20, ry - 8, 0, 0, TAU); tc.fill();
  tc.restore();
  const arch = () => {
    tc.beginPath();
    tc.moveTo(22, 66); tc.lineTo(22, 44);
    tc.arc(40, 44, 18, Math.PI, 0);
    tc.lineTo(58, 66); tc.closePath();
  };
  prCarve(tc, () => { arch(); tc.fill(); });               // проём — не крыша
  tc.strokeStyle = '#b9cbdd'; tc.lineWidth = 3;
  tc.beginPath();
  tc.moveTo(21, 44); tc.arc(40, 44, 19, Math.PI, 0); tc.lineTo(59, 44);
  tc.stroke();
  prPaw(tc, 40, 15, 1.1, 'rgba(140,170,200,0.8)');
}
function prHouseIglooBack(tc, rng) {
  const cx = 40, cy = 66, rx = 38, ry = 58;
  tc.save();                                            // стена ниже карниза 44
  tc.beginPath(); tc.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU); tc.closePath();
  tc.rect(-10, 44, 110, 60); tc.clip();
  tc.fillStyle = '#e9f1f8'; tc.fillRect(0, 0, 80, 74);
  tc.fillStyle = '#c8d8e8'; tc.fillRect(cx - rx, 44, rx * 2, 2);
  for (let sx = cx - rx + 13; sx < cx + rx; sx += 18) tc.fillRect(sx, 46, 2, 20);
  tc.fillStyle = 'rgba(150,178,205,0.35)';
  tc.beginPath(); tc.ellipse(cx + 20, cy - 6, 20, ry - 8, 0, 0, TAU); tc.fill();
  tc.restore();
  prDen(tc, 22, 30, 36, 36, '#161d29', '#2c3849');    // нутро лаза
  tc.fillStyle = 'rgba(220,235,250,0.07)';
  tc.fillRect(22, 45, 36, 2);
  prCushion(tc, 26, 58, 28, 8, '#41706a', '#5b918a');
}
function prHouseIglooFront(tc, rng) {
  tc.fillStyle = '#f2f8ff';                             // сугроб у порога
  tc.beginPath();
  tc.moveTo(18, 66);
  tc.quadraticCurveTo(26, 58, 34, 63);
  tc.quadraticCurveTo(42, 68, 50, 61);
  tc.quadraticCurveTo(57, 57, 62, 66);
  tc.closePath(); tc.fill();
  tc.fillStyle = 'rgba(170,200,225,0.6)';
  tc.fillRect(18, 64, 44, 2);
  tc.fillStyle = '#dcecf8';                             // сосулька со свода
  prPoly(tc, [[38, 27], [42, 27], [40.5, 36]]); tc.fill();
}

/* 3. Домик-чердак: твёрдые козырёк и матрас-лежанка; стены и нора — задник;
   занавеска — передник */
function prHouseLoft(tc, rng) {
  tc.fillStyle = '#cf9150'; prRR(tc, 16, 15, 56, 11, 4); tc.fill();
  tc.fillStyle = '#e9b06a'; prRR(tc, 16, 12, 56, 9, 4); tc.fill();
  tc.fillStyle = '#f6d29a'; prRR(tc, 20, 14, 48, 3, 2); tc.fill();
  tc.fillStyle = '#8e3b35'; tc.fillRect(2, 24, 82, 9);
  tc.fillStyle = '#dd7168'; tc.fillRect(2, 24, 82, 2);
  tc.fillStyle = '#6f2c28'; tc.fillRect(2, 31, 82, 2);
  prPaw(tc, 62, 17, 1, 'rgba(140,95,45,0.55)');
}
function prHouseLoftBack(tc, rng) {
  const H = 84;
  prPlanks(tc, 8, 32, 70, H - 32, PR_PAINT.wall, PR_PAINT.wall2, PR_PAINT.seam, rng);
  tc.fillStyle = '#101e1f';                             // дверной проём
  tc.beginPath();
  tc.moveTo(26, H); tc.lineTo(26, 56); tc.arc(44, 56, 18, Math.PI, 0); tc.lineTo(62, H);
  tc.closePath(); tc.fill();
  const g = tc.createLinearGradient(0, 40, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(60,110,108,0.5)');
  tc.fillStyle = g; tc.fill();
  tc.strokeStyle = PR_PAINT.dark; tc.lineWidth = 3;        // наличник
  tc.beginPath(); tc.moveTo(25, H); tc.lineTo(25, 56); tc.arc(44, 56, 19, Math.PI, 0); tc.lineTo(63, H); tc.stroke();
  tc.fillStyle = '#0a1415';                             // дальнее окошко
  tc.beginPath(); tc.arc(34, 62, 6.5, 0, TAU); tc.fill();
  tc.fillStyle = '#cfe4ea';
  tc.beginPath(); tc.arc(34, 62, 5, 0, TAU); tc.fill();
  tc.fillStyle = '#101e1f';
  tc.fillRect(33, 57, 2, 10); tc.fillRect(29, 61, 10, 2);
  tc.fillStyle = 'rgba(255,236,180,0.08)';              // лунная дорожка на пол
  prPoly(tc, [[29, 68], [39, 68], [46, H], [22, H]]); tc.fill();
  prCushion(tc, 40, H - 12, 26, 8, '#8e3b4e', '#ad4a5d');
}
function prHouseLoftFront(tc, rng) {
  tc.strokeStyle = '#d8c08a'; tc.lineWidth = 2;         // верёвочка занавески
  tc.beginPath(); tc.moveTo(24, 40); tc.lineTo(64, 40); tc.stroke();
  tc.fillStyle = '#c9a06a';                             // ткань, задёрнутая набок
  prPoly(tc, [[26, 40], [42, 40], [39, 74], [28, 74]]); tc.fill();
  tc.fillStyle = 'rgba(90,62,30,0.35)';
  for (let i = 0; i < 3; i++) tc.fillRect(30 + i * 4, 42 + i, 1.6, 30 - i * 2);
  tc.fillStyle = '#e0c48a'; tc.fillRect(26, 40, 16, 3);
  tc.fillStyle = '#8f6a3c'; tc.fillRect(26, 56, 16, 3); // подвязка
  tc.fillStyle = '#e0c48a';
  tc.beginPath(); tc.arc(41, 56, 2.8, 0, TAU); tc.fill();
  tc.strokeStyle = '#c9a06a'; tc.lineWidth = 2;
  tc.beginPath(); tc.moveTo(56, 40); tc.quadraticCurveTo(58, 52, 55, 64); tc.stroke();
}

/* 4. Домик с террасой: твёрдые настил террасы, крыша будки и трап; стены,
   нора и нутро будки — задник; перила — передник */
function prHouseTerrace(tc, rng) {
  for (let x = 56; x <= 86; x++) {                      // трап (по нему ходят)
    const y = Math.round(41 + (x - 56) * (45 / 30));
    tc.fillStyle = PR_WOOD.plank; tc.fillRect(x, y, 1, 6);
    tc.fillStyle = '#c98b4e'; tc.fillRect(x, y, 1, 2);
    tc.fillStyle = PR_WOOD.dark; tc.fillRect(x, y + 5, 1, 1);
    if (x % 5 === 1) { tc.fillStyle = PR_WOOD.seam; tc.fillRect(x, y, 1, 6); }
  }
  tc.fillStyle = '#8d5a30'; tc.fillRect(2, 32, 84, 9);  // настил террасы
  tc.fillStyle = '#a9713f'; tc.fillRect(2, 32, 84, 3);
  tc.fillStyle = '#6f4522'; tc.fillRect(2, 39, 84, 2);
  tc.fillStyle = PR_WOOD.dark; tc.fillRect(6, 7, 34, 4);   // крыша будки
  tc.fillStyle = '#8d5a30'; tc.fillRect(8, 11, 30, 3);
  prYarn(tc, 46, 28, 4, '#e0c05a', '#b2912f');
}
function prHouseTerraceBack(tc, rng) {
  const H = 88;
  prPlanks(tc, 6, 41, 76, H - 41, PR_WOOD.plank, PR_WOOD.plank2, PR_WOOD.seam, rng);
  tc.fillStyle = '#1d1208';                             // нора
  tc.beginPath(); tc.arc(28, 62, 21, 0, TAU); tc.fill();
  tc.fillRect(7, 62, 42, H - 62);
  const g = tc.createLinearGradient(0, 42, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(120,84,48,0.5)');
  tc.fillStyle = g;
  tc.beginPath(); tc.arc(28, 62, 21, 0, TAU); tc.fill();
  tc.fillRect(7, 62, 42, H - 62);
  tc.strokeStyle = PR_WOOD.dark; tc.lineWidth = 3;
  tc.beginPath(); tc.arc(28, 62, 22.5, Math.PI, 0); tc.stroke();
  prCushion(tc, 12, H - 12, 32, 8, '#41706a', '#5b918a');
  prPlanks(tc, 8, 14, 30, 18, PR_WOOD.plank2, PR_WOOD.plank, PR_WOOD.seam, rng);
  tc.fillStyle = '#241708'; tc.fillRect(16, 17, 14, 11); // нутро будки
  tc.fillStyle = 'rgba(255,236,180,0.12)'; tc.fillRect(16, 24, 14, 4);
  tc.strokeStyle = PR_WOOD.dark; tc.lineWidth = 2; tc.strokeRect(16, 17, 14, 11);
  tc.fillStyle = PR_WOOD.dark;                             // тумбы трапа
  tc.fillRect(68, 60, 4, 28); tc.fillRect(80, 78, 4, 10);
}
function prHouseTerraceFront(tc, rng) {
  tc.fillStyle = '#c98b4e';                             // ближняя жердь перил
  tc.fillRect(42, 20, 44, 4);
  tc.fillStyle = '#8a5a2c';
  tc.fillRect(42, 23, 44, 1.5);
  for (let sx = 46; sx < 86; sx += 13) tc.fillRect(sx, 20, 3, 12);
}

/* 5. Домик-корзинка: твёрдый только оплеченный ободок; плетёное тело, ручка
   и нутро — задник; выбившиеся пряди — передник */
function prHouseBasket(tc, rng) {
  tc.fillStyle = '#8a6132'; tc.fillRect(6, 20, 74, 8);  // обод — платформа
  tc.fillStyle = '#a3763f'; tc.fillRect(6, 20, 74, 2);
  tc.fillStyle = '#6d4a24'; tc.fillRect(6, 26, 74, 2);
  for (let sx = 12; sx < 80; sx += 9) { tc.fillStyle = 'rgba(60,40,18,0.5)'; tc.fillRect(sx, 20, 2, 8); }
}
function prHouseBasketBack(tc, rng) {
  const body = () => {
    tc.beginPath();
    tc.moveTo(10, 28); tc.lineTo(76, 28); tc.lineTo(80, 76); tc.lineTo(6, 76);
    tc.closePath();
  };
  tc.fillStyle = '#c99a5b'; body(); tc.fill();
  tc.save(); body(); tc.clip();
  for (let y = 30; y < 76; y += 6) {
    tc.fillStyle = ((y / 6) | 0) % 2 ? '#b3854a' : '#d0a566';
    tc.fillRect(0, y, 92, 3);
    tc.fillStyle = '#9a6f3c'; tc.fillRect(0, y + 3, 92, 1);
  }
  for (let sx = 8; sx < 84; sx += 7) { tc.fillStyle = 'rgba(120,84,40,0.5)'; tc.fillRect(sx, 28, 2, 48); }
  tc.fillStyle = 'rgba(90,60,28,0.3)'; tc.fillRect(58, 28, 34, 48);
  tc.restore();
  tc.strokeStyle = '#8a6132'; tc.lineWidth = 4; tc.lineCap = 'round';
  tc.beginPath(); tc.arc(43, 22, 15, Math.PI * 1.12, Math.PI * 1.88); tc.stroke();
  prDen(tc, 25, 34, 36, 36, '#2a1b0c', '#4a3218');    // нутро корзины
  tc.fillStyle = 'rgba(0,0,0,0.4)';
  for (let sx = 27; sx < 60; sx += 7) tc.fillRect(sx, 34, 2, 36);
  tc.fillStyle = 'rgba(230,190,130,0.06)';
  for (let y = 36; y < 70; y += 6) tc.fillRect(25, y, 36, 2);
  prCushion(tc, 30, 62, 26, 8, '#8e3b4e', '#ad4a5d');
  tc.strokeStyle = '#7d5729'; tc.lineWidth = 1;
  tc.beginPath(); tc.moveTo(19, 75); tc.lineTo(19, 40); tc.arc(43, 40, 24, Math.PI, 0); tc.lineTo(67, 75); tc.stroke();
  prYarn(tc, 78, 68, 7, '#7fb3d9', '#4d84ad');
}
function prHouseBasketFront(tc, rng) {
  tc.strokeStyle = '#c99a5b'; tc.lineWidth = 2.4;       // выбившаяся прядь
  tc.beginPath(); tc.moveTo(30, 30); tc.quadraticCurveTo(24, 46, 28, 62); tc.stroke();
  tc.strokeStyle = '#e0bd85'; tc.lineWidth = 1.2;
  tc.beginPath(); tc.moveTo(56, 34); tc.quadraticCurveTo(62, 50, 58, 66); tc.stroke();
}

/* Таблица вариантов: w×h — размер штампа; draw — твёрдый остов, back/front —
   необязательные проходимые слои. Правило: ТВЁРДЫМ рисуем только то, во что кот
   реально упирается (крыша, обод, одна боковая стенка у коробки), остальное —
   задник/передник, иначе кот не может войти. Пропорции выверены по коту
   (r = 15, ≈30 px в ширину, ~41 px с ушами, прыжок ~103 px). */
const PROP_ART = {
  boxOpen:  { w: 104, h: 58, draw: prBoxOpen, back: prBoxOpenBack, front: prBoxOpenFront },
  boxTape:  { w: 76,  h: 62, draw: prBoxTape },
  boxStack: { w: 88,  h: 84, draw: prBoxStack },
  // пробоина: flip = зеркало. Разные функции, чтобы гостю не ехать флагом
  boxTorn:  { w: 82,  h: 66,
              draw: (tc, rng) => prBoxTorn(tc, rng, false),
              back: (tc, rng) => prBoxTornBack(tc, rng, false),
              front: (tc, rng) => prBoxTornFront(tc, rng, false) },
  boxTornR: { w: 82,  h: 66,
              draw: (tc, rng) => prBoxTorn(tc, rng, true),
              back: (tc, rng) => prBoxTornBack(tc, rng, true),
              front: (tc, rng) => prBoxTornFront(tc, rng, true) },
  boxTwine: { w: 82,  h: 58, draw: prBoxTwine },
  houseGable:   { w: 88, h: 90, draw: prHouseGable,   back: prHouseGableBack,   front: prHouseGableFront },
  houseIgloo:   { w: 80, h: 74, draw: prHouseIgloo,   back: prHouseIglooBack,   front: prHouseIglooFront },
  houseLoft:    { w: 86, h: 84, draw: prHouseLoft,    back: prHouseLoftBack,    front: prHouseLoftFront },
  houseTerrace: { w: 88, h: 88, draw: prHouseTerrace, back: prHouseTerraceBack, front: prHouseTerraceFront },
  houseBasket:  { w: 86, h: 76, draw: prHouseBasket,  back: prHouseBasketBack,  front: prHouseBasketFront },
};
const PR_BOXES = ['boxOpen', 'boxTape', 'boxStack', 'boxTorn', 'boxTornR', 'boxTwine'];
const PR_HOUSES = ['houseGable', 'houseIgloo', 'houseLoft', 'houseTerrace', 'houseBasket'];

/* Штамп одного варианта в три слоя. t — Terrain (нужен _stampShapeTilt); x0,y0 —
   левый верх штампа в мире. Задник пишется первым, твёрдое затирает его,
   передник — сверху (он же пересобирает чанки переднего слоя).
   ang — наклон по ландшафту (rad, ≤ PROP_TILT_MAX из terrain.js): все три слоя
   поворачиваются вокруг НИЖНЕГО ЦЕНТРА штампа — той точки, на которой объект
   стоит, — поэтому основание не уезжает из-под грунта и слои не расходятся. */
function stampPropArt(t, kind, rng, x0, y0, ang) {
  const A = PROP_ART[kind];
  if (!A) return;
  const ax = A.w / 2, ay = A.h;
  if (A.back) t._stampShapeTilt(A.w, A.h, x0, y0, ax, ay, ang, tc => A.back(tc, rng), A_BACK);
  t._stampShapeTilt(A.w, A.h, x0, y0, ax, ay, ang, tc => A.draw(tc, rng), A_SOLID);
  if (A.front) t._stampShapeTilt(A.w, A.h, x0, y0, ax, ay, ang, tc => A.front(tc, rng), A_FRONT);
}
