/* Headless-проверка оружия «Травмат»: таблица/арсеналы, выстрел по отпусканию
   (fixedPow), резиновая пуля, откидка, ящики/вода, снапшоты и статистика.
   Грузит классические скрипты в vm без зависимостей; DOM/canvas — заглушки.
   Достоверность: на HEAD без этого изменения ввода ровно 5 FAIL / 51 PASS —
   остальные проверки независимые регрессии и канонические хоткеи; фичевые
   проверки падают без крашей. С фичей — 56 PASS, 0 FAIL. Отдельно проверен
   прямой путь reclaimToken для личного урона/MVP и остатка life MG/shotgun. */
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
const store = new Map();
const ctx = vm.createContext({
  console,
  fakeCtx,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => fakeCanvas,
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  },
  performance: { now: () => 0 },
  // reclaimToken в headless-стенде не открывает реальную сеть;
  // метод всё равно переключает жетон хоста, как в браузере.
  Net: { connected: false, send() {} },
});
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
}
const ev = expr => vm.runInContext(expr, ctx);
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);

/* ---------- общий стенд: ровная земля, управляемая вода/ящики ---------- */
vm.runInContext(`
  globalThis.TI = WEAPONS.findIndex(w => w.key === 'traumat');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.__solid = false; g.__water = false; g.__chips = []; g.__splashes = 0;
    g.terrain = {
      isSolid: (x, y) => g.__solid && y >= 600,
      groundY: (x, y0, win) => (g.__solid ? 600 : null),
      surfaceY: () => 600,
      explode: (x, y, r) => { g.__chips.push([x | 0, y | 0, r]); return { removed: 0, floods: [] }; },
      lavaProfile: () => ({ hw: 10, heights: new Array(21).fill(4) }),
    };
    // тот же порог, что у Game._inWater: маска воды начинается не раньше OCEAN_Y + 10
    g._inWater = (x, y) => g.__water && y >= OCEAN_Y + 10;
    g.spawnWaterSplashFx = () => { g.__splashes++; };
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.turnCount = 0; g.crateWait = 999;
    return g;
  };
  globalThis.mkScene = function (g, ex) {
    g.projectiles = []; g.crates = []; g.sprays = []; g.planes = [];
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    shooter.onGround = true;
    const enemy = mkCat(1, 0, ex === undefined ? 3200 : ex, 584, g.teamAmmo[1]);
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
`, ctx);

const TI = ev('TI');
const TW = ev('WEAPONS[TI]');

/* =====================================================================
   0. Независимые регрессии: они должны проходить и на HEAD без травмата.
   Фичевые проверки ниже намеренно падают на HEAD (достоверность теста),
   а эти проверки не дают новому тесту маскировать сломанную старую логику.
   ===================================================================== */
ev(`
  globalThis.regIndices = (function () {
    return { mg: WEAPONS.findIndex(w => w.key === 'mg'),
      shotgun: WEAPONS.findIndex(w => w.key === 'shotgun') };
  })();
  globalThis.regGun = (function () {
    const mg = WEAPONS.findIndex(w => w.key === 'mg');
    const shotgun = WEAPONS.findIndex(w => w.key === 'shotgun');
    return weaponHoldKind(WEAPONS[mg]) === 'gun' && weaponHoldKind(WEAPONS[shotgun]) === 'gun';
  })();
  globalThis.regFixed = (function () {
    const wi = WEAPONS.findIndex(w => w.key === 'fishgun');
    const a = mkGame(); mkScene(a); a.tryFire(0, 0, 15, wi);
    const b = mkGame(); mkScene(b); b.tryFire(0, 0, 100, wi);
    const pa = a.projectiles[0], pb = b.projectiles[0];
    return !!pa && !!pb && pa.vx === pb.vx && pa.vy === pb.vy && pa.vx === 1500;
  })();
  globalThis.regObserver = (function () {
    const host = mkGame(); mkScene(host); host.mode = 'host'; host.net.tokenToGuest = false;
    const wi = WEAPONS.findIndex(w => w.key === 'mg');
    host.tryFire(0, 0, 100, wi); host.updateSprays(0);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    const guest = mkGame(); mkScene(guest); guest.mode = 'guest'; guest.guestHasToken = false;
    guest.applySnapshot(snap);
    const p = guest.projectiles[0];
    const before = { x: p.x, fuse: p.fuse, sim: guest.isSim() };
    guest.update(1 / 60);
    return { before, after: { x: p.x, fuse: p.fuse }, token: guest.guestHasToken };
  })();
  globalThis.regRenderTrail = (function () {
    const g = mkGame(); mkScene(g);
    const wi = WEAPONS.findIndex(w => w.key === 'mg');
    g.tryFire(0, 0, 100, wi); g.updateSprays(0);
    g.selectedWeapon = wi; g.shooter.sitT = 1;
    g._updateShotTrail(1 / 60);
    const trail = g.shotPath.length;
    let err = null;
    try { g.drawProjectiles(fakeCtx); g.drawCat(fakeCtx, g.shooter); } catch (e) { err = String(e); }
    return { trail, err };
  })();
  globalThis.regOldSnap = (function () {
    const host = mkGame(); mkScene(host); host.mode = 'host';
    const wi = WEAPONS.findIndex(w => w.key === 'mg');
    host.tryFire(0, 0, 100, wi); host.updateSprays(0);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    for (const row of snap.p) row.length = 9; // формат старого хоста
    const obs = mkGame(); mkScene(obs); obs.mode = 'guest'; obs.guestHasToken = false;
    let err = null;
    try { obs.applySnapshot(snap); } catch (e) { err = String(e); }
    const p = obs.projectiles[0];
    return { err, kind: p && p.kind, ownerIdx: p && p.ownerIdx, life: p && p.life };
  })();
`);
const regIndices = ev('regIndices');
const regGun = ev('regGun');
const regFixed = ev('regFixed');
const regObserver = ev('regObserver');
const regRenderTrail = ev('regRenderTrail');
const regOldSnap = ev('regOldSnap');
t('регрессия: канонические индексы MG/shotgun не сдвинуты',
  regIndices.mg === 10 && regIndices.shotgun === 11);
