/* Headless-проверка маркера точки сброса развозки на миникарте:
   - провод (buildSnapshot): 8-е поле pl — x следующей точки сброса
     (−1 = сбросов не осталось / бомбардировщик); JSON round-trip цел;
   - applySnapshot: наблюдатель получает dropX (новый хост), undefined
     (старый хост без 8-го поля / −1) — метки нет;
   - drawMinimap (симулятор): золотое ПОЛОЕ кольцо (arc r=4 + stroke
     MM_CRATE_COL + точка в центре) у x точки сброса; y — местный грунт
     через groundY(dx, pl.y, WORLD_H−pl.y); грунта нет — ватерлиния OCEAN_Y;
     кольцо ПОД чёрточкой самолёта; после сброса (done >= drops.length) и
     у бомбардировщика метки НЕТ;
   - drawMinimap (наблюдатель): кольцо по dropX из снапшота; без dropX — нет;
   - «дыхание» кольца: globalAlpha = 0.65 + 0.35·sin(time·TAU·MM_DROP_PULSE_HZ)
     — фаза детерминирована от this.time (одинакова у обеих сторон MP),
     на паузе замирает; globalAlpha восстановлена в 1;
   - интеграция: updatePlanes до сброса → снапшот несёт −1 (метка гаснет);
   - смоук 240 кадров (самолёт летит, сброс в середине) — без ошибок.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-minimap.js + test-beam-ammo.js. */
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

/* канвас миникарты (как в index.html: 248×72) и кэш-канвас — отдельные заглушки */
const mmCalls = [];   // рисунок на экранном канвасе миникарты
const cacheCalls = []; // перестройка кэша
const mmCanvas = { width: 248, height: 72, getContext: () => mmCtx, style: {} };
const mmCtx = mkRecCtx(mmCalls);
const fakeCanvas = { width: 1280, height: 720, getContext: () => mkRecCtx([]), style: {} };

