/* Headless-проверка дротика у края экрана к ПРИЗЕМЛИВШЕМУСЯ ящику (идея №67;
   конвенция дротиков — test-dropmarker-world.js / test-offscreen-arrow.js):
    - структура: drawCrateEdgeMark определён на Game.prototype; вызван из
      render() в экранном проходе ПОСЛЕ drawDropEdgeMark (порядок в исходнике);
    - ящик ВНЕ кадра — дротик у ближайшей кромки (кламп OFF_ARROW_M),
      направление из центра кадра в ящик, золотая заливка MM_CRATE_COL
      (язык золотых меток) + тёмная обводка;
    - ящик В кадре — дротика нет (виден сам сундук с ореолом);
    - ящиков несколько — дротик к БЛИЖАЙШЕМУ к центру кадра из внекадровых;
      ящик в кадре не притягивает дротик; вошёл в кадр — переключение;
    - негативы: нет ящиков / ящик не landed (падает — его путь указывает
      метка сброса) / state !== 'playing';
    - мимик и золотой ящик получают дротик так же (решение о подходе —
      за игроком; зуб виден вблизи);
    - «дыхание»: scale = 1 + 0.09·sin(time·TAU·DROP_MARK_PULSE_HZ) — фаза
      детерминирована (обе стороны MP синхронны), на паузе замирает;
      save/restore вокруг рисунка;
    - наблюдатель: дротик по ящикам снапшота (провод buildSnapshot → JSON →
      applySnapshot); регресс протокола: массив `sc` — те же 5 полей;
    - смоук 240 кадров (падение ящика → приземление → камера накрывает):
      без исключений, дротик ровно пока ящик приземлился и вне кадра.
    грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
    crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
    test-dropmarker-world.js. */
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

const calls = [];          // рисовка вызовов drawCrateEdgeMark
const ctxRec = mkRecCtx(calls);
const mmCanvas = { width: 248, height: 72, getContext: () => mkRecCtx([]), style: {} };
const fakeCanvas = { width: 1280, height: 720, getContext: () => mkRecCtx([]), style: {} };