t('регрессия: существующие MG/shotgun остаются в классе gun', regGun === true);
t('регрессия: fishgun fixedPow по-прежнему не зависит от силы', regFixed === true);
t('регрессия: наблюдатель без жетона экстраполирует обычную пулю MG',
  regObserver.before.sim === false && regObserver.token === false &&
  regObserver.after.fuse === regObserver.before.fuse && regObserver.after.x > regObserver.before.x);
t('регрессия: обычная пуля MG не оставляет шлейф и отрисовывается',
  regRenderTrail.trail === 0 && regRenderTrail.err === null);
t('регрессия: старый 9-полевый снапшот пули совместим',
  regOldSnap.err === null && regOldSnap.kind === 'bullet' &&
  regOldSnap.ownerIdx === undefined && regOldSnap.life === undefined);

/* =====================================================================
   1. Таблица, порядок дока и арсеналы
   ===================================================================== */
t('травмат в таблице: имя, урон 10, fixedPow и резиновая конфигурация',
  !!TW && TW.name === 'Травмат' && TW.dmg === 10 && TW.fixedPow === 1 &&
  TW.minV === 900 && TW.maxV === 900 && TW.radius === 0 &&
  TW.traumat && TW.traumat.knock === 420 && TW.traumat.lift === 180 && TW.traumat.life === 0.75);
t('индексы существующих оружий не сдвинуты после добавления новых в конец',
  ev(`TI === 36 && WEAPONS.findIndex(w => w.key === 'mg') === 10 && WEAPONS.findIndex(w => w.key === 'shotgun') === 11 && WEAPONS.findIndex(w => w.key === 'flak') === 37 && WEAPONS[WEAPONS.length - 1].key === 'jetpack'`));
t('dockBefore: в доке травмат непосредственно перед пулемётом',
  ev(`TI >= 0 && WEAPONS[TI].dockBefore === 'mg'`));
t('конфиг травмата переживает JSON round-trip для гостя',
  ev(`(() => { if (TI < 0) return false; const w = JSON.parse(JSON.stringify(WEAPONS[TI])); return w.traumat.knock === 420 && w.traumat.life === 0.75 && w.dockBefore === 'mg'; })()`));
t('арсеналы: min/std/rich/unlim = 1/3/3/∞',
  ev(`arsenalAmmo('min')[TI] === 1 && arsenalAmmo('std')[TI] === 3 && arsenalAmmo('rich')[TI] === 3 && arsenalAmmo('unlim')[TI] === Infinity`));
t('травмат попадает в обычный пул ящиков (конечный, не build/secret)',
  ev(`(() => {
    const g = mkGame();
    const pool = WEAPONS.map((w, i) => i).filter(i => WEAPONS[i].ammo !== Infinity && !WEAPONS[i].build && !WEAPONS[i].secret);
    const at = pool.indexOf(TI);
    if (at < 0) return false;
    const old = Math.random;
    Math.random = () => (at + 0.5) / pool.length;
    const wi = g._rollCrateWeapon();
    Math.random = old;
    return wi === TI;
  })()`));
t('оружие в лапах: травмат относится к классу gun',
  ev(`weaponHoldKind(WEAPONS[TI]) === 'gun'`));

/* =====================================================================
   2. Выстрел: fixedPow не зависит от силы, заряд и статистика
   ===================================================================== */
ev(`
  globalThis.shot1 = (function () {
    if (TI < 0) return { ok: false, before: 0, after: 0, phase: '', retreat: 0,
      shots: 0, wstats: 0, p: null, event: null };
    const g = mkGame(); mkScene(g);
    const before = g.teamAmmo[0][TI];
    const ok = g.tryFire(0, 0, 15, TI);
    const p = g.projectiles[g.projectiles.length - 1];
    return { ok, before, after: g.teamAmmo[0][TI], phase: g.phase, retreat: g.retreatT,
      shots: g.stats.shots[0], wstats: wstatsLoad()[TI], p: p && {
        kind: p.kind, w: p.w, vx: p.vx, vy: p.vy, fuse: p.fuse, life: p.life,
        owner: p.owner, ownerIdx: p.ownerIdx,
      }, event: g.net.pendingEvents.find(e => e.k === 'shot') };
  })();
`);
const shot1 = ev('shot1');
t('tryFire травмата успешен: один снаряд kind bullet с авторством',
  shot1.ok === true && !!shot1.p && shot1.p.kind === 'bullet' && shot1.p.w === TI &&
  shot1.p.owner === 0 && shot1.p.ownerIdx === 0);
t('fixedPow: сила 15 и 100 дают одинаковую скорость 900',
  !!shot1.p && shot1.p.vx === 900 && shot1.p.vy === 0 && ev(`(() => {
    if (TI < 0) return false;
    const a = mkGame(); mkScene(a); a.tryFire(0, 0, 15, TI);
    const b = mkGame(); mkScene(b); b.tryFire(0, 0, 100, TI);
    const pa = a.projectiles[0], pb = b.projectiles[0];
    return pa.vx === pb.vx && pa.vy === pb.vy;
  })()`));
