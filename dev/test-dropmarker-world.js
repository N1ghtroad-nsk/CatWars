/* Headless-проверка метки точки сброса развозки НА САМОМ ПОЛЕ (идея №54,
   world-вариант миникартного кольца 1.0.28; провод и applySnapshot покрыты
   test-dropmarker.js — здесь они лишь регрессия источника данных):
   - структура: drawDropMarker определён на Game.prototype; вызван из render()
     в world-транслейте ПОСЛЕ drawBridge и ДО drawCats (порядок в исходнике);
   - симулятор: кольцо в МИРОВЫХ координатах (dx, gy) — без масштабирования
     миникарты; gold stroke MM_CRATE_COL + тёмная подложка + точка в центре;
     groundY вызван с (x сброса, y самолёта, до низа мира); грунта нет —
     фолбэк на ватерлинию OCEAN_Y;
   - отсечение: dx вне окна камеры (±60) — кольца нет; внутри — есть;
   - нет кольца: после сброса (done >= drops.length), у бомбардировщика
     (kind не 'supply'), у наблюдателя со старым хостом (dropX undefined),
     при state !== 'playing';
   - наблюдатель: кольцо по dropX из снапшота (провод + applySnapshot);
   - «дыхание»: globalAlpha = 0.65 + 0.35·sin(time·TAU·DROP_MARK_PULSE_HZ) —
     фаза детерминирована от this.time (обе стороны MP синхронны), на паузе
     замирает; save/restore вокруг кольца;
   - ЭКРАННЫЙ ДРОТИК (drawDropEdgeMark): камера ведёт самолёт в небе, грунт
     ниже кадра (замер: ~0.7% сухих колонок выше 720 px) — мировое кольцо
     невидимо, поэтому у края экрана рисуется золотой дротик (конвенция
     drawActiveCatArrow: отступ OFF_ARROW_M, направление из центра в точку,
     дыхание от this.time на частоте мирового кольца). Точка В кадре —
     дротика нет (его мировое кольцо видно); вне кадра — есть (низ/бок,
     кламп честно); негативы те же, что у кольца; наблюдатель — по dropX
     снапшота;
   - смоук 240 кадров (updatePlanes + drawDropMarker + drawDropEdgeMark):
     без исключений, кольцо и дротик рисовались ровно пока развозка в пути.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-dropmarker.js + test-minimap.js. */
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

const mmCalls = [];      // рисовка вызовов drawDropMarker (world-канвас)
const mmCtx = mkRecCtx(mmCalls); // записывающий ctx для прямых вызовов drawDropMarker
const mmCanvas = { width: 248, height: 72, getContext: () => mkRecCtx([]), style: {} };
const fakeCanvas = { width: 1280, height: 720, getContext: () => mkRecCtx([]), style: {} };