const ctx = vm.createContext({
  console,
  mmCalls, cacheCalls, // рекордеры видны и в vm (ev(...) их читает)
  document: {
    getElementById: (id) => (id === 'minimap' ? mmCanvas : fakeCanvas),
    createElement: () => ({ width: 0, height: 0, getContext: () => mkRecCtx(cacheCalls), style: {} }),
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
const ev = (expr) => vm.runInContext(expr, ctx);

/* ---- хелперы в контексте ---- */
vm.runInContext(`
  /* базовая игра с миникартой: состояние playing, заданный ландшафт */
  globalThis.mkGame = function (terrain) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'supply'; g.mode = 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = terrain;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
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
     в calls (проверка аргументов сканирования) */  globalThis.mkGround = function (groundYResult, calls) {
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
  /* кольцо метки: arc r=4 + stroke в координатах миникарты */
  globalThis.findRing = function (calls) {
    return findCall(calls, 'arc', a => a[2] === 4);
  };
`, ctx);

/* =====================================================================
   0. Провод: buildSnapshot — 8-е поле pl (x следующей точки сброса)
   ===================================================================== */
ev(`
  globalThis.g0 = mkGame(mkSea());
  mkRoster(g0, []);
  g0.crates = []; g0.cam = { x: 0, y: 0 };
  /* самолёт развозки В ПУТИ (как его родит spawnSupplyPlane) */
  g0.planes = [{ kind: 'supply', w: -1, dir: 1, x: 1480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  globalThis.snap0 = g0.buildSnapshot();
`);
t('провод: pl развозки в пути — 8 полей, 8-е = x точки сброса',
  ev(`snap0.pl.length === 1 && snap0.pl[0].length === 8 && snap0.pl[0][7] === 2600`));
t('провод: JSON round-trip цел (wire-конвенция протокола)',
  ev(`JSON.parse(JSON.stringify(snap0)).pl[0][7] === 2600`));
ev(`
  g0.planes[0].done = 1;                       // сброс состоялся
  globalThis.snap0b = g0.buildSnapshot();
  g0.planes = [{ w: 5, dir: 1, done: 0, drops: [3000], t: 0, owner: 0, ownerIdx: 0, x: 1300, y: 400, vx: 430 }];
  globalThis.snap0c = g0.buildSnapshot();      // бомбардировщик (kind НЕТ — как пушит tryFire)
`);
t('провод: после сброса — 8-е поле −1 (метка гаснет, ящик уже виден точкой)',
  ev(`snap0b.pl[0].length === 8 && snap0b.pl[0][7] === -1`));
t('провод: бомбардировщик — 8-е поле −1 (бомбы падают под самолёт)',
  ev(`snap0c.pl[0].length === 8 && snap0c.pl[0][7] === -1`));

/* =====================================================================
   1. applySnapshot: наблюдатель получает dropX (и только от нового хоста)
   ===================================================================== */
ev(`
  globalThis.mkGuest = function () {
    const g = mkGame(mkSea());
    g.mode = 'guest';
    mkRoster(g, [[0, 0, 500, 700], [1, 0, 4700, 700]]);
    return g;
  };
  const guest = globalThis.g1 = mkGuest();
  guest.applySnapshot(JSON.parse(JSON.stringify(snap0)));   // новый хост: 8 полей
  globalThis.plNew = guest.planes[0];
  /* старый хост: те же снапшоты, но pl урезан до 7 полей */
  const guestOld = globalThis.g1old = mkGuest();
  const snapOld = JSON.parse(JSON.stringify(snap0));
  snapOld.pl = snapOld.pl.map(a => a.slice(0, 7));
  guestOld.applySnapshot(snapOld);
  globalThis.plOld = guestOld.planes[0];
  /* −1 (сброс состоялся) → undefined */
  const guest2 = globalThis.g1d = mkGuest();
  guest2.applySnapshot(JSON.parse(JSON.stringify(snap0b)));
  globalThis.plDone = guest2.planes[0];
`);
t('наблюдатель (новый хост): dropX = x точки сброса, kind supply, drops пуст',
  ev(`plNew.dropX === 2600 && plNew.kind === 'supply' && Array.isArray(plNew.drops) && plNew.drops.length === 0`));
t('наблюдатель (старый хост, 7 полей): dropX undefined — метки нет',
  ev(`plOld.dropX === undefined`));
t('наблюдатель (−1 после сброса): dropX undefined — метки нет',
  ev(`plDone.dropX === undefined`));

/* =====================================================================
   2. drawMinimap (симулятор): золотое кольцо у точки сброса
   ===================================================================== */
/* 2a. грунта нет (пролив) — фолбэк на ватерлинию OCEAN_Y */
ev(`
  mmCalls.length = 0; cacheCalls.length = 0;
  const g2 = globalThis.g2 = mkGame(mkSea());
  mkRoster(g2, []);
  g2.crates = [];
  g2.cam = { x: 0, y: 0 };
  g2.planes = [{ kind: 'supply', w: -1, dir: 1, x: 1480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  g2.drawMinimap();
`);
/* координаты мир→карта: kx = 248/5200, ky = 72/1500 */
t('симулятор: кольцо у x точки сброса, y — ватерлиния (грунта нет)',
  ev(`(() => {
    const r = findRing(mmCalls);
    return !!r && near(r.args[0], 2600 * 248 / 5200) && near(r.args[1], OCEAN_Y * 72 / 1500);
  })()`));
t('симулятор: кольцо — золотое ПОЛОЕ (stroke MM_CRATE_COL) + точка в центре (fill)',
  ev(`(() => {
    const ring = findCall(mmCalls, 'arc', a => a[2] === 4);
    const dot = findCall(mmCalls, 'arc', a => a[2] === 1.2);
    const stroke = findCall(mmCalls, 'stroke');
    return !!ring && !!dot && !!stroke &&
      colOf(mmCalls, stroke, 'strokeStyle') === MM_CRATE_COL &&
      colOf(mmCalls, dot, 'fillStyle') === MM_CRATE_COL;
  })()`));
t('симулятор: центр кольца и точка — в одной точке миникарты',
  ev(`(() => {
    const ring = findCall(mmCalls, 'arc', a => a[2] === 4);
    const dot = findCall(mmCalls, 'arc', a => a[2] === 1.2);
    return !!ring && !!dot && near(ring.args[0], dot.args[0]) && near(ring.args[1], dot.args[1]);
  })()`));

/* 2b. грунт есть — y из groundY; аргументы сканирования (x, y самолёта, до низа мира) */
ev(`
  mmCalls.length = 0;
  globalThis.gyCalls = [];
  const g2b = globalThis.g2b = mkGame(mkGround(800, globalThis.gyCalls));
  mkRoster(g2b, []);
  g2b.crates = [];
  g2b.cam = { x: 0, y: 0 };
  g2b.planes = [{ kind: 'supply', w: -1, dir: 1, x: 1480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  g2b.drawMinimap();
`);
t('симулятор: грунт есть — кольцо на местном грунте (y = 800)',
  ev(`(() => {
    const r = findRing(mmCalls);
    return !!r && near(r.args[0], 2600 * 248 / 5200) && near(r.args[1], 800 * 72 / 1500);
  })()`));
t('симулятор: groundY вызван с (x сброса, y самолёта, до низа мира) — как ложится ящик',
  ev(`gyCalls.length === 1 && gyCalls[0][0] === 2600 && gyCalls[0][1] === 180 && gyCalls[0][2] === WORLD_H - 180`));

/* 2c. после сброса и у бомбардировщика метки НЕТ */
ev(`
  mmCalls.length = 0;
  g2b.planes[0].done = 1;                      // сброс состоялся (drops [2600], done 1)
  g2b.drawMinimap();
  globalThis.noRingAfterDrop = !findRing(mmCalls);
  mmCalls.length = 0;
  g2b.planes = [{ w: 5, dir: 1, done: 0, drops: [3000], t: 0, owner: 0, ownerIdx: 0, x: 1300, y: 400, vx: 430 }];
  g2b.drawMinimap();
  globalThis.noRingBomber = !findRing(mmCalls);
`);
t('симулятор: после сброса (done >= drops.length) — кольца нет (ящик уже точка)',
  ev(`noRingAfterDrop === true`));
t('симулятор: бомбардировщик (kind не задан) — кольца нет',
  ev(`noRingBomber === true`));

/* 2d. порядок: кольцо ПОД чёрточкой самолёта (кольцо раньше fillRect 5×2) */
ev(`
  mmCalls.length = 0;
  g2b.planes = [{ kind: 'supply', w: -1, dir: 1, x: 1480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
  g2b.drawMinimap();
`);
t('симулятор: кольцо рисуется ПОД чёрточкой самолёта (порядок вызовов)',
  ev(`(() => {
    const ring = findCall(mmCalls, 'arc', a => a[2] === 4);
    const dash = findCall(mmCalls, 'fillRect', a => a[2] === 5 && a[3] === 2);
    return !!ring && !!dash && mmCalls.indexOf(ring) < mmCalls.indexOf(dash);
  })()`));

/* 2e. «дыхание»: globalAlpha по формуле от this.time, восстановлена в 1 */
ev(`
  mmCalls.length = 0;
  g2b.time = 0.37;
  g2b.drawMinimap();
  globalThis.alphaA = mmCalls.filter(c => c.op === 'set:globalAlpha').map(c => c.value);
  mmCalls.length = 0;
  g2b.time = 0.37;                             // то же время — та же фаза
  g2b.drawMinimap();
  globalThis.alphaB = mmCalls.filter(c => c.op === 'set:globalAlpha').map(c => c.value);
  mmCalls.length = 0;
  g2b.time = 1.13;                             // другое время — другая фаза
  g2b.drawMinimap();
  globalThis.alphaC = mmCalls.filter(c => c.op === 'set:globalAlpha').map(c => c.value);
`);
t('дыхание: globalAlpha = 0.65 + 0.35·sin(time·TAU·MM_DROP_PULSE_HZ) (детерминировано)',
  ev(`(() => {
    const expect = v => 0.65 + 0.35 * Math.sin(0.37 * TAU * MM_DROP_PULSE_HZ);
    return alphaA.length === 1 && near(alphaA[0], expect(), 1e-9) &&
           alphaB.length === 1 && near(alphaB[0], expect(), 1e-9);
  })()`));
t('дыхание: другая фаза времени — другая альфа (анимация живая, обе стороны синхронны)',
  ev(`(() => {
    const expect = v => 0.65 + 0.35 * Math.sin(1.13 * TAU * MM_DROP_PULSE_HZ);
    return alphaC.length === 1 && near(alphaC[0], expect(), 1e-9) &&
           !near(alphaA[0], alphaC[0], 0.05);
  })()`));
t('дыхание: globalAlpha восстановлена (save/restore вокруг кольца)',
  ev(`(() => {
    const sv = mmCalls.findIndex(c => c.op === 'save');
    const rs = mmCalls.findIndex(c => c.op === 'restore');
    const ga = mmCalls.findIndex(c => c.op === 'set:globalAlpha');
    return sv >= 0 && rs > sv && ga > sv && ga < rs;
  })()`));

/* =====================================================================
   3. drawMinimap (наблюдатель): кольцо по dropX из снапшота
   ===================================================================== */
ev(`
  mmCalls.length = 0;
  const g3 = globalThis.g3 = mkGame(mkSea());
  mkRoster(g3, []);
  g3.crates = [];
  g3.cam = { x: 0, y: 0 };
  /* самолёт, собранный applySnapshot из снапшота нового хоста (dropX 2600) */
  g3.planes = [plNew];
  g3.drawMinimap();
  globalThis.ringGuest = findRing(mmCalls);
  /* старый хост (dropX undefined) — метки нет */
  mmCalls.length = 0;
  g3.planes = [plOld];
  g3.drawMinimap();
  globalThis.noRingOldHost = !findRing(mmCalls);
`);
t('наблюдатель: кольцо у точки сброса из снапшота (dropX)',
  ev(`!!ringGuest && near(ringGuest.args[0], 2600 * 248 / 5200) && near(ringGuest.args[1], OCEAN_Y * 72 / 1500)`));
t('наблюдатель (старый хост): кольца нет — деградация мягкая',
  ev(`noRingOldHost === true`));

/* =====================================================================
   4. Интеграция: updatePlanes до сброса → снапшот несёт −1 (метка гаснет)
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const g = mkGame(mkGround(null, []));
    mkRoster(g, []);
    g.cam = { x: 2000, y: 0 };                 // самолёт не удалится по виду камеры
    g.planes = [{ kind: 'supply', w: -1, dir: 1, x: 2540, y: 180, vx: 560, t: 0, done: 0, drops: [2600] }];
    const before = g.buildSnapshot().pl[0][7];
    for (let i = 0; i < 5 && g.planes.length && g.planes[0].done === 0; i++) g.updatePlanes(1 / 30);
    const after = g.buildSnapshot().pl[0][7];
    return { before, after, crates: g.crates.length, done: g.planes[0].done };
  })();
`);
const s4 = ev('e4');
t('интеграция: до сброса провод несёт x точки (2600), ящик сброшен, после — −1',
  s4.before === 2600 && s4.done === 1 && s4.crates === 1 && s4.after === -1);

/* =====================================================================
   5. Смоук: 240 кадров — самолёт летит к точке, сброс в середине
   ===================================================================== */
ev(`
  const g5 = globalThis.g5 = mkGame(mkGround(null, []));
  mkRoster(g5, [[0, 0, 500, 700]]);
  g5.crates = [];
  g5.cam = { x: 0, y: 0 };
  g5.planes = [
    { kind: 'supply', w: -1, dir: 1, x: 1480, y: 180, vx: 560, t: 0, done: 0, drops: [2600] },
    { kind: 'bomb', w: 5, dir: 1, x: 900, y: 120, vx: 430, t: 0, done: 0, drops: [1400] },
  ];
  mmCalls.length = 0;
  let frames = 0, err = null, ringsWhileFlying = 0;
  try {
    for (let i = 0; i < 240; i++) {
      g5.time += 1 / 60;
      g5.cam.x = (g5.cam.x + 3) % 3900;
      for (const pl of g5.planes) pl.x += pl.vx / 60;
      if (i === 120) g5.planes[0].done = 1;    // сброс в середине прогона
      mmCalls.length = 0;                      // считаем кольца ТОЛЬКО текущего кадра
      g5.drawMinimap();
      if (findRing(mmCalls)) ringsWhileFlying++;
      frames++;
    }
  } catch (e) { err = String(e); }
  globalThis.smoke = { frames, err, ringsWhileFlying };
`);
t('смоук: 240 кадров (самолёты летят, сброс в середине) без исключений',
  ev(`smoke.err === null && smoke.frames === 240`));
if (ev('smoke.err')) console.log('      ' + ev('smoke.err'));
t('смоук: кольцо рисовалось ровно пока развозка в пути (120 кадров), после сброса — нет',
  ev(`smoke.ringsWhileFlying === 120`));

console.log('---');
console.log(`Итого: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
