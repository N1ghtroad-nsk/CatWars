/* Headless-проверка «Флака»: таблица и первый ряд дока, фиксированная сила,
   обычный маленький взрыв с сильной откидкой, повторный подрыв дробью,
   параметры дроби как у одиночного выстрела двустволки и провод снапшота.
   Грузит классические скрипты в vm без зависимостей; DOM/canvas — заглушки.
   Достоверность: фичевые проверки ниже падают на HEAD без «Флака», а
   регрессионные проверки старой дроби и снапшота остаются независимыми. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.join(__dirname, '..');
const src = f => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

/* ---------- DOM/canvas-заглушки ---------- */
const fakeCtx = new Proxy({}, {
  get(tg, p) {
    if (p in tg) return tg[p];
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (p === 'canvas') return { width: 1280, height: 720 };
    if (p === 'getImageData')
      return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w | 0) * Math.max(0, h | 0) * 4) });
    if (p === 'measureText') return () => ({ width: 10 });
    return () => {};
  },
  set(tg, p, v) { tg[p] = v; return true; },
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
  Net: { connected: false, send() {} },
});
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
}
const ev = expr => vm.runInContext(expr, ctx);
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);

/* ---------- общий стенд: ровная земля, управляемый взрыв ---------- */
vm.runInContext(`
  globalThis.FI = WEAPONS.findIndex(w => w.key === 'flak');
  globalThis.SGI = WEAPONS.findIndex(w => w.key === 'shotgun');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.__blasts = [];
    g.terrain = {
      isSolid: () => false,
      groundY: () => null,
      surfaceY: () => 600,
      explode: (x, y, r) => { g.__blasts.push([x | 0, y | 0, r]); return { removed: 0, floods: [] }; },
      lavaProfile: () => ({ hw: 10, heights: new Array(21).fill(4) }),
    };
    g._inWater = () => false;
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.turnCount = 0; g.crateWait = 999;
    return g;
  };
  globalThis.mkScene = function (g, ex, ey) {
    g.projectiles = []; g.crates = []; g.sprays = []; g.planes = [];
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    shooter.onGround = true;
    const enemy = mkCat(1, 0, ex === undefined ? 3200 : ex, ey === undefined ? 584 : ey, g.teamAmmo[1]);
    enemy.onGround = true;
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999, null);
      dummy.alive = false;
      cats.push(dummy);
    }
    cats[0] = shooter; cats[CATS_PER_TEAM] = enemy;
    g.cats = cats; g.shooter = shooter; g.enemy = enemy;
    return { shooter, enemy };
  };
  globalThis.flyingFlak = function (g, owner) {
    const p = { kind: 'flak', w: FI, x: 600, y: 400, vx: 1000, vy: -200,
      fuse: 0, owner: owner === undefined ? 0 : owner, ownerIdx: 0, t: 0, st: 0 };
    g.projectiles = [p]; g.phase = 'flight';
    return p;
  };
`, ctx);

const FI = ev('FI');
const SGI = ev('SGI');
const FW = ev('WEAPONS[FI]');
const SW = ev('WEAPONS[SGI]');

/* =====================================================================
   1. Таблица, ряд и фиксированная сила
   ===================================================================== */
t('флак в таблице: гранатомёт с малым взрывом 30/20 и сильной откидкой',
  !!FW && FW.name === 'Флак' && FW.radius === 30 && FW.dmg === 20 &&
  FW.flak && FW.flak.knock > 560 && FW.flak.lift > 200);
t('флак стреляет как рыбомёт: fixedPow и одинаковые minV/maxV 1500',
  FW.fixedPow === 1 && FW.minV === 1500 && FW.maxV === 1500 && FW.bazooka === 1);
t('флак стоит в первом ряду гранатомётов, а новые оружия добавлены в конец',
  ev(`WEAPON_GROUPS[0].weapons.includes('flak') && WEAPONS.findIndex(w => w.key === 'mg') === 10 && WEAPONS.findIndex(w => w.key === 'shotgun') === 11 && WEAPONS.findIndex(w => w.key === 'flak') === 37 && WEAPONS[WEAPONS.length - 1].key === 'jetpack'`));
t('конфиг флака переживает JSON round-trip для гостя',
  ev(`JSON.parse(JSON.stringify(WEAPONS[FI].flak)).knock === WEAPONS[FI].flak.knock`));
t('арсеналы: min/std/rich/unlim = 0/1/3/∞',
  ev(`arsenalAmmo('min')[FI] === 0 && arsenalAmmo('std')[FI] === 1 && arsenalAmmo('rich')[FI] === 3 && arsenalAmmo('unlim')[FI] === Infinity`));
t('оружие в лапах: флак относится к классу tube',
  ev(`weaponHoldKind(WEAPONS[FI]) === 'tube'`));

/* =====================================================================
   2. Обычный выстрел и обычный взрыв
   ===================================================================== */