t('выстрел открывает flight и окно отхода, не требует зарядки',
  shot1.phase === 'flight' && shot1.retreat > 0);
t('заряд списан ровно на один выстрел', shot1.before === 3 && shot1.after === 2);
t('выстрел и личная статистика учтены', shot1.shots === 1 && shot1.wstats === 1);
t('событие shot несёт отдачу и звук пистолета',
  !!shot1.event && shot1.event.rc === 1 && shot1.event.snd === 'g' && shot1.event.hv === 0);

/* =====================================================================
   3. Прямое попадание: урон 10 и сильная откидка, без кратера
   ===================================================================== */
ev(`
  globalThis.hit1 = (function () {
    if (TI < 0) return { hp: 100, alive: true, vx: 0, vy: 0, ground: true,
      shooterDmg: 0, teamDmg: 0, chips: 0, ops: 0, rubber: false };
    const g = mkGame(); const { shooter, enemy } = mkScene(g, 560);
    g.tryFire(0, 0, 100, TI);
    for (let i = 0; i < 8 && g.projectiles.length; i++) g.updateProjectiles(1 / 60);
    return { hp: enemy.hp, alive: enemy.alive, vx: enemy.vx, vy: enemy.vy, ground: enemy.onGround,
      shooterDmg: shooter.dmg, teamDmg: g.stats.dmg[0], chips: g.__chips.length,
      ops: g.net.pendingOps.length, rubber: g.net.pendingEvents.some(e => e.k === 'rubber') };
  })();
`);
const hit1 = ev('hit1');
t('прямое попадание: ровно 10 урона', hit1.hp === 90 && hit1.shooterDmg === 10 && hit1.teamDmg === 10);
t('сильная откидка: vx +420, vy −180, кот оторван от земли',
  hit1.vx === 420 && hit1.vy === -180 && hit1.ground === false);
t('попадание не создаёт взрыв/кратер и сетевую операцию о грунте',
  TI >= 0 && hit1.chips === 0 && hit1.ops === 0);
t('попадание публикует событие rubber для наблюдателя', hit1.rubber === true);

/* =====================================================================
   4. Грунт, вода и ящики
   ===================================================================== */
ev(`
  globalThis.ground1 = (function () {
    if (TI < 0) return { gone: false, chips: 0, ops: 0, rubber: false };
    const g = mkGame(); g.__solid = true; g.cats = []; g.crates = [];
    const p = { kind: 'bullet', w: TI, x: 500, y: 590, vx: 0, vy: 900,
      fuse: 0.75, life: 0.75, owner: 0, ownerIdx: 0, t: 0, st: 0 };
    const gone = g.updateRubberBullet(p, WEAPONS[TI], 1 / 60);
    return { gone, chips: g.__chips.length, ops: g.net.pendingOps.length,
      rubber: g.net.pendingEvents.some(e => e.k === 'rubber') };
  })();
`);
const ground1 = ev('ground1');
t('грунт: пуля гаснет puff-ом, не разбирая землю',
  ground1.gone === true && ground1.chips === 0 && ground1.ops === 0 && ground1.rubber === true);

ev(`
  globalThis.water1 = (function () {
    if (TI < 0) return { gone: false, frames: 0, splashes: 0, chips: 0, splashEvent: false };
    const g = mkGame(); g.__water = true; g.cats = []; g.crates = [];
    const p = { kind: 'bullet', w: TI, x: 500, y: 1070, vx: 0, vy: 900,
      fuse: 0.75, life: 0.75, owner: 0, ownerIdx: 0, t: 0, st: 0 };
    let gone = false, frames = 0;
    for (let i = 0; i < 4 && !gone; i++) {
      gone = g.updateRubberBullet(p, WEAPONS[TI], 1 / 60);
      frames++;
    }
    return { gone, frames, splashes: g.__splashes, chips: g.__chips.length,
      splashEvent: g.net.pendingEvents.some(e => e.k === 'splash') };
  })();
`);
const water1 = ev('water1');
t('вода: пуля тонет с всплеском и без взрыва/кратера',
  water1.gone === true && water1.frames > 1 && water1.splashes === 1 && water1.splashEvent === true && water1.chips === 0);

ev(`
  globalThis.crateHit1 = (function () {
    if (TI < 0) return { gone: false, hit: -1, left: 0 };
    const g = mkGame(); g.cats = [];
    g.crates = [{ x: 530, y: 580, landed: true, w: TI }];
    let hit = -1;
    g.crateBoom = i => { hit = i; g.crates.splice(i, 1); };
    const p = { kind: 'bullet', w: TI, x: 500, y: 580, vx: 900, vy: 0,
      fuse: 0.75, life: 0.75, owner: 0, ownerIdx: 0, t: 0, st: 0 };
    const gone = g.updateRubberBullet(p, WEAPONS[TI], 1 / 60);
    return { gone, hit, left: g.crates.length };
  })();
`);
const crateHit1 = ev('crateHit1');
t('ящик: резиновая пуля детонирует содержимое и исчезает',
  crateHit1.gone === true && crateHit1.hit === 0 && crateHit1.left === 0);

