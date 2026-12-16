/* Headless-проверка стрелки к своему активному коту у края экрана
   (render.js drawActiveCatArrow):
   - стрелка рисуется, только когда АКТИВНЫЙ кот ЛОКАЛЬНОЙ команды вне кадра
     (state 'playing', turnTeam === localTeam(), кот жив): позиция клампится
     в прямоугольник с отступом OFF_ARROW_M от краёв, направление — из центра
     кадра в кота (влево/вправо/вверх/вниз/угол);
   - кот в кадре, мёртвый, чужой ход (turnTeam !== localTeam()), меню —
     стрелки НЕТ (консервативное правило «где Я», а не «где враг»);
   - ключевые игровые случаи: окно отхода (фаза flight, камера на воронке,
     кот бежит) и фаза развозки (камера на самолёте) — стрелка есть;
   - цвет — цвет команды (MM_CAT_COL, те же точки миникарты и имена над
     головами) + тёмная обводка (читаем и на небе, и в пещере);
   - «дыхание» (scale) детерминировано от this.time: одно и то же время —
     одинаковая стрелка у обеих сторон MP; разное — разная фаза;
   - протокол НЕ тронут: массив кота снапшота — по-прежнему 9 полей;
   - смоук: 60 кадров с движущимися камерой/котом — без ошибок.
   На HEAD без фичи drawActiveCatArrow нет — проверки падают без крахов
   (tryDrawArrow возвращает false).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец test-catnames.js. */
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
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600,
                  explode: () => ({ removed: 0, floods: [] }),
                  slipProfile: () => null };
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  /* ростер: CATS_PER_TEAM на команду, все живые; catAt ПОЗИЦИОННАЯ */
  globalThis.mkRoster = function (g) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const idx = i % CATS_PER_TEAM;
      cats.push(new Cat(team, idx, 400 + idx * 160, 584, 'Кот' + team + '.' + idx, g.teamAmmo[team]));
    }
    g.cats = cats;
    return cats;
  };
  /* нарисовать стрелку в рекордер; false — метода нет (HEAD без фичи) или
     бросок (не роняем тест) */
  globalThis.tryDrawArrow = function (g) {
    calls.length = 0;
    if (typeof g.drawActiveCatArrow !== 'function') return false;
    try { g.drawActiveCatArrow(globalThis.__recCtx); return true; }
    catch (e) { globalThis.__drawErr = e; return false; }
  };
  globalThis.findCall = function (calls, op) {
    return calls.find(c => c.op === op);
  };
  /* значение свойства, актуальное для данной записи (ближайший set:prop слева) */
  globalThis.propOf = function (calls, call, prop) {
    for (let i = calls.indexOf(call) - 1; i >= 0; i--)
      if (calls[i].op === 'set:' + prop) return calls[i].value;
    return null;
  };
  globalThis.allCalls = function (calls, op) {
    return calls.filter(c => c.op === op);
  };
  /* тёмная ли обводка: max(R,G,B) ≤ 80 (rgba или #rrggbb) */
  globalThis.isDark = function (col) {
    if (typeof col !== 'string') return false;
    let m = col.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)/);
    if (m) return Math.max(+m[1], +m[2], +m[3]) <= 80;
    m = col.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      const n = parseInt(m[1], 16);
      return Math.max((n >> 16) & 255, (n >> 8) & 255, n & 255) <= 80;
    }
    return false;
  };
`, ctx);

/* =====================================================================
   0. Структура: метод определён и вызывается из render() в экранном
      пространстве (после виньетки, до restore основного слоёв)
   ===================================================================== */
const src = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const iHurt = src.indexOf('this.drawHurtVignette(ctx);');
const iArrow = src.indexOf('this.drawActiveCatArrow(ctx);');
t('структура: render() вызывает drawActiveCatArrow после drawHurtVignette',
  iHurt >= 0 && iArrow > iHurt);
t('структура: Game.prototype.drawActiveCatArrow определён',
  src.indexOf('Game.prototype.drawActiveCatArrow = function') >= 0);

/* =====================================================================
   1. Кот вне кадра слева: стрелка у ЛЕВОГО края, направление влево
   ===================================================================== */
ev(`
  globalThis.g1 = mkGame();
  globalThis.r1 = mkRoster(g1);
  g1.cam = { x: 500, y: 0 };
  r1[0].x = 100; r1[0].y = 300;   // экранная позиция: (-400, 300)
  globalThis.ok1 = tryDrawArrow(g1);
