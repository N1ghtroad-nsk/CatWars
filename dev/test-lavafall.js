/* Headless-проверка падения лавы у наблюдателя («лавовый удар» в мультиплеере):
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) и проверяет:
   - wire-формат: снапшот несёт падающие сгустки (поле vb: [x, y, vy, seed]),
     переживают JSON round-trip;
   - наблюдатель: applySnapshot пересобирает lavaBlobs, updateGuest докручивает
     падение гравитацией между снапшотами, камера ведёт сгусток;
   - приземление: новый seed в lb = удар доигран (частицы+тряска+boom),
     повтор тот же снапшот — без двойного удара;
   - свист падения: дельта-счётчик как у бомб (_lavaSeen);
   - падение в воду: op 'deposit' с водой даёт плеск, сухой — нет;
   - старый хост без vb: наблюдатель деградирует мягко (пустой список);
   - интеграция: симулятор роняет сгустки, наблюдатель каждые 3 кадра получает
     снапшот — падение видно ДО приземления, камера успевает за сгустком. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

// ---- DOM-заглушки ----
const fakeCtx = new Proxy({}, {
  get(t, p) {
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (p === 'canvas') return { width: 1280, height: 720 };
    if (typeof p === 'string' && !(p in t)) return () => {};
    return t[p];
  },
  set(t, p, v) { t[p] = v; return true; },
});
const fakeCanvas = { width: 1280, height: 720, getContext: () => fakeCtx, style: {} };
const ctx = vm.createContext({
  console,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => fakeCanvas,
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}
const ev = (expr) => vm.runInContext(expr, ctx);

// ---- глушим звук (конвенция отладки) + счётчики нужных голосов ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { boom: 0, whistle: 0, splash: 0 };
  Sfx.boom = function () { __rec.boom++; };
  Sfx.whistle = function () { __rec.whistle++; };
  Sfx.splash = function () { __rec.splash++; };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.LAVA_WI = WEAPONS.findIndex(w => w.lava);
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  /* плоский мир: грунт от y=600, воды нет (waterMask null → _inWater false
     выше OCEAN_Y+10), deposit/lavaProfile — заглушки (арт не проверяем) */
  globalThis.mkTerrain = () => ({
    isSolid: (x, y) => y >= 600,
    groundY: () => 600,
    surfaceY: () => 600,
    waterMask: null, w: 5200, h: 1500,
    deposit: () => {},
    lavaProfile: (seed) => ({ hw: 8, heights: new Array(17).fill(4) }),
    beamHole: () => ({ removed: 0, floods: null }),
  });
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'flight'; g.mode = mode;
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = mkTerrain();
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const c = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, 500 + i * 40, 500, g.teamAmmo[i < CATS_PER_TEAM ? 0 : 1]);
      cats.push(c);
    }
    g.cats = cats;
    return g;
  };
  /* самолёт-бомбардировщик с лавовыми сгустками: рождение как в tryFire,
     но без кота/фаз — только самолёт и точки сброса */
  globalThis.mkLavaPlane = function (g, xs) {
    const pl = { w: LAVA_WI, dir: 1, done: 0, drops: xs.slice(), t: 0, owner: 0, ownerIdx: 0,
      x: xs[0] - 60, y: 260, vx: 430 };
    g.planes.push(pl);
    g.cam = { x: xs[0] - 640, y: 0 };
    return pl;
  };
`, ctx);

/* =====================================================================
   1. Wire-формат: снапшот несёт падающие сгустки
   ===================================================================== */
ev(`
  globalThis.host1 = mkGame('host');
  mkLavaPlane(host1, [2550, 2650]);
  let guard = 0;
  while (!host1.lavaBlobs.length && guard++ < 20) host1.updatePlanes(0.1);
  globalThis.snap1 = host1.buildSnapshot();
`);
t('симулятор: самолёт сбросил сгустки (lavaBlobs не пуст)', ev('host1.lavaBlobs.length') > 0);
t('снапшот: поле vb есть и равно числу сгустков',
  ev('Array.isArray(snap1.vb) && snap1.vb.length === host1.lavaBlobs.length'));
t('снапшот: vb — [x, y, vy, seed] (seed совпадает с сгустком)', ev(`
  snap1.vb.every((a, i) => a.length === 4 && a[3] === host1.lavaBlobs[i].seed &&
    Math.abs(a[0] - host1.lavaBlobs[i].x) <= 1 && Math.abs(a[1] - host1.lavaBlobs[i].y) <= 1)