ev(`
  globalThis.crateContent1 = (function () {
    if (TI < 0) return { hp: 100, taken: 0, dmg0: 0, dmg1: 0, left: 0, rubber: false };
    const g = mkGame(); const { enemy } = mkScene(g, 580);
    g.crates = [{ x: 560, y: 580, landed: true, w: TI }];
    g.crateBoom(0);
    return { hp: enemy.hp, taken: enemy.dmgTaken, dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1],
      left: g.crates.length, rubber: g.net.pendingEvents.some(e => e.k === 'rubber') };
  })();
`);
const crateContent1 = ev('crateContent1');
t('содержимое ящика с травматом бьёт как среда: урон есть, авторства нет',
  crateContent1.hp === 90 && crateContent1.taken === 10 && crateContent1.dmg0 === 0 && crateContent1.dmg1 === 0 &&
  crateContent1.left === 0 && crateContent1.rubber === true);

/* =====================================================================
   5. Снапшоты и передача жетона: жизнь пули не сбрасывается
   ===================================================================== */
ev(`
  globalThis.net1 = (function () {
    if (TI < 0) return { received: { token: false, n: 0, kind: null, fuse: undefined,
      life: undefined, ownerIdx: undefined, fields: 9 }, afterTick: undefined, hostFuse: undefined };
    const host = mkGame(); mkScene(host); host.mode = 'host'; host.net.tokenToGuest = true;
    host.tryFire(0, 0, 100, TI);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    const guest = mkGame(); mkScene(guest); guest.mode = 'guest'; guest.guestHasToken = false;
    guest.applySnapshot(snap);
    const received = { token: guest.guestHasToken, n: guest.projectiles.length,
      kind: guest.projectiles[0] && guest.projectiles[0].kind,
      fuse: guest.projectiles[0] && guest.projectiles[0].fuse,
      life: guest.projectiles[0] && guest.projectiles[0].life,
      ownerIdx: guest.projectiles[0] && guest.projectiles[0].ownerIdx,
      fields: snap.p[0].length };
    guest.updateProjectiles(1 / 60);
    const afterTick = guest.projectiles[0] && guest.projectiles[0].fuse;
    const back = JSON.parse(JSON.stringify(guest.buildSnapshot()));
    host.applySnapshot(back);
    return { received, afterTick, hostFuse: host.projectiles[0] && host.projectiles[0].fuse };
  })();
`);
const net1 = ev('net1');
t('снапшот: пуля восстанавливается kind bullet, автор и остаток life едут в опциональных полях',
  net1.received.n === 1 && net1.received.kind === 'bullet' && net1.received.fields === 11 && net1.received.ownerIdx === 0);
t('передача жетона: гость получает жетон и остаток жизни пули',
  net1.received.token === true && net1.received.fuse > 0 && net1.received.life === net1.received.fuse);
t('остаток жизни не округляется до десятых при передаче симуляции',
  Math.abs(net1.received.fuse - 0.75) < 1e-9 &&
  Math.abs(net1.afterTick - (0.75 - 1 / 60)) < 1e-9 &&
  Math.abs(net1.hostFuse - net1.afterTick) < 1e-9);
t('после тика жизнь не сбрасывается, а обратный снапшот сохраняет остаток',
  net1.afterTick < net1.received.fuse && net1.hostFuse === net1.afterTick);

/* Авторство и личная статистика должны пережить передачу жетона: без 10-го
   поля ownerIdx команда получала бы урон, а кот-стрелок — нет. */
ev(`
  globalThis.netStats1 = (function () {
    if (TI < 0) return { ownerIdx: undefined, hp: 100, shooterDmg: 0, teamDmg: 0, fields: 9 };
    const host = mkGame(); mkScene(host, 560);
    host.mode = 'host'; host.net.tokenToGuest = true;
    host.tryFire(0, 0, 100, TI);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    const guest = mkGame(); mkScene(guest, 560);
    guest.mode = 'guest'; guest.guestHasToken = false;
    guest.applySnapshot(snap);
    const ownerIdx = guest.projectiles[0] && guest.projectiles[0].ownerIdx;
    for (let i = 0; i < 8 && guest.projectiles.length; i++) guest.updateProjectiles(1 / 60);
    return { ownerIdx, hp: guest.enemy.hp, shooterDmg: guest.shooter.dmg,
      teamDmg: guest.stats.dmg[0], fields: snap.p[0].length };
  })();
`);
const netStats1 = ev('netStats1');
t('передача жетона сохраняет автора: личный урон и MVP не теряются',
  netStats1.ownerIdx === 0 && netStats1.hp === 90 && netStats1.shooterDmg === 10 &&
  netStats1.teamDmg === 10 && netStats1.fields === 11);

/* У обычных пуль MG/дроби life раньше не ехал в снапшот. Проверяем провод
   для обоих типов: остаток не должен сбрасываться при пересборке снаряда. */
ev(`
  globalThis.bulletLife1 = (function () {
    if (TI < 0) return { mg: null, shotgun: null };
    const out = {};
    for (const key of ['mg', 'shotgun']) {
      const g = mkGame(); mkScene(g);
      const wi = WEAPONS.findIndex(w => w.key === key);
      g.tryFire(0, 0, 100, wi);
      if (key === 'mg') g.updateSprays(0);
      const p = g.projectiles[0];
      p.life = 0.37;
      const snap = JSON.parse(JSON.stringify(g.buildSnapshot()));
      const guest = mkGame(); mkScene(guest); guest.mode = 'guest';
      guest.applySnapshot(snap);
      out[key] = { wire: snap.p[0][10], life: guest.projectiles[0].life,
        fields: snap.p[0].length };
    }
    return out;
  })();
`);
const bulletLife1 = ev('bulletLife1');
t('MG и дробь сохраняют остаток life через снапшот',
  !!bulletLife1.mg && !!bulletLife1.shotgun &&
  bulletLife1.mg.wire === 0.37 && bulletLife1.mg.life === 0.37 && bulletLife1.mg.fields === 11 &&
  bulletLife1.shotgun.wire === 0.37 && bulletLife1.shotgun.life === 0.37 && bulletLife1.shotgun.fields === 11);

