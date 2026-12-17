/* Headless-проверка тени кота на грунте (render.js drawCatShadows):
   - тень — эллипс НА МЕСТНОЙ поверхности под котом: groundY от лап (feet+1),
     окно поиска CAT_SHADOW_PROBE; у земли альфа CAT_SHADOW_A и радиус CAT_SHADOW_RX0;
   - альфа и радиус гаснут с высотой: на CAT_SHADOW_MAX_H тень исчезает (k=0);
   - грунта нет в окне (океан/пропасть) — тени НЕТ;
   - грунт НИЖЕ ватерлинии, а кот ВЫШЕ неё — тени НЕТ (легла бы в море/пролив);
     в сухой пещере ниже ватерлинии тень ЕСТЬ (кот и пол ниже);
   - мёртвый кот — тени нет; за окном камеры ±60 px — тени нет и groundY не зовётся;
   - картинка — чистая функция (позиция + ландшафт): this.time НЕ читается
     (одно и то же состояние при разном времени — одинаковые вызовы; одинаково
     у обеих сторон MP);
   - протокол НЕ тронут: массив кота снапшота — по-прежнему 9 полей;
   - смоук: 60 кадров с движущимися котом/камерой — без ошибок.
   На HEAD без фичи drawCatShadows нет — проверки падают без крахов
   (tryDrawShadow возвращает false).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец test-offscreen-arrow.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

/* ---- записывающий ctx: все методы уходят в calls, сетки полей — тоже ---- */
function mkRecCtx(calls) {
  const target = {};
  return new Proxy(target, {
    get(tg, p) {
      if (p in tg) return tg[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient')
        return () => ({ addColorStop() {} });
      return (...args) => { calls.push({ op: p, args }); };
    },
    set(tg, p, v) { tg[p] = v; calls.push({ op: 'set:' + p, value: v }); return true; },
  });
}

const calls = [];
const recCtx = mkRecCtx(calls);
const fakeCanvas = { width: 1280, height: 720, getContext: () => recCtx, style: {} };

const ctx = vm.createContext({
  console,
  calls,
  __recCtx: recCtx,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => ({ width: 0, height: 0, getContext: () => mkRecCtx([]), style: {} }),
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

/* глушим звук (конвенция отладки) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
const ev = (expr) => vm.runInContext(expr, ctx);

/* ---- хелперы в контексте ---- */
vm.runInContext(`
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600,
                  explode: () => ({ removed: 0, floods: [] }),
                  slipProfile: () => null };
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  /* один кот (x, y) — центр тела; лапы на y + r */
  globalThis.mkCat = function (g, x, y) {
    const c = new Cat(0, 0, x, y, 'Тень', g.teamAmmo[0]);
    g.cats = [c];
    return c;
  };
  /* нарисовать тени в рекордер; false — метода нет (HEAD без фичи) или
     бросок (не роняем тест) */
  globalThis.tryDrawShadows = function (g) {
    calls.length = 0;
    if (typeof g.drawCatShadows !== 'function') return false;
    try { g.drawCatShadows(globalThis.__recCtx); return true; }
    catch (e) { globalThis.__drawErr = e; return false; }
  };
  globalThis.allCalls = function (calls, op) {
    return calls.filter(c => c.op === op);
  };
  /* альфа из fillStyle вида rgba(r,g,b,a) */
  globalThis.alphaOf = function (calls) {
    for (let i = calls.length - 1; i >= 0; i--) {
      const c = calls[i];
      if (c.op !== 'set:fillStyle' || typeof c.value !== 'string') continue;
      const m = c.value.match(/rgba\\(\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*([\\d.]+)/);
      if (m) return +m[1];
    }
    return null;
  };
  /* первый эллипс в рекордере: [x, y, rx, ry] */
  globalThis.firstEllipse = function (calls) {
    const c = calls.find(c => c.op === 'ellipse');
    return c ? c.args.slice(0, 4) : null;
  };
`, ctx);

/* =====================================================================
   0. Структура: метод определён и вызывается из render() ДО drawCats
      (тень — под котами, в world-трансляции)
   ===================================================================== */
const src = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
/* безопасное чтение константы из vm: на HEAD без фичи их нет —
   проверки должны честно посчитаться FAIL, а не упасть */
const constOf = (name) => { try { return ev(name); } catch (e) { return null; } };
t('структура: Game.prototype.drawCatShadows определён',
  src.indexOf('Game.prototype.drawCatShadows = function') >= 0);
const iSh = src.indexOf('this.drawCatShadows(ctx);');
const iCats = src.indexOf('this.drawCats(ctx);');
t('структура: render() вызывает drawCatShadows ДО drawCats (тень под котами)',
  iSh >= 0 && iCats >= 0 && iSh < iCats);
t('структура: константы тени определены',
  ['CAT_SHADOW_PROBE', 'CAT_SHADOW_MAX_H', 'CAT_SHADOW_A', 'CAT_SHADOW_RX0', 'CAT_SHADOW_RX1']
    .every(k => src.indexOf('const ' + k + ' =') >= 0));

/* =====================================================================
   1. Кот у земли: эллипс на поверхности (gy+1), альфа CAT_SHADOW_A,
      радиус CAT_SHADOW_RX0; groundY зовётся от лап (feet+1) с окном PROBE
   ===================================================================== */
const ground = ev(`(function () {
  const g = mkGame();
  g.cam = { x: 0, y: 0 };
  const c = mkCat(g, 500, 585);           // лапы: 585 + 15 = 600 — на грунте
  g.terrain.groundY = (x, y0, span) => { g._gy = [x, y0, span]; return 600; };
  if (!tryDrawShadows(g)) return null;
  return { ell: firstEllipse(calls), a: alphaOf(calls), gy: g._gy, r: c.r };
})()`);
t('у земли — эллипс нарисован', !!ground && !!ground.ell);
t('эллипс стоит на поверхности (x = c.x, y = groundY + 1)',
  !!ground && Math.abs(ground.ell[0] - 500) < 0.01 && Math.abs(ground.ell[1] - 601) < 0.01);
t('альфа у земли — CAT_SHADOW_A',
  constOf('CAT_SHADOW_A') !== null && ground !== null &&
  Math.abs(ground.a - constOf('CAT_SHADOW_A')) < 1e-6);
t('радиус у земли — CAT_SHADOW_RX0',
  constOf('CAT_SHADOW_RX0') !== null && !!ground &&
  Math.abs(ground.ell[2] - constOf('CAT_SHADOW_RX0')) < 0.01);
t('плоский эллипс (ry = rx·0.32 — перспектива)',
  !!ground && Math.abs(ground.ell[3] - ground.ell[2] * 0.32) < 0.01);
t('groundY зовётся от лап (feet+1) с окном CAT_SHADOW_PROBE',
  !!ground && ground.gy[0] === 500 && ground.gy[1] === 585 + ground.r + 1 &&
  ground.gy[2] === constOf('CAT_SHADOW_PROBE'));

/* =====================================================================
   2. Гашение с высотой: половина высоты — половина альфы и середина
      радиуса; на CAT_SHADOW_MAX_H тени нет; за пределом — тоже нет
   ===================================================================== */
let fade = null;
try {
  fade = ev(`(function () {
    const res = {};
    const mk = (h) => {
      const g = mkGame();
      g.cam = { x: 0, y: 0 };
      const c = mkCat(g, 500, 0);
      c.y = 600 - c.r - h;              // лапы на h px выше грунта 600
      if (!tryDrawShadows(g)) return null;
      return { ell: firstEllipse(calls), a: alphaOf(calls) };
    };
    const half = mk(CAT_SHADOW_MAX_H / 2);
    res.half = half;
    res.atMax = mk(CAT_SHADOW_MAX_H);
    res.beyond = mk(CAT_SHADOW_MAX_H + 60);
    return res;
  })()`);
} catch (e) { fade = null; }
const A_ = constOf('CAT_SHADOW_A'), RX0_ = constOf('CAT_SHADOW_RX0'), RX1_ = constOf('CAT_SHADOW_RX1');
t('на половине высоты — альфа ровно половина (линейное гашение)',
  A_ !== null && !!fade && !!fade.half && fade.half.a !== null &&
  Math.abs(fade.half.a - A_ / 2) < 1e-6);
t('на половине высоты — радиус середина RX1..RX0',
  RX0_ !== null && RX1_ !== null && !!fade && !!fade.half &&
  Math.abs(fade.half.ell[2] - (RX0_ + RX1_) / 2) < 0.01);
t('на CAT_SHADOW_MAX_H тени нет (k = 0)',
  !fade || fade.atMax === null || fade.atMax.a === null);
t('за пределом гашения тени нет',
  !fade || fade.beyond === null || fade.beyond.a === null);

/* =====================================================================
   3. Грунта нет в окне поиска (океан/пропасть) — тени нет
   ===================================================================== */
const noGround = ev(`(function () {
  const g = mkGame();
  g.cam = { x: 0, y: 0 };
  mkCat(g, 500, 300);
  g.terrain.groundY = () => null;
  return tryDrawShadows(g) && calls.length === 0;
})()`);
t('грунта нет (океан/пропасть) — ни одного эллипса', noGround === true);

/* =====================================================================
   4. Ватерлиния: кот ВЫШЕ OCEAN_Y, грунт НИЖЕ — тени нет (в море);
      кот и грунт НИЖЕ (сухая пещера) — тень есть; оба ВЫШЕ (пляж) — есть
   ===================================================================== */
const water = ev(`(function () {
  const res = {};
  const OY = OCEAN_Y;
  const mk = (feet, gy) => {
    const g = mkGame();
    g.cam = { x: 0, y: 0 };
    mkCat(g, 500, feet - 15);
    g.terrain.groundY = () => gy;
    if (!tryDrawShadows(g)) return null;
    return calls.length > 0;
  };
  res.overSea = mk(OY - 180, OY + 300);   // кот над морем, морское дно ниже
  res.dryCave = mk(OY + 120, OY + 220);   // сухая пещера ниже ватерлинии
  res.beach = mk(500, 520);               // пляж выше ватерлинии
  return res;
})()`);
t('кот выше ватерлинии, грунт ниже (пролив/море) — тени нет', water.overSea === false);
t('сухая пещера ниже ватерлинии (кот и пол ниже) — тень есть', water.dryCave === true);
t('пляж выше ватерлинии — тень есть', water.beach === true);

/* =====================================================================
   5. Мёртвый кот — тени нет
   ===================================================================== */
const dead = ev(`(function () {
  const g = mkGame();
  g.cam = { x: 0, y: 0 };
  const c = mkCat(g, 500, 585);
  c.alive = false;
  return tryDrawShadows(g) && calls.length === 0;
})()`);
t('мёртвый кот — тени нет', dead === true);

/* =====================================================================
   6. Отсечение по окну камеры ±60 px: за окном — ни эллипса, ни вызова
      groundY (экономия сканирования)
   ===================================================================== */
const cull = ev(`(function () {
  const res = {};
  const mk = (cx, catX) => {
    const g = mkGame();
    g.cam = { x: cx, y: 0 };
    mkCat(g, catX, 585);
    let calls_ = 0;
    g.terrain.groundY = (x, y0, span) => { calls_++; return 600; };
    if (!tryDrawShadows(g)) return null;
    return { gyCalls: calls_, drawn: calls.length > 0 };
  };
  res.inside = mk(2000, 2100);      // внутри окна [cx−60, cx+VIEW_W+60]
  res.outside = mk(0, 5000);        // далеко справа от окна [−60, VIEW_W+60]
  res.edge = mk(0, VIEW_W + 59);    // у дальней границы окна — рисует
  return res;
})()`);
t('кот внутри окна камеры — тень рисуется и groundY зовётся',
  !!cull.inside && cull.inside.drawn === true && cull.inside.gyCalls === 1);
t('кот за окном камеры — тени нет и groundY НЕ зовётся',
  !!cull.outside && cull.outside.drawn === false && cull.outside.gyCalls === 0);
t('кот у дальней границы окна (VIEW_W+59) — тень рисуется',
  !!cull.edge && cull.edge.drawn === true);

/* =====================================================================
   7. Детерминизм: this.time НЕ читается — одно состояние при разном
      времени даёт одинаковые вызовы (обе стороны MP рисуют одинаково)
   ===================================================================== */
const det = ev(`(function () {
  const g = mkGame();
  g.cam = { x: 0, y: 0 };
  mkCat(g, 500, 480);               // кот в воздухе: tень с гашением
  const shot = (time) => {
    g.time = time;
    if (!tryDrawShadows(g)) return null;
    return JSON.stringify(calls);
  };
  const a = shot(1.23), b = shot(1.23), c = shot(999.5);
  return { a, b, c };
})()`);
t('одно и то же состояние — одинаковые вызовы (детерминизм)',
  det.a !== null && det.a === det.b);
t('разное this.time — те же вызовы (время не читается)',
  det.a !== null && det.a === det.c);

/* =====================================================================
   8. Смоук: 60 кадров с движущимися котом и камерой — без ошибок
   ===================================================================== */
let smokeErr = null, smokeDrawn = 0;
try {
  smokeDrawn = ev(`
    (function () {
      const g = mkGame();
      const c = mkCat(g, 300, 585);
      let drawn = 0;
      for (let k = 0; k < 60; k++) {
        g.time += 1 / 60;
        g.cam.x = k * 30;
        c.x = 200 + k * 30;
        c.y = 585 - (k % 17) * 20;     // прыжки любой высоты
        if (tryDrawShadows(g) && calls.length > 0) drawn++;
      }
      return drawn;
    })()
  `);
} catch (e) { smokeErr = e; }
t('смоук: 60 кадров (движущиеся кот/камера/высота) без ошибок', smokeErr === null);
if (smokeErr) console.log('      ' + smokeErr.message);
t('смоук: тень рисовалась в большинстве кадров', smokeDrawn >= 55);

/* =====================================================================
   9. Протокол не тронут: массив кота снапшота — 9 полей
   ===================================================================== */
ev(`
  globalThis.g5 = mkGame();
  mkCat(g5, 500, 585);
  globalThis.snap = g5.buildSnapshot();
`);
t('снапшот: массив кота — 9 полей (тень — чистый локальный визуал)',
  ev(`Array.isArray(snap.c) && snap.c.every(a => Array.isArray(a) && a.length === 9)`));

console.log('---');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
process.exit(fail ? 1 : 0);