`));
t('снапшот: JSON round-trip не теряет vb', ev(`
  const r = JSON.parse(JSON.stringify(snap1));
  r.vb && r.vb.length === snap1.vb.length
`));

/* =====================================================================
   2. Наблюдатель: пересборка, падение между снапшотами, камера
   ===================================================================== */
ev(`
  globalThis.guest1 = mkGame('guest');
  guest1.guestHasToken = false;
  guest1.cam = { x: 500, y: 0 };
  guest1.applySnapshot(snap1);
  const b0 = guest1.lavaBlobs[0];
  const y0 = b0.y, vy0 = b0.vy;
  for (let i = 0; i < 5; i++) guest1.updateGuest(1 / 60);
  const b1 = guest1.lavaBlobs[0];
  globalThis.obs1 = {
    n: guest1.lavaBlobs.length,
    seedOk: b0.seed === host1.lavaBlobs[0].seed,
    fell: b1.y > y0,
    sped: b1.vy > vy0,
  };
  guest1.updateCamera(0.1);
  globalThis.obs1.camX = guest1.cam.x;
`);
const o1 = ev('obs1');
t('наблюдатель: lavaBlobs пересобраны из vb (число и seed)', o1.n > 0 && o1.seedOk);
t('наблюдатель: updateGuest роняет сгусток (y растёт, vy растёт — гравитация)', o1.fell && o1.sped);
t('наблюдатель: камера ведёт падающий сгусток (cam.x к сгустку)', o1.camX > 600);

/* =====================================================================
   3. Приземление: удар доигран наблюдателю, без двойного счёта
   ===================================================================== */
ev(`
  let guard2 = 0;
  while (host1.lavaBlobs.length && guard2++ < 300) host1.updateLavaBlobs(1 / 60);
  globalThis.snap2 = host1.buildSnapshot();
`);
t('симулятор: сгустки приземлились в пятна (lavas ≠ пусто, vb пуст)',
  ev('host1.lavaBlobs.length === 0 && host1.lavas.length > 0 && snap2.vb.length === 0'));
ev(`
  globalThis.guest2 = mkGame('guest');
  guest2.guestHasToken = false;
  guest2.applySnapshot(snap1);            // сначала падающие — как в бою
  __rec.boom = 0; guest2.shake = 0; guest2.particles = [];
  guest2.applySnapshot(snap2);            // приземление
  globalThis.obs2 = {
    blobs: guest2.lavaBlobs.length,
    lavas: guest2.lavas.length,
    seedOk: guest2.lavas.length > 0 && guest2.lavas[0].seed === snap2.lb[0][3],
    boom: __rec.boom,
    shake: guest2.shake > 0,
    fire: guest2.particles.some(p => p.kind === 'fire'),
  };
  __rec.boom = 0;
  guest2.applySnapshot(snap2);            // повтор тот же снапшот — удара нет
  globalThis.obs2.boom2 = __rec.boom;
`);
const o2 = ev('obs2');
t('наблюдатель: после приземления сгустков нет, пятно на месте (тот же seed)', o2.blobs === 0 && o2.lavas > 0 && o2.seedOk);
t('наблюдатель: удар доигран (boom на КАЖДОЕ новое пятно + тряска + огненные частицы)', o2.boom === o2.lavas && o2.shake && o2.fire);
t('наблюдатель: повторный тот же снапшот — без двойного удара', o2.boom2 === 0);

/* =====================================================================
   4. Свист падения: дельта-счётчик как у бомб
   ===================================================================== */
ev(`
  globalThis.guest3 = mkGame('guest');
  guest3.guestHasToken = false;
  guest3._lavaSeen = 0;
  globalThis.host3 = mkGame('host');
  host3.lavaBlobs.push({ x: 2000, y: 300, vy: 40, seed: 111 }, { x: 2200, y: 300, vy: 40, seed: 222 });
  const snap3 = host3.buildSnapshot();
  __rec.whistle = 0;
  guest3.applySnapshot(snap3);
  globalThis.obs3 = { w1: __rec.whistle };
  __rec.whistle = 0;
  guest3.applySnapshot(snap3);            // число не изменилось — свистов нет
  globalThis.obs3.w2 = __rec.whistle;