/* Прямой путь сторожа хоста: гость симулирует выстрел, хост принимает его
   снапшот ПОКА жетон у гостя, затем reclaimToken забирает симуляцию обратно.
   Это не тот же провод host -> guest, что выше: здесь проверяем продолжение
   полёта и авторство уже ПОСЛЕ возврата жетона. */
ev(`
  globalThis.reclaimStats1 = (function () {
    if (TI < 0) return { fired: false, err: 'нет traumat' };
    try {
      const host = mkGame(); mkScene(host, 560);
      host.mode = 'host'; host.net.tokenToGuest = true;
      host.turnTeam = 1; host.turnIdx = 0;
      const guest = mkGame(); mkScene(guest, 560);
      guest.mode = 'guest'; guest.guestHasToken = true;
      guest.turnTeam = 1; guest.turnIdx = 0;
      const fired = guest.tryFire(1, Math.PI, 100, TI);
      guest.updateProjectiles(1 / 60); // пуля ещё в полёте, до попадания
      const snap = JSON.parse(JSON.stringify(guest.buildSnapshot()));
      host.handleNetMsg(snap); // хост принимает снапшот гостя по жетону
      const received = host.projectiles[0] && {
        ownerIdx: host.projectiles[0].ownerIdx, life: host.projectiles[0].life,
      };
      host.reclaimToken(); // сторож: симуляция возвращается хосту
      const tokenAfter = host.net.tokenToGuest;
      for (let i = 0; i < 4 && host.projectiles.length; i++) host.updateProjectiles(1 / 60);
      return { fired, received, tokenAfter, hp: host.shooter.hp,
        shooterDmg: host.enemy.dmg, teamDmg: host.stats.dmg[1],
        remaining: host.projectiles.length };
    } catch (e) { return { fired: false, err: String(e) }; }
  })();
`);
const reclaimStats1 = ev('reclaimStats1');
t('reclaimToken: после возврата жетона травмат сохраняет личный урон/MVP',
  reclaimStats1.fired === true && reclaimStats1.tokenAfter === false &&
  !!reclaimStats1.received && reclaimStats1.received.ownerIdx === 0 &&
  reclaimStats1.hp === 90 && reclaimStats1.shooterDmg === 10 && reclaimStats1.teamDmg === 10);

ev(`
  globalThis.reclaimBullets1 = (function () {
    const out = {};
    for (const key of ['mg', 'shotgun']) {
      try {
        const host = mkGame(); mkScene(host);
        host.mode = 'host'; host.net.tokenToGuest = true;
        host.turnTeam = 1; host.turnIdx = 0;
        const guest = mkGame(); mkScene(guest);
        guest.mode = 'guest'; guest.guestHasToken = true;
        guest.turnTeam = 1; guest.turnIdx = 0;
        const wi = WEAPONS.findIndex(w => w.key === key);
        const fired = guest.tryFire(1, Math.PI, 100, wi);
        if (key === 'mg') guest.updateSprays(0);
        guest.updateProjectiles(1 / 60);
        const guestLife = guest.projectiles[0] && guest.projectiles[0].life;
        const snap = JSON.parse(JSON.stringify(guest.buildSnapshot()));
        host.handleNetMsg(snap);
        const receivedLife = host.projectiles[0] && host.projectiles[0].life;
        host.reclaimToken();
        const afterReclaimLife = host.projectiles[0] && host.projectiles[0].life;
        if (host.projectiles[0]) host.updateProjectiles(1 / 60);
        const nextLife = host.projectiles[0] && host.projectiles[0].life;
        out[key] = { fired, guestLife, receivedLife, afterReclaimLife, nextLife,
          token: host.net.tokenToGuest, fields: snap.p[0] && snap.p[0].length };
      } catch (e) { out[key] = { err: String(e) }; }
    }
    return out;
  })();
`);
const reclaimBullets1 = ev('reclaimBullets1');
t('reclaimToken: MG и дробь не сбрасывают остаток life при возврате жетона',
  !!reclaimBullets1.mg && !!reclaimBullets1.shotgun &&
  reclaimBullets1.mg.fired === true && reclaimBullets1.shotgun.fired === true &&
  reclaimBullets1.mg.guestLife > 0 && reclaimBullets1.shotgun.guestLife > 0 &&
  reclaimBullets1.mg.receivedLife === reclaimBullets1.mg.guestLife &&
  reclaimBullets1.shotgun.receivedLife === reclaimBullets1.shotgun.guestLife &&
  reclaimBullets1.mg.afterReclaimLife === reclaimBullets1.mg.guestLife &&
  reclaimBullets1.shotgun.afterReclaimLife === reclaimBullets1.shotgun.guestLife &&
  reclaimBullets1.mg.nextLife < reclaimBullets1.mg.guestLife &&
  reclaimBullets1.shotgun.nextLife < reclaimBullets1.shotgun.guestLife &&
  reclaimBullets1.mg.token === false && reclaimBullets1.shotgun.token === false &&
  reclaimBullets1.mg.fields === 11 && reclaimBullets1.shotgun.fields === 11);