const ctx = vm.createContext({
  console,
  calls, // рекордер виден и в vm (ev(...) его читает)
  ctxRec,
  document: {
    getElementById: (id) => (id === 'minimap' ? mmCanvas : fakeCanvas),
    createElement: () => ({ width: 0, height: 0, getContext: () => mkRecCtx([]), style: {} }),
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
  location: { search: '' },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

/* глушим звук (конвенция отладки) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
/* на HEAD без фичи метода нет — фиксируем факт ДО заглушки (структурная
   проверка честно посчитается FAIL), затем ставим no-op, чтобы поведенческие
   секции не падали на первом вызове (прецедент test-dropmarker-world.js) */
vm.runInContext(`
  globalThis.hasCrateEdge = typeof Game.prototype.drawCrateEdgeMark === 'function';
  if (!globalThis.hasCrateEdge) Game.prototype.drawCrateEdgeMark = function () {};
`, ctx);
const ev = (expr) => vm.runInContext(expr, ctx);

/* ---- хелперы в контексте ---- */
vm.runInContext(`
  /* базовая игра: состояние playing, камера (2000, 0) — кадр [2000,3280]×[0,720] */
  globalThis.mkGame = function (terrain) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = terrain;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.cam = { x: 2000, y: 0 };
    g.crates = [];
    return g;
  };
  globalThis.mkRoster = function (g, list) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const dummy = new Cat(team, i % CATS_PER_TEAM, -9999, -9999, 'dummy', g.teamAmmo[team]);
      dummy.alive = false;
      cats.push(dummy);
    }
    for (const [team, idx, x, y] of (list || [])) {
      const c = new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, g.teamAmmo[team]);
      cats[team * CATS_PER_TEAM + idx] = c;
    }
    g.cats = cats;
    return cats;
  };
  /* ландшафт-заглушка: моря нет, грунта нет — дротику ящики не нужен грунт */
  globalThis.mkSea = function () {
    const w = 5200, h = 1500;
    const mask = new Uint8Array(w * h);
    for (let y = OCEAN_Y; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = 1;
    return { w, h, waterMask: mask, canvas: { width: w, height: h },
      isSolid: () => false, groundY: () => null, explode: () => ({ removed: 0, floods: [] }) };
  };
  /* ящик развозки (как push в game.js/crates.js — нам важны landed/x/y) */
  globalThis.mkCrate = function (x, y, over) {
    return Object.assign({ x, y, vy: 0, t: 0, landed: true, tx: x, ty: y, w: 3, mimic: false, golden: false }, over || {});
  };
  /* поиск записей по op/аргументам */
  globalThis.findCall = function (cl, op, pred) {
    return cl.find(c => c.op === op && (!pred || pred(c.args)));
  };
  globalThis.colOf = function (cl, call, prop) {
    for (let i = cl.indexOf(call) - 1; i >= 0; i--)
      if (cl[i].op === 'set:' + prop) return cl[i].value;
    return null;
  };
  globalThis.near = function (a, b, eps) { return Math.abs(a - b) <= (eps === undefined ? 0.51 : eps); };
  /* дротик: translate(px, py) — единственная точка входа рисунка */
  globalThis.findDart = function (cl) {
    return findCall(cl, 'translate');
  };
  globalThis.dartFill = function (cl) {
    const tr = findDart(cl);
    if (!tr) return null;
    return cl.slice(cl.indexOf(tr)).find(c => c.op === 'fill') || null;
  };
`, ctx);

/* =====================================================================
   0. Структура: метод определён; вызов из render() после drawDropEdgeMark
   ===================================================================== */
t('структура: drawCrateEdgeMark — метод Game.prototype', ev(`hasCrateEdge === true`));
const renderSrc = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const iDropEdge = renderSrc.indexOf('this.drawDropEdgeMark(ctx);');
const iCrateEdge = renderSrc.indexOf('this.drawCrateEdgeMark(ctx);');
const iArrow = renderSrc.indexOf('this.drawActiveCatArrow(ctx);');
t('структура: вызов из render() в экранном проходе ПОСЛЕ drawDropEdgeMark',
  iDropEdge >= 0 && iCrateEdge > iDropEdge && iArrow >= 0 && iCrateEdge > iArrow);

/* =====================================================================
   1. Ящик ВНЕ кадра — дротик у кромки, направление на ящик, золото
   ===================================================================== */
ev(`
  calls.length = 0;
  const g1 = globalThis.g1 = mkGame(mkSea());
  mkRoster(g1, []);
  g1.crates = [mkCrate(4000, 800)];           // sx=2000 (правее кадра), sy=800 (ниже кадра)
  g1.time = 0.37;
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dart = findDart(calls);
  globalThis.dartRot = findCall(calls, 'rotate');
  globalThis.dartFillCall = dartFill(calls);
  globalThis.dartStroke = (() => {
    const f = dartFill(calls);
    return f && calls.slice(calls.indexOf(f)).find(c => c.op === 'stroke');
  })();
`);
t('вне кадра: дротик рисуется у нижНЕЙ-правой кромки (кламп OFF_ARROW_M)',
  ev(`!!dart && near(dart.args[0], VIEW_W - OFF_ARROW_M) && near(dart.args[1], VIEW_H - OFF_ARROW_M)`));
t('вне кадра: направление — из центра кадра в ящик (rotate = atan2(440, 1360), между 0 и π/2)',
  ev(`dartRot && near(dartRot.args[0], Math.atan2(800 - VIEW_H / 2, 2000 - VIEW_W / 2), 1e-9) &&
      dartRot.args[0] > 0 && dartRot.args[0] < Math.PI / 2`));
t('вне кадра: золотая заливка MM_CRATE_COL (язык золотых меток) + тёмная обводка',
  ev(`dartFillCall && colOf(calls, dartFillCall, 'fillStyle') === MM_CRATE_COL &&
      !!dartStroke && colOf(calls, dartStroke, 'strokeStyle') === 'rgba(18,12,10,0.78)'`));
/* левая кромка: ящик левее кадра */
ev(`
  calls.length = 0;
  g1.crates = [mkCrate(1200, 400)];           // sx=-800 — вне кадра слева, по вертикали в кадре
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dartLeft = findDart(calls);
  globalThis.dartLeftRot = findCall(calls, 'rotate');
`);
t('вне кадра слева: дротик у левой кромки (px=OFF_ARROW_M, py по ящику), направление влево',
  ev(`dartLeft && near(dartLeft.args[0], OFF_ARROW_M) && near(dartLeft.args[1], 400) &&
      dartLeftRot && dartLeftRot.args[0] > Math.PI / 2`));

/* =====================================================================
   2. Ящик В кадре — дротика нет (виден сам сундук с ореолом)
   ===================================================================== */
ev(`
  calls.length = 0;
  g1.crates = [mkCrate(2600, 400)];           // sx=600, sy=400 — в кадре
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.noDartInFrame = !findDart(calls);
  /* граница честная: sx=-1 (вне на 1 px) — дротик есть; sx=0 — в кадре */
  calls.length = 0;
  g1.crates = [mkCrate(1999, 400)];
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dartOnePxOut = !!findDart(calls);
  calls.length = 0;
  g1.crates = [mkCrate(2000, 400)];
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.noDartEdgeIn = !findDart(calls);
`);
t('ящик в кадре — дротика нет', ev(`noDartInFrame === true`));
t('граница честная: ящик на 1 px вне кадра — дротик есть; на границе — нет',
  ev(`dartOnePxOut === true && noDartEdgeIn === true`));

/* =====================================================================
   3. Ящиков несколько — дротик к БЛИЖАЙШЕМУ к центру кадра;
      ящик в кадре не притягивает; вошёл в кадр — переключение
   ===================================================================== */
ev(`
  calls.length = 0;
  /* A: x=3400 → sx=1400, dx=760 от центра; B: x=4400 → sx=2400, dx=1760;
     C в кадре: x=2600 → sx=600 — не должен притягивать */
  g1.crates = [mkCrate(4400, 400), mkCrate(2600, 400), mkCrate(3400, 400)];
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dartNearest = findDart(calls);
  globalThis.dartNearestRot = findCall(calls, 'rotate');
  /* A вошёл в кадр (камера накрывает): x=3400 при cam.x=2600 → sx=800 — в кадре;
     дротик должен переключиться на B (x=4400 → sx=1800, dx=1160) */
  calls.length = 0;
  g1.cam.x = 2600;
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dartSwitch = findDart(calls);
  globalThis.dartSwitchRot = findCall(calls, 'rotate');
  g1.cam.x = 2000;
`);
t('несколько ящиков: дротик к БЛИЖАЙШЕМУ внекадровому (A, не B; ящик в кадре C игнорируется)',
  ev(`dartNearest && near(dartNearest.args[0], VIEW_W - OFF_ARROW_M) && near(dartNearest.args[1], 400) &&
      dartNearestRot && near(dartNearestRot.args[0], Math.atan2(400 - VIEW_H / 2, 1400 - VIEW_W / 2), 1e-9)`));
t('несколько ящиков: A вошёл в кадр — дротик переключился на B (дальше, но теперь ближайший)',
  ev(`dartSwitch && near(dartSwitch.args[0], VIEW_W - OFF_ARROW_M) &&
      dartSwitchRot && near(dartSwitchRot.args[0], Math.atan2(400 - VIEW_H / 2, 1800 - VIEW_W / 2), 1e-9)`));

/* =====================================================================
   4. Негативы: нет ящиков / ящик не landed / не в бою
   ===================================================================== */
ev(`
  calls.length = 0;
  g1.crates = [];
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.noDartNoCrates = !findDart(calls);
  calls.length = 0;
  g1.crates = [mkCrate(4000, 300, { landed: false })];   // падает — путь указывает метка сброса
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.noDartFalling = !findDart(calls);
  calls.length = 0;
  g1.crates = [mkCrate(4000, 800)];
  g1.state = 'over';
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.noDartNotPlaying = !findDart(calls);
  g1.state = 'playing';
`);
t('нет ящиков — дротика нет', ev(`noDartNoCrates === true`));
t('ящик не landed (падает) — дротика нет (его путь указывает метка сброса)',
  ev(`noDartFalling === true`));
t('state !== playing (финал/меню) — дротика нет', ev(`noDartNotPlaying === true`));

/* =====================================================================
   5. Мимик и золотой ящик получают дротик так же (решение о подходе —
      за игроком: зуб виден вблизи, золотой сундук рисует свой ореол)
   ===================================================================== */
ev(`
  calls.length = 0;
  g1.crates = [mkCrate(4000, 800, { mimic: true })];
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dartMimic = !!findDart(calls);
  calls.length = 0;
  g1.crates = [mkCrate(4000, 800, { golden: true })];
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.dartGolden = !!findDart(calls);
`);
t('мимик вне кадра — дротик есть (вблизи виден зуб; слепой подсказки нет)',
  ev(`dartMimic === true`));
t('золотой ящик вне кадра — дротик есть (тот же золотой язык меток)',
  ev(`dartGolden === true`));

/* =====================================================================
   6. «дыхание» и состояние канваса
   ===================================================================== */
ev(`
  calls.length = 0;
  g1.crates = [mkCrate(4000, 800)];
  g1.time = 0.37;
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.scaleA = findCall(calls, 'scale');
  globalThis.svIdx = calls.findIndex(c => c.op === 'save');
  globalThis.rsIdx = calls.findIndex(c => c.op === 'restore');
  calls.length = 0;
  g1.time = 0.37;                             // то же время — та же фаза (MP синхронны)
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.scaleB = findCall(calls, 'scale');
  calls.length = 0;
  g1.time = 1.13;                             // другое время — другая фаза
  g1.drawCrateEdgeMark(ctxRec);
  globalThis.scaleC = findCall(calls, 'scale');
`);
t('дыхание: scale = 1 + 0.09·sin(time·TAU·DROP_MARK_PULSE_HZ) — частота золотых меток, детерминировано',
  ev(`scaleA && scaleB &&
      near(scaleA.args[0], 1 + 0.09 * Math.sin(0.37 * TAU * DROP_MARK_PULSE_HZ), 1e-9) &&
      near(scaleB.args[0], scaleA.args[0], 1e-12) &&
      !near(scaleA.args[0], scaleC.args[0], 1e-6)`));
t('дыхание: save/restore вокруг рисунка (состояние канваса восстановлено)',
  ev(`svIdx >= 0 && rsIdx > svIdx`));

/* =====================================================================
   7. Наблюдатель: дротик по ящикам снапшота; регресс протокола (sc — 5 полей)
   ===================================================================== */
ev(`
  const g0 = mkGame(mkSea());
  mkRoster(g0, []);
  g0.crates = [mkCrate(4000, 800)];
  const snap = JSON.parse(JSON.stringify(g0.buildSnapshot())); // wire host→наблюдатель
  globalThis.snapScFields = snap.sc && snap.sc[0] ? snap.sc[0].length : -1;
  const guest = globalThis.g7 = mkGame(mkSea());
  mkRoster(guest, []);
  guest.applySnapshot(snap);
  calls.length = 0;
  guest.time = 0.37;
  guest.drawCrateEdgeMark(ctxRec);
  globalThis.dartGuest = findDart(calls);
`);
t('наблюдатель: дротик по ящикам снапшота (та же экранная кромка, что у симулятора)',
  ev(`!!dartGuest && near(dartGuest.args[0], VIEW_W - OFF_ARROW_M) && near(dartGuest.args[1], VIEW_H - OFF_ARROW_M)`));
t('протокол НЕ тронут: массив ящика снапшота `sc` — те же 5 полей',
  ev(`snapScFields === 5`));

/* =====================================================================
   8. Смоук: 240 кадров — падение ящика, приземление, камера накрывает;
      дротик ровно пока ящик приземлился и вне кадра; без исключений
   ===================================================================== */
ev(`
  const g6 = globalThis.g6 = mkGame(mkSea());
  mkRoster(g6, [[0, 0, 500, 700]]);
  g6.cam = { x: 2000, y: 0 };
  /* ящик падает с y=-200 (выше кадра), vy=400 px/с → приземляется (условно)
     на y=600 (ВНУТРИ кадра по вертикали) за 2 с (120-й кадр); камера держит
     его до 180-го кадра, потом уходит к коту (x=500) — ящик вне кадра справа */
  g6.crates = [mkCrate(4000, -200, { landed: false, vy: 400 })];
  calls.length = 0;
  let frames = 0, err = null, dartsWhileLandedOff = 0, dartsWhileInFrame = 0;
  try {
    for (let i = 0; i < 240; i++) {
      g6.time += 1 / 60;
      const cr = g6.crates[0];
      if (!cr.landed) {                      // падение: y растёт, на 600 — приземление
        cr.y += cr.vy / 60;
        if (cr.y >= 600) { cr.y = 600; cr.landed = true; }
      }
      g6.cam.x = i < 180 ? cr.x - VIEW_W / 2 : 500;
      calls.length = 0;
      g6.drawCrateEdgeMark(ctxRec);
      const hasDart = !!findDart(calls);
      const inFrame = (cr.x - g6.cam.x) >= 0 && (cr.x - g6.cam.x) <= VIEW_W &&
                      cr.y - g6.cam.y >= 0 && cr.y - g6.cam.y <= VIEW_H;
      if (hasDart && cr.landed && !inFrame) dartsWhileLandedOff++;
      if (hasDart && inFrame) dartsWhileInFrame++;
      frames++;
    }
  } catch (e) { err = String(e); }
  globalThis.smoke = { frames, err, dartsWhileLandedOff, dartsWhileInFrame };
`);
t('смоук: 240 кадров (падение → приземление → камера) без исключений',
  ev(`smoke.err === null && smoke.frames === 240`));
if (ev('smoke.err')) console.log('      ' + ev('smoke.err'));
t('смоук: дротик рисовался только для приземлившегося ящика ВНЕ кадра',
  ev(`smoke.dartsWhileLandedOff > 0`));
t('смоук: для ящика В кадре дротик никогда (регрессия взаимного исключения)',
  ev(`smoke.dartsWhileInFrame === 0`));

console.log('---');
console.log(`Итого: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