const ctx = vm.createContext({
  console,
  mmCalls, // рекордер виден и в vm (ev(...) его читает)
  mmCtx,   // записывающий ctx — drawDropMarker(mmCtx) из ev(...)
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
   секции не падали на первом вызове (прецедент test-turnbar.js) */
vm.runInContext(`
  globalThis.hasDrawMarker = typeof Game.prototype.drawDropMarker === 'function';
  globalThis.hasEdgeMark = typeof Game.prototype.drawDropEdgeMark === 'function';
  if (!globalThis.hasDrawMarker) Game.prototype.drawDropMarker = function () {};
  if (!globalThis.hasEdgeMark) Game.prototype.drawDropEdgeMark = function () {};
`, ctx);
const ev = (expr) => vm.runInContext(expr, ctx);

/* ---- хелперы в контексте ---- */
vm.runInContext(`
  /* базовая игра: состояние playing, заданный ландшафт; камера по умолчанию
     так, чтобы x=2600 был в кадре (окно [cam.x-60, cam.x+VIEW_W+60]) */
  globalThis.mkGame = function (terrain) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'supply'; g.mode = 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = terrain;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.cam = { x: 2000, y: 0 };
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
  /* ландшафт с морем: вода (маска) везде ниже OCEAN_Y, грунта НЕТ (groundY null —
     проверка фолбэка на ватерлинию); канвас-заглушка */
  globalThis.mkSea = function () {
    const w = 5200, h = 1500;
    const mask = new Uint8Array(w * h);
    for (let y = OCEAN_Y; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = 1;
    return { w, h, waterMask: mask, canvas: { width: w, height: h },
      isSolid: () => false, groundY: () => null, explode: () => ({ removed: 0, floods: [] }) };
  };
  /* ландшафт с грунтом: groundY(x, fromY, maxDrop) = groundYResult, вызовы пишутся
     в calls (проверка аргументов сканирования) */
  globalThis.mkGround = function (groundYResult, calls) {
    const t = mkSea();
    t.isSolid = (x, y) => groundYResult !== null && y >= groundYResult;
    t.groundY = (x, fromY, maxDrop) => { calls.push([x, fromY, maxDrop]); return groundYResult; };
    return t;
  };
  /* поиск записей по op/аргументам (с допуском для координат) */
  globalThis.findCall = function (calls, op, pred) {
    return calls.find(c => c.op === op && (!pred || pred(c.args)));
  };
  /* цвет заливки/обводки, актуальный для данной записи (ближайший set:… слева) */
  globalThis.colOf = function (calls, call, prop) {
    for (let i = calls.indexOf(call) - 1; i >= 0; i--)
      if (calls[i].op === 'set:' + prop) return calls[i].value;
    return null;
  };
  globalThis.near = function (a, b, eps) { return Math.abs(a - b) <= (eps === undefined ? 0.51 : eps); };
  /* золотое кольцо метки: arc r=DROP_MARK_R + stroke MM_CRATE_COL */
  globalThis.findRing = function (calls) {
    return findCall(calls, 'arc', a => a[2] === DROP_MARK_R);
  };
  /* все arc r=DROP_MARK_R (подложка + золото) */
  globalThis.ringArcs = function (calls) {
    return calls.filter(c => c.op === 'arc' && c.args[2] === DROP_MARK_R);
  };
  /* дротик у края: translate(px, py) — единственная точка входа рисунка */
  globalThis.findDart = function (calls) {
    return findCall(calls, 'translate');
  };
  /* fill-вызовы дротика (для проверки цвета заливки) */
  globalThis.dartFill = function (calls) {
    const tr = findDart(calls);
    if (!tr) return null;
    return calls.slice(calls.indexOf(tr)).find(c => c.op === 'fill') || null;
  };
`, ctx);

/* =====================================================================
   0. Структура: метод определён; вызов из render() после drawBridge, до котов
   ===================================================================== */
t('структура: drawDropMarker — метод Game.prototype',
  ev(`hasDrawMarker === true`));
const renderSrc = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const iBridge = renderSrc.indexOf('this.drawBridge(ctx);');
const iMarker = renderSrc.indexOf('this.drawDropMarker(ctx);');
const iCats = renderSrc.indexOf('this.drawCats(ctx);');
t('структура: вызов из render() в world-транслейте ПОСЛЕ drawBridge и ДО drawCats',
  iBridge >= 0 && iMarker > iBridge && iCats > iMarker);
t('структура: drawDropEdgeMark — метод Game.prototype',
  ev(`hasEdgeMark === true`));
const iArrow = renderSrc.indexOf('this.drawActiveCatArrow(ctx);');
const iEdge = renderSrc.indexOf('this.drawDropEdgeMark(ctx);');
t('структура: вызов дротика из render() в экранном проходе ПОСЛЕ drawActiveCatArrow',
  iArrow >= 0 && iEdge > iArrow);

/* =====================================================================
   1. Симулятор: кольцо в МИРОВЫХ координатах у точки сброса
   ===================================================================== */
/* 1a. грунт есть — y из groundY; аргументы сканирования (x, y самолёта, до низа мира) */
ev(`
  mmCalls.length = 0;
  globalThis.gyCalls = [];
  const g1 = globalThis.g1 = mkGame(mkGround(800, globalThis.gyCalls));
  mkRoster(g1, []);
  g1.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  g1.drawDropMarker(mmCtx);
`);
t('симулятор: кольцо в МИРОВЫХ координатах (dx=2600, местный грунт y=800) — без масштабирования миникарты',
  ev(`(() => {
    const r = findRing(mmCalls);
    return !!r && near(r.args[0], 2600) && near(r.args[1], 800);
  })()`));
t('симулятор: groundY вызван с (x сброса, y самолёта, до низа мира) — как ложится ящик',
  ev(`gyCalls.length === 1 && gyCalls[0][0] === 2600 && gyCalls[0][1] === 180 && gyCalls[0][2] === WORLD_H - 180`));
t('симулятор: золотое ПОЛОЕ кольцо (stroke MM_CRATE_COL) + тёмная подложка + точка в центре',
  ev(`(() => {
    const arcs = ringArcs(mmCalls);
    const strokes = mmCalls.filter(c => c.op === 'stroke');
    const dot = findCall(mmCalls, 'arc', a => a[2] === 2.5);
    return arcs.length === 2 && strokes.length === 2 && !!dot &&
      colOf(mmCalls, strokes[0], 'strokeStyle') === 'rgba(18,12,10,0.55)' &&
      colOf(mmCalls, strokes[1], 'strokeStyle') === MM_CRATE_COL &&
      colOf(mmCalls, dot, 'fillStyle') === MM_CRATE_COL &&
      near(dot.args[0], 2600) && near(dot.args[1], 800);
  })()`));

/* 1b. грунта нет (пролив) — фолбэк на ватерлинию OCEAN_Y */
ev(`
  mmCalls.length = 0;
  const g1b = globalThis.g1b = mkGame(mkSea());
  mkRoster(g1b, []);
  g1b.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  g1b.drawDropMarker(mmCtx);
`);
t('симулятор: грунта нет — кольцо на ватерлинии OCEAN_Y (ящик тонет там же)',
  ev(`(() => {
    const r = findRing(mmCalls);
    return !!r && near(r.args[0], 2600) && near(r.args[1], OCEAN_Y);
  })()`));

/* =====================================================================
   2. Отсечение по кадру: за окном камеры — кольца нет
   ===================================================================== */
ev(`
  mmCalls.length = 0;
  g1.cam.x = 0;                              // dx=2600 вне окна [0-60, 0+VIEW_W+60]
  g1.drawDropMarker(mmCtx);
  globalThis.noRingFar = !findRing(mmCalls);
  mmCalls.length = 0;
  g1.cam.x = 2000;                           // dx=2600 внутри окна
  g1.drawDropMarker(mmCtx);
  globalThis.ringNear = !!findRing(mmCalls);
  mmCalls.length = 0;
  g1.cam.x = 2600 - VIEW_W - 61;             // dx у самой границы отсечения (вне)
  g1.drawDropMarker(mmCtx);
  globalThis.noRingEdgeOut = !findRing(mmCalls);
  mmCalls.length = 0;
  g1.cam.x = 2600 - VIEW_W - 59;             // dx на 1 px внутри окна
  g1.drawDropMarker(mmCtx);
  globalThis.ringEdgeIn = !!findRing(mmCalls);
  g1.cam.x = 2000;
`);
t('отсечение: dx вне окна камеры (cam.x=0) — кольца нет', ev(`noRingFar === true`));
t('отсечение: dx внутри окна камеры — кольцо есть', ev(`ringNear === true`));
t('отсечение: граница честная (−61 px — нет, −59 px — есть)',
  ev(`noRingEdgeOut === true && ringEdgeIn === true`));

/* =====================================================================
   3. Метки НЕТ: после сброса / у бомбардировщика / не в бою
   ===================================================================== */
ev(`
  mmCalls.length = 0;
  g1.planes[0].done = 1;                     // сброс состоялся (drops [2600], done 1)
  g1.drawDropMarker(mmCtx);
  globalThis.noRingAfterDrop = !findRing(mmCalls);
  mmCalls.length = 0;
  g1.planes = [{ w: 5, dir: 1, done: 0, drops: [3000], t: 0, owner: 0, ownerIdx: 0, x: 2480, y: 400, vx: 430 }];
  g1.drawDropMarker(mmCtx);                // бомбардировщик (kind НЕТ — как пушит tryFire)
  globalThis.noRingBomber = !findRing(mmCalls);
  mmCalls.length = 0;
  g1.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  g1.state = 'over';
  g1.drawDropMarker(mmCtx);
  globalThis.noRingNotPlaying = !findRing(mmCalls);
  g1.state = 'playing';
`);
t('после сброса (done >= drops.length) — кольца нет (падающий ящик уже виден)',
  ev(`noRingAfterDrop === true`));
t('бомбардировщик (kind не задан) — кольца нет', ev(`noRingBomber === true`));
t('state !== playing (финал/меню) — кольца нет', ev(`noRingNotPlaying === true`));

/* =====================================================================
   4. Наблюдатель: кольцо по dropX из снапшота (провод + applySnapshot)
   ===================================================================== */
ev(`
  const g0 = mkGame(mkSea());
  mkRoster(g0, []);
  g0.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  globalThis.snapW = JSON.parse(JSON.stringify(g0.buildSnapshot())); // wire host→наблюдатель
  const guest = globalThis.g4 = mkGame(mkSea());
  mkRoster(guest, []);
  guest.applySnapshot(snapW);
  mmCalls.length = 0;
  guest.drawDropMarker(mmCtx);
  globalThis.ringGuest = findRing(mmCalls);
  /* старый хост: pl урезан до 7 полей — dropX undefined, метки нет */
  const guestOld = globalThis.g4old = mkGame(mkSea());
  mkRoster(guestOld, []);
  const snapOld = JSON.parse(JSON.stringify(snapW));
  snapOld.pl = snapOld.pl.map(a => a.slice(0, 7));
  guestOld.applySnapshot(snapOld);
  mmCalls.length = 0;
  guestOld.drawDropMarker(mmCtx);
  globalThis.noRingOldHost = !findRing(mmCalls);
`);
t('наблюдатель: кольцо у точки сброса из снапшота (dropX), в мировых координатах',
  ev(`!!ringGuest && near(ringGuest.args[0], 2600) && near(ringGuest.args[1], OCEAN_Y)`));
t('наблюдатель (старый хост, 7 полей pl): кольца нет — деградация мягкая',
  ev(`noRingOldHost === true`));

/* =====================================================================
   5. «дыхание»: globalAlpha по формуле от this.time, save/restore вокруг
   ===================================================================== */
ev(`
  const g5 = globalThis.g5 = mkGame(mkSea());
  mkRoster(g5, []);
  g5.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  mmCalls.length = 0;
  g5.time = 0.37;
  g5.drawDropMarker(mmCtx);
  globalThis.alphaA = mmCalls.filter(c => c.op === 'set:globalAlpha').map(c => c.value);
  mmCalls.length = 0;
  g5.time = 0.37;                            // то же время — та же фаза
  g5.drawDropMarker(mmCtx);
  globalThis.alphaB = mmCalls.filter(c => c.op === 'set:globalAlpha').map(c => c.value);
  mmCalls.length = 0;
  g5.time = 1.13;                            // другое время — другая фаза
  g5.drawDropMarker(mmCtx);
  globalThis.alphaC = mmCalls.filter(c => c.op === 'set:globalAlpha').map(c => c.value);
`);
t('дыхание: globalAlpha = 0.65 + 0.35·sin(time·TAU·DROP_MARK_PULSE_HZ) (детерминировано)',
  ev(`(() => {
    const expect = () => 0.65 + 0.35 * Math.sin(0.37 * TAU * DROP_MARK_PULSE_HZ);
    return alphaA.length === 1 && near(alphaA[0], expect(), 1e-9) &&
           alphaB.length === 1 && near(alphaB[0], expect(), 1e-9);
  })()`));
t('дыхание: другая фаза времени — другая альфа (обе стороны MP синхронны, на паузе замирает)',
  ev(`(() => {
    const expect = () => 0.65 + 0.35 * Math.sin(1.13 * TAU * DROP_MARK_PULSE_HZ);
    return alphaC.length === 1 && near(alphaC[0], expect(), 1e-9) &&
           !near(alphaA[0], alphaC[0], 0.05);
  })()`));
t('дыхание: save/restore вокруг кольца (globalAlpha восстановлена)',
  ev(`(() => {
    const sv = mmCalls.findIndex(c => c.op === 'save');
    const rs = mmCalls.findIndex(c => c.op === 'restore');
    const ga = mmCalls.findIndex(c => c.op === 'set:globalAlpha');
    return sv >= 0 && rs > sv && ga > sv && ga < rs;
  })()`));

/* =====================================================================
   6. ЭКРАННЫЙ ДРОТИК (drawDropEdgeMark): точка вне кадра — дротик у края;
      точка в кадре — дротика нет (там видно мировое кольцо)
   ===================================================================== */
/* 6a. Интеграционный регресс видимости: камера ведёт самолёт ВЫСОКО в небе
       (cam.y=0), грунт НИЖЕ кадра (gy=900 > VIEW_H=720) — мировое кольцо
       невидимо, ДРОТИК рисуется: нижняя кромка, направление на точку */
ev(`
  mmCalls.length = 0;
  const g7 = globalThis.g7 = mkGame(mkGround(900, []));
  mkRoster(g7, []);
  g7.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2500, y: 180, vx: 560, t: 0, done: 0, drops: [2640] }];
  g7.time = 0.37;
  g7.drawDropEdgeMark(mmCtx);
  globalThis.dartBelow = findDart(mmCalls);
  globalThis.dartBelowFill = dartFill(mmCalls);
  globalThis.dartBelowRot = findCall(mmCalls, 'rotate');
  globalThis.dartBelowStroke = (() => {
    const f = dartFill(mmCalls);
    return f && mmCalls.slice(mmCalls.indexOf(f)).find(c => c.op === 'stroke');
  })();
`);
t('дротик: камера в небе, грунт ниже кадра — дротик рисуется (регресс видимости)',
  ev(`!!dartBelow`));
t('дротик: нижняя кромка экрана (px=sx=640, py=VIEW_H−OFF_ARROW_M), направление на точку (rotate≈π/2)',
  ev(`dartBelow && near(dartBelow.args[0], 640) && near(dartBelow.args[1], VIEW_H - OFF_ARROW_M) &&
      dartBelowRot && near(dartBelowRot.args[0], Math.PI / 2, 1e-9)`));
t('дротик: золотая заливка (MM_CRATE_COL — цвет ящиков) + тёмная обводка',
  ev(`dartBelowFill && colOf(mmCalls, dartBelowFill, 'fillStyle') === MM_CRATE_COL &&
      !!dartBelowStroke && colOf(mmCalls, dartBelowStroke, 'strokeStyle') === 'rgba(18,12,10,0.78)'`));

/* 6b. Точка В кадре — дротика нет (там рисуется мировое кольцо) */
ev(`
  mmCalls.length = 0;
  g7.cam.y = 540;                          // кадр [540,1260]; gy=900 → sy=360 — в кадре
  g7.drawDropEdgeMark(mmCtx);
  globalThis.noDartInFrame = !findDart(mmCalls);
  g7.cam.y = 0;
`);
t('дротик: точка в кадре — дротика нет (видимое мировое кольцо)',
  ev(`noDartInFrame === true`));

/* 6c. Точка вне кадра слева — дротик у левой кромки, направление на точку */
ev(`
  mmCalls.length = 0;
  g7.planes[0].drops = [1900];             // sx = 1900−2000 = −100 — вне кадра слева
  g7.drawDropEdgeMark(mmCtx);
  globalThis.dartLeft = findDart(mmCalls);
  globalThis.dartLeftRot = findCall(mmCalls, 'rotate');
  g7.planes[0].drops = [2640];
`);
t('дротик: точка вне кадра слева — дротик у левой кромки (px=OFF_ARROW_M), направление на точку',
  ev(`dartLeft && near(dartLeft.args[0], OFF_ARROW_M) && dartLeftRot &&
      dartLeftRot.args[0] > Math.PI / 2 && dartLeftRot.args[0] < Math.PI`));

/* 6d. Дротика НЕТ: нет самолёта / бомбардировщик / не в бою / после сброса /
        старый хост (dropX undefined) */
ev(`
  mmCalls.length = 0;
  g7.planes = [];
  g7.drawDropEdgeMark(mmCtx);
  globalThis.noDartNoPlane = !findDart(mmCalls);
  g7.planes = [{ w: 5, dir: 1, done: 0, drops: [2640], t: 0, owner: 0, ownerIdx: 0, x: 2500, y: 180, vx: 430 }];
  g7.drawDropEdgeMark(mmCtx);              // бомбардировщик (kind НЕТ)
  globalThis.noDartBomber = !findDart(mmCalls);
  g7.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2500, y: 180, vx: 560, t: 0, done: 0, drops: [2640] }];
  g7.state = 'over';
  g7.drawDropEdgeMark(mmCtx);
  globalThis.noDartNotPlaying = !findDart(mmCalls);
  g7.state = 'playing';
  g7.planes[0].done = 1;                   // сброс состоялся
  g7.drawDropEdgeMark(mmCtx);
  globalThis.noDartAfterDrop = !findDart(mmCalls);
  g7.planes[0].done = 0;
  mmCalls.length = 0;
  g4old.drawDropEdgeMark(mmCtx);           // старый хост: dropX undefined
  globalThis.noDartOldHost = !findDart(mmCalls);
`);
t('дротик: нет самолёта развозки — дротика нет', ev(`noDartNoPlane === true`));
t('дротик: бомбардировщик — дротика нет', ev(`noDartBomber === true`));
t('дротик: state !== playing — дротика нет', ev(`noDartNotPlaying === true`));
t('дротик: после сброса — дротика нет (ящик уже виден)', ev(`noDartAfterDrop === true`));
t('дротик: старый хост (7 полей pl) — дротика нет, деградация мягкая',
  ev(`noDartOldHost === true`));

/* 6e. Наблюдатель: дротик по dropX из снапшота */
ev(`
  mmCalls.length = 0;
  g4.drawDropEdgeMark(mmCtx);              // dx=2600, cam.x=2000 → sx=600; море → gy=OCEAN_Y
  globalThis.dartGuest = findDart(mmCalls);
`);
t('дротик: наблюдатель — дротик по dropX снапшота (px=sx=600)',
  ev(`!!dartGuest && near(dartGuest.args[0], 600) && near(dartGuest.args[1], VIEW_H - OFF_ARROW_M)`));

/* 6f. «дыхание» и состояние канваса */
ev(`
  const g8 = globalThis.g8 = mkGame(mkGround(900, []));
  mkRoster(g8, []);
  g8.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2500, y: 180, vx: 560, t: 0, done: 0, drops: [2640] }];
  mmCalls.length = 0;
  g8.time = 0.37;
  g8.drawDropEdgeMark(mmCtx);
  globalThis.dartScaleA = findCall(mmCalls, 'scale');
  mmCalls.length = 0;
  g8.time = 1.13;
  g8.drawDropEdgeMark(mmCtx);
  globalThis.dartScaleB = findCall(mmCalls, 'scale');
`);
t('дротик: дыхание — scale = 1 + 0.09·sin(time·TAU·DROP_MARK_PULSE_HZ) (частота мирового кольца, детерминировано)',
  ev(`dartScaleA && dartScaleB &&
      near(dartScaleA.args[0], 1 + 0.09 * Math.sin(0.37 * TAU * DROP_MARK_PULSE_HZ), 1e-9) &&
      near(dartScaleB.args[0], 1 + 0.09 * Math.sin(1.13 * TAU * DROP_MARK_PULSE_HZ), 1e-9) &&
      !near(dartScaleA.args[0], dartScaleB.args[0], 1e-6)`));
t('дротик: save/restore вокруг рисунка (состояние канваса восстановлено)',
  ev(`(() => {
    const sv = mmCalls.findIndex(c => c.op === 'save');
    const tr = mmCalls.findIndex(c => c.op === 'translate');
    const rs = mmCalls.findIndex(c => c.op === 'restore');
    return sv >= 0 && tr > sv && rs > tr;
  })()`));

/* =====================================================================
   7. Смоук: 240 кадров (updatePlanes + drawDropMarker + drawDropEdgeMark) —
      без исключений; кольцо и дротик — ровно пока развозка в пути
   ===================================================================== */
ev(`
  const g6 = globalThis.g6 = mkGame(mkGround(null, []));
  mkRoster(g6, [[0, 0, 500, 700]]);
  g6.cam = { x: 2000, y: 0 };                // dx=2600 в кадре весь прогон
  g6.planes = [
    { kind: 'supply', w: -1, dir: 1, x: 2480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] },
    { kind: 'bomb', w: 5, dir: 1, x: 900, y: 120, vx: 430, t: 0, done: 0, drops: [1400] },
  ];
  mmCalls.length = 0;
  let frames = 0, err = null, ringsWhileFlying = 0, dartsWhileFlying = 0;
  try {
    for (let i = 0; i < 240; i++) {
      g6.time += 1 / 60;
      mmCalls.length = 0;                    // считаем метки ТОЛЬКО текущего кадра
      g6.updatePlanes(1 / 60);
      g6.drawDropMarker(mmCtx);
      if (findRing(mmCalls)) ringsWhileFlying++;
      mmCalls.length = 0;
      g6.drawDropEdgeMark(mmCtx);
      if (findDart(mmCalls)) dartsWhileFlying++;
      frames++;
    }
  } catch (e) { err = String(e); }
  globalThis.smoke = { frames, err, ringsWhileFlying, dartsWhileFlying };
`);
t('смоук: 240 кадров (самолёты летят, сброс по достижении точки) без исключений',
  ev(`smoke.err === null && smoke.frames === 240`));
if (ev('smoke.err')) console.log('      ' + ev('smoke.err'));
t('смоук: кольцо рисовалось ровно пока развозка в пути, после сброса — нет',
  ev(`(() => {
    /* самолёт стартует в 2480, точка 2600 при vx 560 — сброс на ~13-м кадре;
       кольцо есть с 0-го кадра до сброса включительно (проверка строгая:
       0 < ringsWhileFlying < 240 и меньше, чем кадров до сброса + 1) */
    return smoke.ringsWhileFlying > 0 && smoke.ringsWhileFlying < 60;
  })()`));
t('смоук: дротик рисовался пока точка ниже кадра (море → OCEAN_Y), после сброса — нет',
  ev(`smoke.dartsWhileFlying > 0 && smoke.dartsWhileFlying < 60`));

console.log('---');
console.log(`Итого: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