/* Отдельно проверяем сторону наблюдателя: пока жетон у хоста (tk:0), гость
   только экстраполирует позицию, но НЕ вычитает жизнь пули и не двигает её
   physics-шагом. После tk:1 выше уже можно вызывать updateProjectiles. */
ev(`
  globalThis.observer1 = (function () {
    if (TI < 0) return { before: { sim: true, x: 0, y: 0, fuse: 0 },
      after: { x: 0, y: 0, fuse: 0 }, token: false };
    const host = mkGame(); mkScene(host); host.mode = 'host'; host.net.tokenToGuest = false;
    host.tryFire(0, 0, 100, TI);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    const guest = mkGame(); mkScene(guest); guest.mode = 'guest'; guest.guestHasToken = false;
    guest.applySnapshot(snap);
    const p = guest.projectiles[0];
    const before = { x: p.x, y: p.y, fuse: p.fuse, sim: guest.isSim() };
    guest.update(1 / 60); // реальный путь update(): isSim() false → updateGuest, не updateProjectiles
    return { before, after: { x: p.x, y: p.y, fuse: p.fuse }, token: guest.guestHasToken };
  })();
`);
const observer1 = ev('observer1');
t('наблюдатель без жетона не симулирует пулю: только экстраполяция позиции',
  observer1.before.sim === false && observer1.token === false &&
  observer1.after.fuse === observer1.before.fuse &&
  observer1.after.x > observer1.before.x && observer1.after.y === observer1.before.y);

/* =====================================================================
   6. ИИ и отрисовка
   ===================================================================== */
ev(`
  globalThis.ai1 = (function () {
    if (TI < 0) return { nearA: 0, nearB: 1, farD: 0, life: 0 };
    const g = mkGame(); const { shooter, enemy } = mkScene(g, 700);
    const w = WEAPONS[TI];
    const nearA = g.simShotDistance(shooter, enemy, 0, 10, w);
    const nearB = g.simShotDistance(shooter, enemy, 0, 100, w);
    const far = mkCat(1, 0, 5000, 584, null);
    const farD = g.simShotDistance(shooter, far, 0, 100, w);
    return { nearA, nearB, farD, life: w.traumat.life };
  })();
`);
const ai1 = ev('ai1');
t('ИИ: fixedPow использует maxV независимо от переданной силы',
  ai1.nearA === ai1.nearB);
t('ИИ: баллистика ограничена временем жизни резиновой пули',
  ai1.farD > 1000 && ai1.life === 0.75);

let renderError = null;
try {
  ev(`(() => {
    const g = mkGame(); mkScene(g); g.tryFire(0, 0, 100, TI);
    g.selectedWeapon = TI; g.shooter.sitT = 1;
    g.drawProjectiles(fakeCtx); g.drawCat(fakeCtx, g.shooter);
    return true;
  })()`);
} catch (e) { renderError = e; }
t('отрисовка: резиновая пуля и отдельная модель пистолета в лапах без ошибок', TI >= 0 && renderError === null);

ev(`
  globalThis.trail1 = (function () {
    if (TI < 0) return { n: -1 };
    const g = mkGame(); mkScene(g);
    g.tryFire(0, 0, 100, TI);
    g._updateShotTrail(1 / 60);
    return { n: g.shotPath.length };
  })();
`);
const trail1 = ev('trail1');
t('травмат не оставляет шлейф «памяти выстрела», как пули MG/дроби',
  trail1.n === 0);

/* =====================================================================
   7. Структура UI: отдельная иконка и мгновенный ввод мышью/тачем
   ===================================================================== */
const mainSrc = src('js/main.js');
const renderSrc = src('js/render.js');

/* Выполняем сам weaponDockOrder, а не копируем его логику в тест: проверяем
   фактический порядок ячеек и неизменность остальных индексов таблицы. */
const dockOrderStart = mainSrc.indexOf('function weaponDockOrder()');
const dockOrderEnd = mainSrc.indexOf('\nfunction buildWeaponDock()', dockOrderStart);
const dockOrderSrc = dockOrderStart >= 0 && dockOrderEnd > dockOrderStart
  ? mainSrc.slice(dockOrderStart, dockOrderEnd) : '';
if (dockOrderSrc) vm.runInContext(dockOrderSrc, ctx, { filename: 'main-dock-order.js' });
t('фактический порядок дока: травмат сразу перед пулемётом, остальные индексы на месте',
  !!dockOrderSrc && ev(`(() => {
    const order = weaponDockOrder();
    const ti = order.indexOf(TI);
    const mg = WEAPONS.findIndex(w => w.key === 'mg');
    const canonicalWithoutTraumat = WEAPONS.map((w, i) => i).filter(i => i !== TI).join(',');
    return order.length === WEAPONS.length && new Set(order).size === order.length &&
      ti >= 0 && order[ti + 1] === mg &&
      order.filter(i => i !== TI).join(',') === canonicalWithoutTraumat;
  })()`));

t('main.js: отдельная SVG-иконка травмата',
  /const TRAUMAT_SVG =/.test(mainSrc) && /if \(w\.traumat\) return '<img'/.test(mainSrc));