`);
const tr1 = ev(`(function () { const c = findCall(calls, 'translate'); return c ? c.args : null; })()`);
const ro1 = ev(`(function () { const c = findCall(calls, 'rotate'); return c ? c.args[0] : null; })()`);
t('кот вне кадра слева — стрелка нарисована', ev(`ok1`) === true && !!tr1);
t('позиция клампится к отступу OFF_ARROW_M от края (x=34, y без клампа)',
  !!tr1 && Math.abs(tr1[0] - ev(`OFF_ARROW_M`)) < 0.01 && Math.abs(tr1[1] - 300) < 0.01);
t('направление — из центра кадра в кота (влево: cos(ang) < -0.5)',
  typeof ro1 === 'number' && Math.cos(ro1) < -0.5);

/* =====================================================================
   2. Кот в кадре / мёртвый / чужой ход / меню — стрелки НЕТ
   ===================================================================== */
const neg = ev(`(function () {
  const res = {};
  // кот в кадре (центр экрана)
  const g = mkGame(); const r = mkRoster(g);
  g.cam = { x: 0, y: 0 }; r[0].x = 640; r[0].y = 360;
  res.onscreen = tryDrawArrow(g) && calls.length === 0;
  // мёртвый активный кот
  const g2 = mkGame(); const r2 = mkRoster(g2);
  g2.cam = { x: 2000, y: 0 }; r2[0].x = 100; r2[0].y = 300; r2[0].alive = false;
  res.dead = tryDrawArrow(g2) && calls.length === 0;
  // чужой ход (ИИ: локальная команда 0, ход бота — команда 1)
  const g3 = mkGame('ai'); const r3 = mkRoster(g3);
  g3.turnTeam = 1; g3.cam = { x: 2000, y: 0 }; r3[CATS_PER_TEAM].x = 100; r3[CATS_PER_TEAM].y = 300;
  res.enemyTurn = tryDrawArrow(g3) && calls.length === 0;
  // меню (state !== 'playing')
  const g4 = mkGame(); const r4 = mkRoster(g4);
  g4.state = 'menu'; g4.cam = { x: 2000, y: 0 }; r4[0].x = 100; r4[0].y = 300;
  res.menu = tryDrawArrow(g4) && calls.length === 0;
  return res;
})()`);
t('кот в кадре — стрелки нет', neg.onscreen === true);
t('мёртвый активный кот — стрелки нет', neg.dead === true);
t('чужой ход (turnTeam !== localTeam) — стрелки нет («где Я», а не «где враг»)',
  neg.enemyTurn === true);
t('меню (state !== playing) — стрелки нет', neg.menu === true);

/* =====================================================================
   3. Направления: вниз-вправо (угол), вверх, низ
   ===================================================================== */
const VIEW_W_ = ev(`VIEW_W`), VIEW_H_ = ev(`VIEW_H`);
const dirs = ev(`(function () {
  const res = {};
  const mk = (cx, cy, wx, wy) => {
    const g = mkGame(); const r = mkRoster(g);
    g.cam = { x: cx, y: cy }; r[0].x = wx; r[0].y = wy;
    if (!tryDrawArrow(g)) return null;
    const tr = findCall(calls, 'translate'), ro = findCall(calls, 'rotate');
    return tr && ro ? { x: tr.args[0], y: tr.args[1], ang: ro.args[0] } : null;
  };
  res.downRight = mk(0, 0, 5000, 3000);   // за правым нижним углом
  res.up = mk(0, 0, 640, -800);           // прямо над кадром
  res.down = mk(0, 0, 640, 2000);         // прямо под кадром
  return res;
})()`);
t('за правым нижним углом — кламп к (VIEW_W-M, VIEW_H-M), направление вправо-вниз',
  !!dirs.downRight && Math.abs(dirs.downRight.x - (VIEW_W_ - 34)) < 0.01 &&
  Math.abs(dirs.downRight.y - (VIEW_H_ - 34)) < 0.01 &&
  Math.cos(dirs.downRight.ang) > 0.3 && Math.sin(dirs.downRight.ang) > 0.3);
t('прямо над кадром — у верхнего края, направление вверх (sin < -0.5)',
  !!dirs.up && Math.abs(dirs.up.y - 34) < 0.01 && Math.sin(dirs.up.ang) < -0.5);
t('прямо под кадром — у нижнего края, направление вниз (sin > 0.5)',
  !!dirs.down && Math.abs(dirs.down.y - (VIEW_H_ - 34)) < 0.01 && Math.sin(dirs.down.ang) > 0.5);

/* =====================================================================
   4. Цвет команды + тёмная обводка
   ===================================================================== */
const cols = ev(`(function () {
  const res = {};
  // команда 0 (хост/ИИ): ход команды 0
  const g = mkGame('host'); const r = mkRoster(g);
  g.cam = { x: 2000, y: 0 }; r[0].x = 100; r[0].y = 300;
  if (tryDrawArrow(g)) {
    const ft = allCalls(calls, 'fill')[0];
    res.col0 = propOf(calls, ft, 'fillStyle');
    const st = allCalls(calls, 'stroke')[0];
    res.stroke0 = propOf(calls, st, 'strokeStyle');
  }
  //гость: локальная команда 1, ход команды 1
  const g2 = mkGame('guest'); const r2 = mkRoster(g2);
  g2.turnTeam = 1;
  g2.cam = { x: 2000, y: 0 }; r2[CATS_PER_TEAM].x = 100; r2[CATS_PER_TEAM].y = 300;
  if (tryDrawArrow(g2)) {
    const ft = allCalls(calls, 'fill')[0];
    res.col1 = propOf(calls, ft, 'fillStyle');
  }
  return res;
})()`);
t('цвет стрелки — цвет команды (MM_CAT_COL: красный у команды 0, синий у 1)',
  cols.col0 === ev(`MM_CAT_COL[0]`) && cols.col1 === ev(`MM_CAT_COL[1]`));
t('тёмная обводка (strokeStyle тёмный — читаемо и на небе, и в пещере)',
  !!cols.stroke0 && ev(`isDark(${JSON.stringify(cols.stroke0)})`) === true);

/* =====================================================================
   5. Ключевые игровые случаи: окно отхода и фаза развозки
   ===================================================================== */
const cases = ev(`(function () {
  const res = {};
  // отход: выстрел состоялся (фаза flight, retreatT > 0), камера на воронке,
  // кот бежит — вне кадра; стрелка обязана показать, где бежишь
  const g = mkGame(); const r = mkRoster(g);
  g.phase = 'flight'; g.retreatT = 2.0;
  g.cam = { x: 2400, y: 100 }; r[0].x = 200; r[0].y = 620;
  res.retreat = tryDrawArrow(g) && calls.length > 0;
  // развозка: камера ведёт самолёт, свой активный кот вне кадра
  const g2 = mkGame(); const r2 = mkRoster(g2);
  g2.phase = 'supply';
  g2.cam = { x: 3000, y: 0 }; r2[0].x = 300; r2[0].y = 600;
  res.supply = tryDrawArrow(g2) && calls.length > 0;
  return res;
})()`);
t('окно отхода (камера на воронке, кот бежит) — стрелка есть', cases.retreat === true);
t('фаза развозки (камера на самолёте, кот вне кадра) — стрелка есть',
  cases.supply === true);

/* =====================================================================
   6. «Дыхание» детерминировано от this.time (одинаково у обеих сторон MP)
   ===================================================================== */
const pulse = ev(`(function () {
  const g = mkGame(); const r = mkRoster(g);
  g.cam = { x: 2000, y: 0 }; r[0].x = 100; r[0].y = 300;
  const sc = (time) => {
    g.time = time;
    if (!tryDrawArrow(g)) return null;
    const c = findCall(calls, 'scale');
    return c ? c.args[0] : null;
  };
  const a1 = sc(1.23), a2 = sc(1.23), b = sc(2.47);
  return { a1, a2, b };
})()`);
t('одно и то же время — одинаковый scale (стрелка обеих сторон MP совпадает)',
  pulse.a1 !== null && pulse.a1 === pulse.a2);
t('разное время — разная фаза дыхания (стрелка живая)',
  pulse.b !== null && pulse.a1 !== pulse.b);

/* =====================================================================
   7. Смоук: 60 кадров с движущимися камерой и котом — без ошибок
   ===================================================================== */
let smokeErr = null, smokeDrawn = 0;
try {
  smokeDrawn = ev(`
    (function () {
      const g = mkGame(); const r = mkRoster(g);
      let drawn = 0;
      for (let k = 0; k < 60; k++) {
        g.time += 1 / 60;
        g.cam.x = 300 + k * 60; g.cam.y = 50 + (k % 7) * 30;
        r[0].x = 100 + k * 40; r[0].y = 584;
        if (tryDrawArrow(g) && calls.length > 0) drawn++;
      }
      return drawn;
    })()
  `);
} catch (e) { smokeErr = e; }
t('смоук: 60 кадров (движущиеся камера/кот/время) без ошибок', smokeErr === null);
if (smokeErr) console.log('      ' + smokeErr.message);
t('смоук: стрелка рисовалась хотя бы в части кадров', smokeDrawn > 0);

/* =====================================================================
   8. Протокол не тронут: массив кота снапшота — 9 полей
   ===================================================================== */
ev(`
  globalThis.g5 = mkGame();
  mkRoster(g5);
  globalThis.snap = g5.buildSnapshot();
`);
t('снапшот: массив кота — 9 полей (стрелка — чистый локальный визуал)',
  ev(`Array.isArray(snap.c) && snap.c.every(a => Array.isArray(a) && a.length === 9)`));

console.log('---');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
process.exit(fail ? 1 : 0);
