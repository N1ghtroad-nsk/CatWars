/* Headless-проверка фикса «победа не объявляется»: лежащие мина/огурец/пружина
   блокировали конец матча НАВСЕГДА.

   Проблема (баг сетевой игры): отряд врага зачищен (pendingOver >= 0), но ход
   не заканчивается и победа не объявляется — спасало лишь перезагрузить
   страницу (иногда помогало «утопить своего кота», лишь когда кот мог дотянуться
   до ловушки и снести её).

   Причина: gate конца матча в updateSim ждал `this.projectiles.length === 0` —
   исчезновения ВСЕХ снарядов. Но лежащие мины/огурцы/пружины — пассивные
   ловушки, которые при pendingOver >= 0 исчезнуть НЕ могут: settle/passTurn
   закрыт условием `pendingOver < 0`, поэтому огурец/пружина не стареют (их
   счётчик ходов тикает только в passTurn), а мина не триггерится (рядом уже нет
   живых врагов) и не старится вовсе. Одна такая ловушка на карте = матч висит.

   Решение: gate ждёт только ЖИВЫХ снарядов — `!this._liveShots()` (то же
   условие «затихания», что и у settle хода): летящий снаряд ещё держит конец
   матча (взрыв досматриваем), лежащая ловушка — нет.

   Проверки:
   - S1 структура: gate в updateSim использует _liveShots, а не projectiles.length;
   - S2/S3/S4 поведение: зачистка отряда + ЛЕЖАЩАЯ мина/огурец/пружина далеко от
     котов → матч завершается (state 'over' через ~1.1 с, не виснет);
   - S5 регрессия: летящий снаряд (st=0) ЕЩЁ держит конец матча (overDelay не
     копится), пока не исчезнет — взрыв досматривается;
   - S6 регрессия: зачистка отряда без снарядов → матч завершается (как раньше);
   - S7 краевой случай: ЗАВЕДЁННАЯ мина (fuseT > 0, st=2) не держит конец матча
     (исход уже решён);
   - Смоук: реальный матч (startMatch, ИИ) + кадры — без исключений.

   Достоверность: на HEAD БЕЗ фикса падают ровно 5 проверок — S1, S2 (state),
   S3, S4, S7 (S5/S6 — регрессии, зелёные и до, и после; смоук — без падений).
   Стенд — игровой harness как test-lastcat.js (vm + DOM-заглушки, звук
   заглушён по конвенции отладки). Игра держится в vm-глобале __game: vm-хелперы
   (wipeTeam1/addLying) работают с ней внутри vm, в JS возвращается та же ссылка
   для step()/чтения state. */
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
const src = f => fs.readFileSync(path.join(root, f), 'utf8');

/* ---------- структурные проверки (исходники) ---------- */
const gameSrc = src('js/game.js');