t('main.js: fixedPow не стреляет на pointerdown, а отпускание даёт pw=100',
  TI >= 0 && !/if \(WEAPONS\[game\.selectedWeapon\]\.fixedPow\) \{[\s\S]{0,500}?game\.tryFire\(game\.turnTeam, game\.aim\.angle, 100, game\.selectedWeapon\)/.test(mainSrc) &&
  /const shotPower = w && w\.fixedPow \? 100 : Math\.max\(MIN_POWER, power\)/.test(mainSrc));
t('main.js: тач также распознаёт fixedPow как оружие одного тапа',
  TI >= 0 && /wsel\.swap \|\| wsel\.build \|\| wsel\.pointer \|\| wsel\.fixedPow/.test(mainSrc));
t('main.js: док использует отдельный порядок и кнопки по индексам таблицы',
  /function weaponDockOrder\(\)/.test(mainSrc) && /wdockButtons\[i\] = b/.test(mainSrc) && /const item = wdockButtons\[i\]/.test(mainSrc));
t('render.js: отдельная векторная модель пистолета и резиновой пули',
  /if \(w\.traumat\) \{/.test(renderSrc) && /p\.kind === 'bullet' && w\.traumat/.test(renderSrc));

/* =====================================================================
   8. Поведение ввода: выполняем реальные обработчики main.js в лёгком
   DOM-стенде. Это не regex-проверка: fixedPow не стреляет на pointerdown,
   а стреляет на pointerup; тач один тап отпускает фиксированную силу.
   ===================================================================== */
const pointerDownStart = mainSrc.indexOf("canvas.addEventListener('pointerdown'");
const pointerDownEnd = mainSrc.indexOf('\n/* Правый клик', pointerDownStart);
const pointerDownSrc = pointerDownStart >= 0 && pointerDownEnd > pointerDownStart
  ? mainSrc.slice(pointerDownStart, pointerDownEnd) : '';

function makePointerHarness(pointerType, sim) {
  const listeners = {};
  const winListeners = {};
  const shots = [];
  const sent = [];
  const cat = { alive: true, lockT: 0 };
  const game = {
    terrain: {}, state: 'playing', phase: 'aim', mode: sim ? 'hotseat' : 'guest',
    selectedWeapon: TI, turnTeam: 0, cam: { x: 0, y: 0 },
    aim: { angle: 0, charging: false, power: 0, screen: { x: 400, y: 300 } },
    activeCat: () => cat,
    canLocalControl: () => true,
    isSim: () => sim,
    tryFire: (...args) => { shots.push(args); return true; },
  };
  const dock = { classList: { remove() {} } };
  const canvas = {
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    setPointerCapture() {},
  };
  const inputCtx = vm.createContext({
    console,
    WEAPONS: ev('WEAPONS'),
    game,
    canvas,
    window: { addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); } },
    Sfx: { ensure() {} },
    lastPtrTouch: pointerType !== 'mouse',
    touchGest: null,
    tapArmedUntil: 0,
    TAP_ARM_MS: 1200, TOUCH_SLOP: 10, TOUCH_TAP_MS: 250,
    performance: { now: () => 1000 },
    isTouchPtr: e => !!(e.pointerType && e.pointerType !== 'mouse'),
    updateAimFromPointer: () => { game.aim.angle = 0; },
    toWorld: e => ({ x: e.clientX, y: e.clientY }),
    clampAimPoint: w => w,
    Net: { connected: !sim, send: msg => sent.push(msg) },
    $: () => dock,
    toast() {},
  });
  vm.runInContext(pointerDownSrc, inputCtx, { filename: 'main-pointer-input.js' });
  return { inputCtx, listeners, winListeners, shots, sent, game };
}

function pointerEvent(pointerType) {
  return {
    button: 0, pointerType, pointerId: 1, clientX: 400, clientY: 300,
    preventDefault() {},
  };
}

function firePointerDown(h, pointerType) {
  const event = pointerEvent(pointerType);
  for (const fn of h.listeners.pointerdown || []) fn(event);
}

function firePointerUp(h, pointerType) {
  const event = pointerEvent(pointerType);
  for (const fn of h.winListeners.pointerup || []) fn(event);
}

function firePointerCancel(h, pointerType) {
  const event = pointerEvent(pointerType);
  for (const fn of h.winListeners.pointercancel || []) fn(event);
}

if (TI >= 0 && pointerDownSrc) {
  const mouseInput = makePointerHarness('mouse', true);
  firePointerDown(mouseInput, 'mouse');
  t('мышь: fixedPow не стреляет на pointerdown, а удерживает кнопку',
    mouseInput.shots.length === 0 && mouseInput.game.aim.charging === true);
  firePointerUp(mouseInput, 'mouse');
  t('мышь: fixedPow стреляет на pointerup с силой 100',
    mouseInput.shots.length === 1 && mouseInput.shots[0][2] === 100 &&
    mouseInput.shots[0][3] === TI && mouseInput.game.aim.charging === false);

  const cancelInput = makePointerHarness('mouse', true);
  firePointerDown(cancelInput, 'mouse');
  firePointerCancel(cancelInput, 'mouse');
  firePointerUp(cancelInput, 'mouse');
  t('мышь: pointercancel отменяет fixedPow и последующий pointerup не стреляет',
    cancelInput.shots.length === 0 && cancelInput.game.aim.charging === false &&
    cancelInput.game.aim.power === 0);

  const touchInput = makePointerHarness('touch', true);
  firePointerDown(touchInput, 'touch');
  t('тач: fixedPow не требует предварительного взвода и ждёт отпускания',
    touchInput.shots.length === 0 && touchInput.game.aim.charging === true &&
    touchInput.inputCtx.touchGest && touchInput.inputCtx.touchGest.mode === 'fire');
  firePointerUp(touchInput, 'touch');
  t('тач: один тап отпускает fixedPow с силой 100',
    touchInput.shots.length === 1 && touchInput.shots[0][2] === 100 &&
    touchInput.game.aim.charging === false);

  const guestInput = makePointerHarness('mouse', false);
  firePointerDown(guestInput, 'mouse');
  t('гость без жетона: pointerdown не отправляет выстрел',
    guestInput.sent.length === 0 && guestInput.game.aim.charging === true);
  firePointerUp(guestInput, 'mouse');
  t('гость без жетона: pointerup отправляет хосту fire с pw=100 и индексом травмата',
    guestInput.sent.length === 1 && guestInput.sent[0].k === 'fire' &&
    guestInput.sent[0].pw === 100 && guestInput.sent[0].w === TI &&
    guestInput.game.aim.charging === false);
} else {
  t('мышь: fixedPow не стреляет на pointerdown, а удерживает кнопку', false);
  t('мышь: fixedPow стреляет на pointerup с силой 100', false);
  t('мышь: pointercancel отменяет fixedPow и последующий pointerup не стреляет', false);
  t('тач: fixedPow не требует предварительного взвода и ждёт отпускания', false);
  t('тач: один тап отпускает fixedPow с силой 100', false);
  t('гость без жетона: pointerdown не отправляет выстрел', false);
  t('гость без жетона: pointerup отправляет хосту fire с pw=100 и индексом травмата', false);
}