ev(`
  globalThis.flakShot = (function () {
    const oldRandom = Math.random; Math.random = () => 0.5;
    const g = mkGame(); mkScene(g);
    const ok = g.tryFire(0, 0, 15, FI);
    const p = g.projectiles[0];
    const out = { ok, n: g.projectiles.length, kind: p && p.kind, w: p && p.w,
      vx: p && p.vx, vy: p && p.vy, phase: g.phase, ammo: g.teamAmmo[0][FI],
      owner: p && p.owner, ownerIdx: p && p.ownerIdx };
    Math.random = oldRandom;
    return out;
  })();
`);
const flakShot = ev('flakShot');
t('выстрел создаёт один летящий снаряд флака с авторством',
  flakShot.ok && flakShot.n === 1 && flakShot.kind === 'flak' && flakShot.w === FI &&
  flakShot.owner === 0 && flakShot.ownerIdx === 0);
t('fixedPow: сила 15 даёт ту же максимальную скорость 1500',
  flakShot.vx === 1500 && flakShot.vy === 0 && flakShot.phase === 'flight');
t('выстрел списывает один заряд', flakShot.ammo === 2);

ev(`
  globalThis.flakBoom = (function () {
    const g = mkGame(); mkScene(g, 600, 584);
    const c = g.enemy;
    const p = { kind: 'flak', w: FI, x: 600, y: 584, vx: 1500, vy: 0,
      fuse: 0, owner: 0, ownerIdx: 0, t: 0, st: 0 };
    g.projectiles = [p]; g.phase = 'flight';
    g.impactProjectile(p, c);
    return { hp: c.hp, vx: c.vx, vy: c.vy, blasts: g.__blasts.slice() };
  })();
`);
const flakBoom = ev('flakBoom');
t('обычное попадание даёт урон 20 и маленький радиус 30',
  flakBoom.hp === 80 && flakBoom.blasts.length === 1 && flakBoom.blasts[0][2] === 30);
t('обычный взрыв флака отталкивает сильнее базового 560/200',
  flakBoom.vx === FW.flak.knock && flakBoom.vy === -FW.flak.lift);

/* =====================================================================
   3. Повторный клик: 16 дробин строго вниз с разлётом 1,5×
   ===================================================================== */
ev(`
  globalThis.flakDet = (function () {
    const oldRandom = Math.random; Math.random = () => 0.5;
    const g = mkGame(); mkScene(g, 1000, 500);
    g.shooter.x = -5000; g.shooter.y = -5000; // кот специально сбоку: направление не должно зависеть от его положения
    const p = flyingFlak(g, 0);
    const found = g.flakRunner() === p;
    const ok = g.detonateFlak(p);
    const base = Math.PI / 2; // строго вниз, положение кота не влияет
    const angles = g.projectiles.map(q => Math.atan2(q.vy, q.vx) - base);
    const out = { found, ok, n: g.projectiles.length, base, angles,
      kinds: g.projectiles.map(q => q.kind), ws: g.projectiles.map(q => q.w),
      lives: g.projectiles.map(q => q.life), speeds: g.projectiles.map(q => Math.hypot(q.vx, q.vy)),
      owners: g.projectiles.map(q => q.owner), ownerIdxs: g.projectiles.map(q => q.ownerIdx),
      events: g.net.pendingEvents.map(e => e.k) };
    Math.random = oldRandom;
    return out;
  })();
`);
const flakDet = ev('flakDet');
t('повторный клик находит именно свой летящий флак', flakDet.found === true);
t('подрыв удаляет снаряд и создаёт ровно 16 дробин', flakDet.ok && flakDet.n === 16);
t('дробь — пули двустволки с её жизнью, скоростью и авторством',
  flakDet.kinds.every(k => k === 'bullet') && flakDet.ws.every(w => w === SGI) &&
  flakDet.lives.every(l => l === SW.shotgun.life) &&
  flakDet.speeds.every(v => Math.abs(v - SW.maxV) < 1e-9) &&
  flakDet.owners.every(o => o === 0) && flakDet.ownerIdxs.every(i => i === 0));
t('веер центрирован строго вниз, а не на ближайшего кота', Math.abs(flakDet.angles.reduce((a, b) => a + b, 0)) < 1e-9);
t('разлёт в 1,5 раза шире одиночного выстрела двустволки',
  Math.abs(Math.max(...flakDet.angles) - SW.shotgun.spread * 1.5) < 1e-9 &&
  Math.abs(Math.min(...flakDet.angles) + SW.shotgun.spread * 1.5) < 1e-9);
t('подрыв публикует событие для наблюдателя', flakDet.events.includes('flak'));

/* Сравнение одной дробины флака с одной дробиной двустволки: тот же урон,
   дальность (life/скорость) и толчок касанием. */