t('S1: gate конца матча в updateSim ждёт _liveShots(), а не projectiles.length === 0',
  /if \(this\.pendingOver >= 0 && !this\._liveShots\(\)\) \{/.test(gameSrc) &&
  !/this\.pendingOver >= 0 && this\.projectiles\.length === 0/.test(gameSrc));

/* ==================================================================
   Стенд: игровой harness (vm + DOM-заглушки) — как test-lastcat.js
   ================================================================== */
const fakeCtx = new Proxy({}, {
  get(tg, p) {
    if (p in tg) return tg[p];
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (p === 'getImageData')
      return (x, y, w, h) => ({
        width: w, height: h,
        data: new Uint8ClampedArray(Math.max(0, w | 0) * Math.max(0, h | 0) * 4),
      });
    if (p === 'measureText') return () => ({ width: 10 });
    if (p === 'canvas') return { width: 1280, height: 720 };
    return (...args) => args;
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
    removeEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, removeEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
  setTimeout: () => 0,
  clearTimeout: () => {},
  ImageData: class ImageData {
    constructor(a, b, c) {
      if (a && a.length !== undefined && !(typeof a === 'number')) {
        this.data = a; this.width = b; this.height = c;
      } else {
        this.width = a;
        this.data = new Uint8ClampedArray(a * b * 4);
      }
    }
  },
});
for (const f of ['util.js', 'props.js', 'weapons.js', 'terrain.js', 'net.js',
  'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
  vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
}
/* звук заглушён (конвенция отладки); Net.send — счётчик */
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__sent = [];
  Net.send = function (m) { globalThis.__sent.push(m); };
  Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };
`, ctx);

const get = expr => vm.runInContext(expr, ctx);

vm.runInContext(`
  /* РОВНАЯ земля (грунт 600) — как в test-lastcat.js */
  globalThis.mkFlat = function () {
    return {
      w: 5200, h: 1500,
      isSolid: (x, y) => y >= 600,
      groundY: (x, fromY, maxDrop) => {
        const y0 = Math.max(0, fromY | 0);
        const y1 = Math.min(1500, (fromY + (maxDrop === undefined ? 500 : maxDrop)) | 0);
        for (let y = y0; y < y1; y++) if (y >= 600) return y;
        return null;
      },
      explode: () => ({ removed: 0, floods: [] }),
      surfaceY: () => 600,
      lavaProfile: (seed) => ({ hw: 12, heights: new Array(25).fill(3) }),
      slipProfile: (seed, spread) => ({ hw: 10, heights: [] }),
    };
  };
  globalThis.mkRoster = function (g) {
    const cats = [];
    for (let tm = 0; tm < 2; tm++) for (let i = 0; i < CATS_PER_TEAM; i++) {
      cats.push(new Cat(tm, i, 300 + tm * 400 + i * 60, 580, 'Кот' + tm + '.' + i, g.teamAmmo[tm]));
    }
    g.cats = cats;
    return cats;
  };
  /* базовая игра: фаза прицела, хот-сит (isSim=true), без развозки, таймер не мешает */
  globalThis.mkGame = function (opts) {
    opts = opts || {};
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = opts.mode || 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = mkFlat();
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0; g.crateWait = 999; g.guestHasToken = !!opts.guestHasToken;
    mkRoster(g);
    g.timer = 999; // таймер хода НЕ сгорает за окно проверки
    return g;
  };
  /* зачистить отряд команды 1 (три кота) — pendingOver станет 0 (победа команды 0) */
  globalThis.wipeTeam1 = function (g) {
    g.damageCat(g.cats[3], 999, 0, 'boom');
    g.damageCat(g.cats[4], 999, 0, 'boom');
    g.damageCat(g.cats[5], 999, 0, 'boom');
  };
  /* положить ЛЕЖАЩУЮ ловушку (st=2) далеко от котов (x=4000 — не триггерится) */
  globalThis.addLying = function (g, key, fuseT) {
    const wi = WEAPONS.findIndex(w => w.key === key);
    const p = { kind: key, w: wi, x: 4000, y: 595, vx: 0, vy: 0, t: 5, st: 2, owner: 0, ownerIdx: 0, grace: 0 };
    if (key === 'cuke') p.fuse = 5;
    if (key === 'spring') p.fuse = 4;
    if (fuseT !== undefined) p.fuseT = fuseT;
    g.projectiles.push(p);
    return p;
  };
  /* новая игра в vm-глобале __game (возвращает ссылку для step()/чтения state) */
  globalThis.newGame = function () { return globalThis.__game = mkGame({}); };
`, ctx);

const newGame = () => get(`newGame()`);
const step = (g, n) => { for (let i = 0; i < n; i++) g.update(1 / 60); };

/* S2: зачистка отряда + ЛЕЖАЩАЯ МИНА → матч завершается (не виснет) */
{
  const game = newGame();
  get(`wipeTeam1(__game)`);
  get(`addLying(__game, 'mine')`);
  t('S2: pendingOver задан (отряд команды 1 зачищен)', game.pendingOver === 0);
  step(game, 150); // 2.5 с — заведомо больше задержки 1.1 с
  t('S2: лежащая мина НЕ блокирует конец матча (state over)', game.state === 'over');
}

/* S3: зачистка отряда + ЛЕЖАЩИЙ ОГУРЕЦ → матч завершается */
{
  const game = newGame();
  get(`wipeTeam1(__game)`);
  get(`addLying(__game, 'cuke')`);
  step(game, 150);
  t('S3: лежащий огурец НЕ блокирует конец матча (state over)', game.state === 'over');
}

/* S4: зачистка отряда + ЛЕЖАЩАЯ ПРУЖИНА → матч завершается */
{
  const game = newGame();
  get(`wipeTeam1(__game)`);
  get(`addLying(__game, 'spring')`);
  step(game, 150);
  t('S4: лежащая пружина НЕ блокирует конец матча (state over)', game.state === 'over');
}

/* S5: РЕГРЕССИЯ — летящий снаряд (st=0) ЕЩЁ держит конец матча: взрыв
   досматривается. Пока снаряд в полёте — overDelay НЕ копится; когда исчез —
   матч завершается */
{
  const game = newGame();
  get(`wipeTeam1(__game)`);
  // летящий снаряд в стороне от котов и земли (высоко): st=0 — живой
  const rockWi = get(`WEAPONS.findIndex(w => w.key === 'rock')`);
  game.projectiles.push({ kind: 'rock', w: rockWi, x: 2000, y: 100, vx: 0, vy: 0, t: 0, st: 0, owner: 0, ownerIdx: 0 });
  step(game, 10);
  t('S5: летящий снаряд держит конец матча (state playing, overDelay не копится)',
    game.state === 'playing' && game.overDelay === 0);
  // снаряд исчез (взорвался/улетел) — матч должен завершиться
  game.projectiles.length = 0;
  step(game, 150);
  t('S5b: после исчезновения летящего снаряда матч завершается (state over)',
    game.state === 'over');
}

/* S6: РЕГРЕССИЯ — зачистка отряда без снарядов → матч завершается (как раньше) */
{
  const game = newGame();
  get(`wipeTeam1(__game)`);
  step(game, 150);
  t('S6: зачистка отряда без снарядов — матч завершается (state over)',
    game.state === 'over');
}

/* S7: КРАЕВОЙ — заведённая мина (fuseT > 0, st=2) не держит конец матча:
   исход уже решён, ждать её взрыва gate не обязан */
{
  const game = newGame();
  get(`wipeTeam1(__game)`);
  get(`addLying(__game, 'mine', 50)`); // fuseT = 50 с — за окно проверки не взорвётся
  step(game, 150);
  t('S7: заведённая мина (fuseT>0) не блокирует конец матча (state over)',
    game.state === 'over');
}

/* Смоук: реальный матч (startMatch, ИИ) + 300 кадров — без исключений
   (фикс не ломает живую игру) */
{
  let err = null;
  try {
    get(`
      globalThis.__smoke = new Game();
      __smoke.onToast = () => {};
      __smoke.startMatch({ mode: 'ai', seed: 1234, turnTime: 10 });
    `);
    step(get(`__smoke`), 300);
  } catch (e) { err = e; }
  t('Смоук: startMatch (ИИ) + 300 кадров — без исключений', err === null);
  if (err) console.log('      ' + (err.stack || err.message));
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);