/* =====================================================================
   9. Горячие клавиши: Q/E идут по ПОКАЗУЕМОМУ порядку дока, цифры 1–9 — по
   логическим рядам, а Shift+9 и 0 сохраняют старые прямые индексы WEAPONS.
   ===================================================================== */
const keyDownStart = mainSrc.lastIndexOf("window.addEventListener('keydown'");
const keyDownEnd = mainSrc.indexOf("\nwindow.addEventListener('keyup'", keyDownStart);
const keyDownSrc = keyDownStart >= 0 && keyDownEnd > keyDownStart
  ? mainSrc.slice(keyDownStart, keyDownEnd) : '';

function makeKeyHarness(selected) {
  const listeners = {};
  const game = {
    paused: false, state: 'playing', phase: 'aim', mode: 'hotseat',
    cats: [], selectedWeapon: selected, turnTeam: 0,
    aim: { charging: false, power: 0 },
    canLocalControl: () => true,
    invCat: () => null,
    jetpackMode: () => false,
  };
  const keyCtx = vm.createContext({
    console,
    WEAPONS: ev('WEAPONS'),
    WEAPON_GROUPS: ev('WEAPON_GROUPS'),
    game,
    window: { addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); } },
    Sfx: { ensure() {} },
    keysDown: new Set(),
    updateBeamSpin() {}, updateBugSteer() {}, applyJetpackInput() {}, applyKeyDir() {},
    selectWeapon(i) { game.selectedWeapon = i; },
    Net: { connected: false },
    toast() {}, togglePause() {}, toggleMuteUI() {},
  });
  vm.runInContext(dockOrderSrc, keyCtx, { filename: 'main-dock-order.js' });
  vm.runInContext(keyDownSrc, keyCtx, { filename: 'main-keydown.js' });
  return { keyCtx, listeners, game };
}

function fireKey(h, code, shiftKey) {
  const event = { code, repeat: false, shiftKey: !!shiftKey, target: { tagName: 'DIV' }, preventDefault() {} };
  for (const fn of h.listeners.keydown || []) fn(event);
}

if (TI >= 0 && dockOrderSrc && keyDownSrc) {
  const keyQ = makeKeyHarness(10); // пулемёт: предыдущая ячейка в доке — травмат
  fireKey(keyQ, 'KeyQ');
  t('Q/E: Q от пулемёта ведёт к травмату по фактическому порядку дока',
    keyQ.game.selectedWeapon === TI);

  const keyE = makeKeyHarness(TI);
  fireKey(keyE, 'KeyE');
  t('Q/E: E от травмата ведёт к пулемёту, индексы таблицы не меняются',
    keyE.game.selectedWeapon === 10);
} else {
  t('Q/E: Q от пулемёта ведёт к травмату по фактическому порядку дока', false);
  t('Q/E: E от травмата ведёт к пулемёту, индексы таблицы не меняются', false);
}

/* Цифры 1–9 — логические ряды; Shift+9 и 0/Shift+0 — старые прямые
   хоткеи таблицы. Проверяем реальный keydown, а не копию его логики. */
if (keyDownSrc) {
  const digits = makeKeyHarness(0);
  const arty = ev('WEAPONS.findIndex(w => w.key === "arty")');
  const railgun = ev('WEAPONS.findIndex(w => w.key === "railgun")');
  fireKey(digits, 'Digit9');
  const digit9 = digits.game.selectedWeapon;
  fireKey(digits, 'Digit9');
  const digit9Again = digits.game.selectedWeapon;
  fireKey(digits, 'Digit9', true);
  const shift9 = digits.game.selectedWeapon;
  fireKey(digits, 'Digit0');
  const digit0 = digits.game.selectedWeapon;
  fireKey(digits, 'Digit1');
  const digit1 = digits.game.selectedWeapon;
  t('цифры: 9 листает девятый ряд, Shift+9 и 0 — старые индексы',
    digit9 === arty && digit9Again === railgun &&
    shift9 === 8 && digit0 === 9 && digit1 === 0);
} else {
  t('цифры: 9 листает девятый ряд, Shift+9 и 0 — старые индексы', false);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
