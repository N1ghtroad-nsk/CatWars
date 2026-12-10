/* Headless-структурная проверка разделения game.js на файлы-подсистемы.
   Что проверяет:
   - порядок загрузки js/*.js ЧИТАЕТСЯ из index.html (peerjs CDN отсечён;
     main.js в vm не грузится — ему нужен полный DOM) и файлы реально грузятся
     в этом порядке (DOM-заглушки, как в dev/test-railgun.js);
   - каждый перенесённый метод живёт в Game.prototype (расширение через
     Object.assign работает) и БОЛЬШЕ НЕ определён в game.js (дубль был бы
     молча затёрт Object.assign и всплыл бы только в браузере);
   - файл-расширение стоит в index.html ПОСЛЕ game.js;
   - мини-смоук: перенесённые методы вызываются на настоящем Game (частицы,
     флоатеры, сундук, птицы, эффекты рейлгана/затопления, тост-хелперы),
     массивы визуала истощаются update-методами, кадр update() проходит. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const root = path.join(__dirname, '..');

// ---- карта файлов-расширений: файл → перенесённые методы ----
const EXT = {
  'fx.js': [
    'spawnParticles', 'spawnExplosionFx', 'spawnMilkFx', 'spawnDeathFx', 'spawnConfetti',
    'spawnDrownFx', 'spawnLandFx', 'spawnMuzzleFx', 'spawnBeamFx', 'spawnWaterSplashFx',
    'spawnZapFx', '_railFx', '_floodFx', 'addFloater', 'updateParticles', 'updateChestFx',
    'updateBirds', '_drownToastText', '_milkToastText', '_gasToastText', '_burnToastText',
  ],
  'ai.js': ['_aiCrate', 'aiPlanTurn', 'aiThink', 'aiShoot', 'simShotDistance'],
  'crates.js': ['_rollCrateWait', '_rollCrateWeapon', '_pickSecretWeapon', '_crateWeapon',
    'spawnSupplyPlane', 'pickSupplyDropX', 'updateCrates', 'takeCrate', 'mimicBite',
    'mouseTakeCrate', 'crateBoom'],
};

// top-level функции в файлах-расширениях (не методы класса)
const TOP = {
  'ai.js': ['aiWeightedPick'],
};

// ---- DOM-заглушки (образец dev/test-railgun.js) ----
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

// ---- порядок загрузки — из index.html ----
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const allScripts = [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1].slice(3));
t('index.html перечисляет js-файлы', allScripts.length >= 8);
// main.js нужен полный DOM (els, слушатели, rAF-цикл) — в vm не грузим
const files = allScripts.filter(f => f !== 'main.js');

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
  location: { search: '' },
});
let loadErr = null;
for (const f of files) {
  try {
    vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
  } catch (e) { loadErr = f + ': ' + e.message; break; }
}
t('все файлы грузятся в порядке index.html' + (loadErr ? ' — ' + loadErr : ''), loadErr === null);
if (loadErr) { console.log('\n' + pass + ' PASS, ' + fail + ' FAIL'); process.exit(1); }

const gameSrc = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');

// ---- структура: прототип, отсутствие дублей, порядок в index.html ----
for (const [file, names] of Object.entries(EXT)) {
  const idx = allScripts.indexOf(file);
  t(file + ' в index.html после game.js', idx > allScripts.indexOf('game.js'));
  for (const name of names) {
    const isFn = vm.runInContext('typeof Game.prototype.' + name, ctx) === 'function';
    t(name + ' — функция в Game.prototype (' + file + ')', isFn);
    const dup = new RegExp('^  ' + name + '\\(', 'm').test(gameSrc);
    t(name + ' больше не определён в game.js (без дубля)', !dup);
  }
}

// ---- структура: top-level функции расширений ----
for (const [file, names] of Object.entries(TOP)) {
  for (const name of names) {
    const isFn = vm.runInContext('typeof ' + name, ctx) === 'function';
    t(name + ' — функция в глобальной области (' + file + ')', isFn);
    const dup = new RegExp('^function ' + name + '\\(', 'm').test(gameSrc);
    t(name + ' больше не определён в game.js (без дубля)', !dup);
  }
}

// ---- смоук: перенесённые методы на настоящем Game ----
vm.runInContext(`
  Sfx.ensure = function () { return false; }; // конвенция отладки: звук в vm не играет
  globalThis.__fx = {};
  (function () { // IIFE: const/let в runInContext оседают в общем лексическом scope контекста
  const g = new Game();
  g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
  g.turnTeam = 0; g.turnIdx = 0;
  g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600, floods: [] };
  g.onToast = () => {};
  const mkC = (team, idx) => new Cat(team, idx, 300 + team * 200, 500, 'Кот' + team, [Infinity]);
  g.cats = [mkC(0, 0), mkC(1, 0)];

  // все spawn*-методы наполняют визуальные массивы
  g.spawnParticles('puff', 100, 100, 5);
  g.spawnExplosionFx(100, 100, 60);
  g.spawnMilkFx(50, 50);
  g.spawnWaterSplashFx(50, 50, 4);
  g.spawnZapFx(10, 10);
  g.spawnConfetti(0, 100, 50, true);
  g.spawnLandFx(g.cats[0], 900);
  g.spawnMuzzleFx(10, 10, -0.5, true);
  g.spawnBeamFx(10, 10, 0.3);
  g.spawnDeathFx(g.cats[1], 'lava');
  g.spawnDrownFx(g.cats[0]);
  g.addFloater(1, 2, 'тест', '#fff');
  g.chestFx.push({ kind: 'open', x: 0, y: 0, t: 0 });
  g._railFx(0, 0, -0.5, WEAPONS.find(w => w.railgun), [g.cats[1]]);
  g._floodFx({ removed: 0, floods: [{ x0: 0, x1: 70, yTop: 100 }] }, 10, 1200);
  __fx.partAfterSpawn = g.particles.length;
  __fx.floatAfterSpawn = g.floaters.length;
  __fx.beams = g.beams.length;
  __fx.shakeAfterFx = g.shake > 0;

  // update-методы истощают визуальные массивы за смоделированные 15 с
  for (let i = 0; i < 300; i++) { g.updateParticles(0.05); g.updateChestFx(0.05); }
  __fx.partLeft = g.particles.length;
  __fx.floatLeft = g.floaters.length;
  __fx.chestLeft = g.chestFx.length;

  // птицы: стайка рождается при birdT=0, улетжает за экран (birdT в космос — без респавна)
  g.birdT = 0;
  g.updateBirds(0.016);
  __fx.birds = g.birds.length;
  g.birdT = 1000;
  for (let i = 0; i < 400; i++) g.updateBirds(0.5);
  __fx.birdsGone = g.birds.length;

  // тост-хелперы (общие для симулятора и наблюдателя)
  __fx.tDrown = g._drownToastText([g.cats[0]]);
  __fx.tMilk = g._milkToastText('Молоко', [[0, 0, 10]]);
  __fx.tGas = g._gasToastText([g.cats[0]]);
  __fx.tBurn = g._burnToastText([g.cats[0], g.cats[1]]);

  // кадр настоящего update(): диспетчер резолвит перенесённые методы через прототип
  g.update(0.016);
  __fx.updateOk = true;
  })();
`, ctx);

const fx = vm.runInContext('__fx', ctx);
t('spawn*-методы наполнили частицы', fx.partAfterSpawn > 50);
t('флоатеры появились', fx.floatAfterSpawn >= 3);
t('луч рейлгана родился', fx.beams === 1);
t('визуальные эффекты тронули тряску кадра', fx.shakeAfterFx);
t('updateParticles истощил частицы', fx.partLeft === 0);
t('флоатеры истлели', fx.floatLeft === 0);
t('анимация сундука завершилась', fx.chestLeft === 0);
t('стайка птиц появилась', fx.birds === 1);
t('стайка улетела за экран', fx.birdsGone === 0);
t('тост утопления', /под воду/.test(fx.tDrown));
t('тост молока (+N)', /\+10/.test(fx.tMilk));
t('тост валерьянки', /носом/.test(fx.tGas));
t('тост лавы (горят)', /горят/.test(fx.tBurn));
t('кадр update() с перенесёнными методами прошёл', fx.updateOk === true);

// ---- смоук ИИ: план хода и движение (перенесённые методы) ----
vm.runInContext(`
  globalThis.__ai = {};
  (function () {
  const g = new Game();
  g.state = 'playing'; g.phase = 'aim'; g.mode = 'ai';
  g.turnTeam = 1; g.turnIdx = 0;
  g.terrain = { isSolid: () => true, groundY: () => 600, surfaceY: () => 600, floods: [] };
  g.onToast = () => {};
  const mkC = (team, idx) => new Cat(team, idx, 300 + team * 200, 500, 'Кот' + team, [Infinity]);
  // слоты позиционные: catAt(team, idx) = cats[team * CATS_PER_TEAM + idx]
  g.cats = [mkC(0, 0), mkC(0, 1), mkC(0, 2), mkC(1, 0), mkC(1, 1)];
  g.cats[3].onGround = false; // в воздухе: aiThink не пойдёт проверять воду/обрыв
  g.aiPlanTurn();
  __ai.planT = g.aiT;
  __ai.goalX = g.aiGoalX;
  g.aiThink(0.1);
  __ai.dir = g.aiDir;
  g.aiThink(0.6); // застревание → прыжок и новая цель — не должно упасть
  __ai.thinkOk = true;
  })();
`, ctx);
const ai = vm.runInContext('__ai', ctx);
t('aiPlanTurn поставил таймер раздумья', ai.planT > 0);
t('aiPlanTurn выбрал конечную цель', typeof ai.goalX === 'number' && isFinite(ai.goalX));
t('aiThink ведёт направление', typeof ai.dir === 'number');
t('aiThink с застреванием не падает', ai.thinkOk === true);

// ---- смоук ящиков: развозка и жизнь ящика (перенесённые методы) ----
vm.runInContext(`
  globalThis.__cr = {};
  (function () {
  const g = new Game();
  g.state = 'playing'; g.phase = 'supply'; g.mode = 'hotseat';
  g.turnTeam = 0; g.turnIdx = 0;
  g.terrain = {
    isSolid: (x, y) => y >= 600,
    groundY: () => 600,
    surfaceY: new Array(WORLD_W).fill(600),
    floods: [],
  };
  __cr.toasts = [];
  g.onToast = msg => __cr.toasts.push(msg);
  const mkC = (team, idx) => new Cat(team, idx, 300 + team * 200, 500, 'Кот' + team + idx, new Array(WEAPONS.length).fill(0));
  g.cats = [mkC(0, 0), mkC(0, 1), mkC(0, 2), mkC(1, 0), mkC(1, 1), mkC(1, 2)];

  // пулы содержимого: ожидание развозки, обычный, секрет; _crateWeapon хранит/кидает заново
  __cr.wait = g._rollCrateWait();
  const wi = g._rollCrateWeapon();
  __cr.wiOk = !!WEAPONS[wi] && WEAPONS[wi].ammo !== Infinity && !WEAPONS[wi].build && !WEAPONS[wi].secret;
  const sec = g._pickSecretWeapon();
  __cr.secOk = !!WEAPONS[sec] && !!WEAPONS[sec].secret;
  __cr.kept = g._crateWeapon({ w: wi }) === wi;
  const lost = {};
  const r2 = g._crateWeapon(lost);
  __cr.rerolled = r2 === lost.w && !!WEAPONS[r2] && WEAPONS[r2].ammo !== Infinity;
  __cr.goldSecret = !!WEAPONS[g._crateWeapon({ golden: true })].secret;

  // самолёт развозки: рождается со сбросом, тост + событие гостю
  g.spawnSupplyPlane();
  __cr.plane = g.planes.length === 1 && g.planes[0].kind === 'supply' && g.planes[0].drops.length === 1;
  __cr.supplyToast = __cr.toasts.some(m => /Самолёт припасов/.test(m));
  __cr.supplyEvent = g.net.pendingEvents.some(e => e.k === 'supply');

  // падающий ящик приземляется: грунт, камера держит секунду, событие, тост, supplyEndT
  g.crates.push({ x: 1000, y: 400, vy: 0, t: 0, landed: false, w: wi });
  let guard = 0;
  while (g.crates.length && !g.crates[0].landed && guard++ < 600) g.updateCrates(1 / 60);
  __cr.landed = g.crates.length === 1 && g.crates[0].landed;
  __cr.camHold = g.crateCamT > 0;
  __cr.landEvent = g.net.pendingEvents.some(e => e.k === 'crateLand');
  __cr.landToast = __cr.toasts.some(m => /приземлился/i.test(m));

  // подбор: кот коснулся ящика → +1 заряд, дельта боезапаса, анимация сундука, конец фазы
  const cr = g.crates[0];
  g.cats[0].x = cr.x; g.cats[0].y = cr.y;
  g.updateCrates(1 / 60);
  __cr.taken = g.crates.length === 0;
  __cr.ammoUp = g.cats[0].ammo[wi] === 1;
  __cr.ammoEvent = g.net.pendingAmmo.some(a => a[0] === 0 && a[1] === wi && a[2] === 1);
  __cr.openFx = g.chestFx.some(f => f.kind === 'open');
  __cr.endT = g.supplyEndT > 0;

  // мимик: укус вместо подбора (-25 hp, анимация 'bite', тост)
  g.cats[1].x = 2000; g.cats[1].y = 590;
  const hp0 = g.cats[1].hp;
  g.crates.push({ x: 2000, y: 590, vy: 0, t: 0, landed: true, mimic: true });
  g.updateCrates(1 / 60);
  __cr.mimicGone = g.crates.length === 0;
  __cr.mimicHp = hp0 - g.cats[1].hp;
  __cr.biteFx = g.chestFx.some(f => f.kind === 'bite');
  __cr.biteToast = __cr.toasts.some(m => /мимик/i.test(m));

  // crateBoom: ящик-пулемёт → очередь в случайном направлении (лёгкая ветка), ящик убран ДО детонации
  const burstWi = WEAPONS.findIndex(w => w.burst);
  g.crates.push({ x: 3000, y: 590, vy: 0, t: 0, landed: true, w: burstWi });
  const sprays0 = g.sprays.length;
  g.crateBoom(g.crates.length - 1);
  __cr.boomGone = g.crates.length === 0;
  __cr.spray = g.sprays.length === sprays0 + 1 && typeof g.sprays[g.sprays.length - 1].angle === 'number';

  // заводная мышь привозит заряд хозяину (тост от её имени)
  const mouseWi = WEAPONS.findIndex(w => w.runner && !w.bug);
  g.mouseTakeCrate({ owner: 0, ownerIdx: 2, w: mouseWi }, { x: 4000, y: 590, w: wi });
  __cr.mouseAmmo = g.cats[2].ammo[wi] === 1;
  __cr.mouseToast = __cr.toasts.some(m => /Заводная мышь/.test(m));
  })();
`, ctx);
const crs = vm.runInContext('__cr', ctx);
t('_rollCrateWait в диапазоне 1–3', crs.wait >= 1 && crs.wait <= 3);
t('_rollCrateWeapon — конечное, не стройка, не секрет', crs.wiOk);
t('_pickSecretWeapon — секрет', crs.secOk);
t('_crateWeapon хранит валидный индекс', crs.kept);
t('_crateWeapon кидает заново потерянный индекс', crs.rerolled);
t('_crateWeapon: золотой ящик — секрет', crs.goldSecret);
t('spawnSupplyPlane родил самолёт развозки со сбросом', crs.plane);
t('тост «самолёт припасов в пути»', crs.supplyToast);
t('событие supply для гостя', crs.supplyEvent);
t('падающий ящик приземлился на грунт', crs.landed);
t('камера держит ящик секунду', crs.camHold);
t('событие crateLand', crs.landEvent);
t('тост «ящик приземлился»', crs.landToast);
t('кот подобрал ящик', crs.taken);
t('подбор: +1 заряд', crs.ammoUp);
t('дельта боезапаса для гостя', crs.ammoEvent);
t('анимация открытия сундука', crs.openFx);
t('фаза закончилась после подбора', crs.endT);
t('мимик: ящик исчез', crs.mimicGone);
t('мимик: укус на 25', crs.mimicHp === 25);
t('мимик: анимация укуса', crs.biteFx);
t('мимик: тост', crs.biteToast);
t('crateBoom убрал ящик', crs.boomGone);
t('crateBoom: пулемёт → очередь', crs.spray);
t('мышь привезла заряд хозяину', crs.mouseAmmo);
t('тост от имени мыши', crs.mouseToast);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
