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
  // 'crates.js': [],  // фаза 3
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

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