ev(`
  globalThis.pelletParity = (function () {
    const oldRandom = Math.random; Math.random = () => 0.5;
    const fg = mkGame(); mkScene(fg, 1000, 500);
    fg.shooter.x = -5000; fg.shooter.y = -5000;
    const fp0 = flyingFlak(fg, 0); fg.detonateFlak(fp0);
    const fp = fg.projectiles[0];
    const sg = mkGame(); mkScene(sg);
    sg.tryFire(0, 0, 100, SGI);
    const sp = sg.projectiles[0];
    function hit(p) {
      const g = mkGame(); mkScene(g, 600, 584);
      const c = g.enemy;
      p.x = 580; p.y = 584; p.vx = 1200; p.vy = 0;
      g.projectiles = [p];
      g.updateProjectiles(1 / 60);
      return { hp: c.hp, vx: c.vx, vy: c.vy, w: p.w };
    }
    const out = { flak: hit(fp), shotgun: hit(sp) };
    Math.random = oldRandom;
    return out;
  })();
`);
const pelletParity = ev('pelletParity');
t('урон и отбрасывание дробины совпадают с двустволкой',
  pelletParity.flak.w === pelletParity.shotgun.w &&
  pelletParity.flak.hp === pelletParity.shotgun.hp &&
  pelletParity.flak.vx === pelletParity.shotgun.vx && pelletParity.flak.vy === pelletParity.shotgun.vy);

/* =====================================================================
   4. Снапшот и fallback гостя
   ===================================================================== */
ev(`
  globalThis.flakWire = (function () {
    const oldRandom = Math.random; Math.random = () => 0.5;
    const host = mkGame('host'); mkScene(host, 1000, 500);
    host.net.tokenToGuest = false;
    host.shooter.x = -5000; host.shooter.y = -5000;
    const p = flyingFlak(host, 0);
    host.detonateFlak(p);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    const obs = mkGame('guest'); mkScene(obs, 1000, 500); obs.guestHasToken = false;
    obs.applySnapshot(snap);
    const out = { rows: snap.p.length, n: obs.projectiles.length,
      kinds: obs.projectiles.map(q => q.kind), ws: obs.projectiles.map(q => q.w),
      lives: obs.projectiles.map(q => q.life), ownerIdxs: obs.projectiles.map(q => q.ownerIdx) };
    Math.random = oldRandom;
    return out;
  })();
`);
const flakWire = ev('flakWire');
t('снапшот переносит все 16 дробин и восстанавливает kind bullet',
  flakWire.rows === 16 && flakWire.n === 16 && flakWire.kinds.every(k => k === 'bullet') &&
  flakWire.ws.every(w => w === SGI));
t('снапшот сохраняет жизнь и автора дробин',
  flakWire.lives.every(l => l === SW.shotgun.life) && flakWire.ownerIdxs.every(i => i === 0));

ev(`
  globalThis.flakFallback = (function () {
    const oldRandom = Math.random; Math.random = () => 0.5;
    const h = mkGame('host'); mkScene(h, 1000, 500);
    h.turnTeam = 1; h.net.tokenToGuest = false;
    h.shooter.x = -5000; h.shooter.y = -5000;
    flyingFlak(h, 1);
    h.handleNetMsg({ s: 'i', k: 'flak' });
    const out = { n: h.projectiles.length, kinds: h.projectiles.map(q => q.kind) };
    Math.random = oldRandom;
    return out;
  })();
`);
const flakFallback = ev('flakFallback');
t('fallback повторного клика гостя подрывает его флак на хосте',
  flakFallback.n === 16 && flakFallback.kinds.every(k => k === 'bullet'));

ev(`
  globalThis.flakObserverGuard = (function () {
    const g = mkGame('guest'); mkScene(g, 1000, 500); g.guestHasToken = false;
    const p = flyingFlak(g, 1);
    const ok = g.detonateFlak(p);
    return { ok, n: g.projectiles.length, same: g.projectiles[0] === p };
  })();
`);
const flakObserverGuard = ev('flakObserverGuard');
t('наблюдатель без жетона не симулирует подрыв локально',
  flakObserverGuard.ok === false && flakObserverGuard.n === 1 && flakObserverGuard.same);

/* =====================================================================
   5. Ввод именно на нажатие и отрисовка
   ===================================================================== */
const mainSrc = src('js/main.js');
t('повторный подрыв вызывается из pointerdown до гейта фазы aim',
  /canvas\.addEventListener\('pointerdown'[\s\S]*?flakRunner\(\)[\s\S]*?if \(game\.phase !== 'aim'\) return;/.test(mainSrc) &&
  !/window\.addEventListener\('pointerup'[\s\S]*?flakRunner/.test(mainSrc));

ev(`
  globalThis.flakRender = (function () {
    const g = mkGame(); mkScene(g);
    const p = flyingFlak(g, 0);
    let err = null;
    try { g.drawProjectiles(g.ctx); } catch (e) { err = String(e); }
    return { err, kind: p.kind };
  })();
`);
const flakRender = ev('flakRender');
t('летящий флак отрисовывается без ошибок', flakRender.err === null && flakRender.kind === 'flak');

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exitCode = fail ? 1 : 0;