`);
const o3 = ev('obs3');
t('наблюдатель: свист на КАЖДЫЙ новый сгусток (2 сгустка → 2 свиста)', o3.w1 === 2);
t('наблюдатель: повтор без новых сгустков — свистов нет', o3.w2 === 0);

/* =====================================================================
   5. Падение в воду: плеск по op 'deposit' с водой
   ===================================================================== */
ev(`
  globalThis.guest4 = mkGame('guest');
  guest4.guestHasToken = false;
  const m4 = JSON.parse(JSON.stringify(snap2));
  m4.o = [['deposit', 1000, 1100, 424242, 1]];   // сгусток в воде
  __rec.splash = 0; guest4.particles = [];
  guest4.applySnapshot(m4);
  globalThis.obs4 = { splash: __rec.splash, puff: guest4.particles.some(p => p.kind === 'puff') };
  m4.o = [['deposit', 1000, 1100, 424243, 0]];   // остывшая лава (сухая)
  __rec.splash = 0;
  guest4.applySnapshot(m4);
  globalThis.obs4.splashDry = __rec.splash;
`);
const o4 = ev('obs4');
t('наблюдатель: лава в воде — плеск и брызги', o4.splash >= 1 && o4.puff);
t('наблюдатель: сухой осадок — без плеска', o4.splashDry === 0);

/* =====================================================================
   6. Старый хост без vb: мягкая деградация
   ===================================================================== */
ev(`
  globalThis.guest5 = mkGame('guest');
  guest5.guestHasToken = false;
  guest5.lavaBlobs.push({ x: 1, y: 2, vy: 3, seed: 9 }); // мусор от прошлой партии
  const oldSnap = JSON.parse(JSON.stringify(snap1));
  delete oldSnap.vb;
  guest5.applySnapshot(oldSnap);
  globalThis.obs5 = { blobs: guest5.lavaBlobs.length, lavas: guest5.lavas.length };
`);
const o5 = ev('obs5');
t('старый хост без vb: наблюдатель без сгустков и без падений (как раньше)', o5.blobs === 0);

/* =====================================================================
   7. Интеграция: падение видно ДО приземления, камера успевает
   ===================================================================== */
ev(`
  globalThis.host4 = mkGame('host');
  globalThis.guest4b = mkGame('guest');
  guest4b.guestHasToken = false;
  guest4b.cam = { x: 500, y: 0 };
  /* считаем ТОЛЬКО удары наблюдателя: boom играет и симулятор (lavaTouch),
     и доигрывание applySnapshot — флажок inGuest различает звонки */
  let inGuest = false, guestBooms = 0;
  Sfx.boom = function () { if (inGuest) guestBooms++; };
  mkLavaPlane(host4, [2500, 2620, 2740]);
  let sawFalling = false, camDistMin = 1e9;
  for (let i = 0; i < 300; i++) {
    host4.updatePlanes(1 / 60);
    host4.updateLavaBlobs(1 / 60);
    if (i % 3 === 0) { inGuest = true; guest4b.applySnapshot(host4.buildSnapshot()); inGuest = false; }
    guest4b.updateGuest(1 / 60);
    guest4b.updateCamera(1 / 60);
    if (guest4b.lavaBlobs.length && guest4b.lavas.length === 0) {
      sawFalling = true;
      const b = guest4b.lavaBlobs[0];
      camDistMin = Math.min(camDistMin, Math.abs(guest4b.cam.x + VIEW_W / 2 - b.x));
    }
    if (guest4b.lavas.length && !guest4b.lavaBlobs.length) break;
  }
  globalThis.obs6 = {
    sawFalling,
    lavas: guest4b.lavas.length, blobs: guest4b.lavaBlobs.length,
    camDistMin,
    boom: guestBooms,
  };
`);
const o6 = ev('obs6');
t('интеграция: наблюдатель ВИДИТ падение до приземления', o6.sawFalling);
t('интеграция: после приземления сгустки исчезли, пятна на месте', o6.blobs === 0 && o6.lavas > 0);
t('интеграция: камера успела за падающим сгустком (< 300 px)', o6.camDistMin < 300);
t('интеграция: удары приземления доиграны (boom на каждое пятно)', o6.boom === o6.lavas);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
