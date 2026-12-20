/* Headless-проверка отложенного запуска таймера хода:
   - до первого действия игрока таймер стоит, даже если меняются прицел,
     камера, выбранное оружие и зарядка;
   - ходьба, прыжок и успешный выстрел запускают отсчёт;
   - отказ выстрела таймер не запускает;
   - новый ход снова ждёт действия; бот запускает свой таймер автономно;
   - флаг запуска едет опциональным полем ts снапшота, старый снапшот
     без ts обрабатывается мягким fallback'ом.
   Стенд — vm + DOM-заглушки, как в test-timeup.js; звук заглушён. */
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
const gameSrc = src('js/game.js');
const mainSrc = src('js/main.js');

/* ---------- структурные проверки ---------- */
t('game.js: флаг timerStarted инициализируется и сбрасывается в nextTurn',
  /this\.timerStarted = false;/.test(gameSrc) &&
  /nextTurn\(first\)[\s\S]{0,1800}?this\.timerStarted = false;/.test(gameSrc));
t('game.js: таймер вычитается только после timerStarted',
  /if \(this\.phase === 'aim' && this\.timerStarted\) \{\s*this\.timer -= dt;/.test(gameSrc));
t('game.js: успешный выстрел зовёт startTurnTimer после проверок',
  /tryFire\(team, angle, power, weaponIdx, swapB\)[\s\S]{0,5000}?this\.startTurnTimer\(\);/.test(gameSrc));
t('game.js: движение и прыжок зовут startTurnTimer из applyCatControl',
  /applyCatControl\(dt\) \{[\s\S]{0,5000}?dir !== 0 \|\| jump\)\) this\.startTurnTimer\(\);/.test(gameSrc));
t('main.js: прицеливание/инвентарь не имеют отдельного запуска таймера',
  !/startTurnTimer/.test(mainSrc));
t('протокол: ts — опциональное поле, tl остаётся на месте',
  /ts: this\.timerStarted \? 1 : 0/.test(gameSrc) &&
  /tl: Math\.max\(0, Math\.ceil\(this\.timer\)\)/.test(gameSrc) &&
  /if \(m\.ts !== undefined\) this\.timerStarted = !!m\.ts;/.test(gameSrc));

/* ---------- игровой стенд ---------- */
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
    addEventListener: () => {}, removeEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, removeEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
  setTimeout: () => 0, clearTimeout: () => {},
  ImageData: class ImageData {
    constructor(a, b, c) {
      if (a && a.length !== undefined && !(typeof a === 'number')) {
        this.data = a; this.width = b; this.height = c;
      } else {
        this.width = a; this.height = b;
        this.data = new Uint8ClampedArray(a * b * 4);
      }
    }
  },
});
for (const f of ['util.js', 'props.js', 'weapons.js', 'terrain.js', 'net.js',
  'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
  vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
}
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__sent = [];
  Net.send = function (m) { globalThis.__sent.push(m); };
  Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };
`, ctx);
const get = expr => vm.runInContext(expr, ctx);

vm.runInContext(`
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
  globalThis.mkGame = function (opts) {
    opts = opts || {};
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = opts.mode || 'hotseat';
    g.turnTeam = opts.turnTeam !== undefined ? opts.turnTeam : 0;
    g.turnIdx = 0;
    g.terrain = mkFlat();
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0; g.crateWait = 999;
    g.guestHasToken = !!opts.guestHasToken;
    mkRoster(g);
    g.timer = opts.timer !== undefined ? opts.timer : TURN_TIME;
    g.timerStarted = !!opts.timerStarted;
    return g;
  };
`, ctx);
const step = (g, n) => { for (let i = 0; i < n; i++) g.update(1 / 60); };

/* S1: осмотр, смена прицела/инвентаря и зарядка не запускают таймер. */
{
  const g = get(`mkGame({})`);
  g.aim.angle = -1.1;
  g.aim.screen = { x: 500, y: 300 };
  g.selectedWeapon = 2;
  g.aim.charging = true;
  g.aim.power = 40;
  g.cam.x += 100;
  step(g, 120);
  t('S1: два секунды осмотра, прицела, инвентаря и зарядки — таймер стоит',
    g.timerStarted === false && g.timer === get(`TURN_TIME`) && g.turnTeam === 0);
}

/* S2: ходьба — первое действие, после него таймер тикает. */
{
  const g = get(`mkGame({})`);
  g.keyDir = 1;
  g.update(1 / 60);
  g.keyDir = 0;
  g.update(1 / 60);
  t('S2: движение запускает таймер и отсчёт идёт',
    g.timerStarted === true && g.timer < get(`TURN_TIME`));
}

/* S3: прыжок тоже является действием. */
{
  const g = get(`mkGame({})`);
  g.keyJump = true;
  g.update(1 / 60);
  t('S3: прыжок запускает таймер', g.timerStarted === true);
}

/* S4: успешный выстрел запускает таймер; отказ — нет. */
{
  const g = get(`mkGame({})`);
  const fired = g.tryFire(0, -Math.PI / 4, 50, 0);
  t('S4: успешный выстрел запускает таймер', fired === true && g.timerStarted === true);
  const bad = get(`mkGame({})`);
  bad.activeCat().ammo[0] = 0;
  const refused = bad.tryFire(0, -Math.PI / 4, 50, 0);
  step(bad, 2);
  t('S4b: отказ выстрела (нет зарядов) таймер не запускает',
    refused === false && bad.timerStarted === false && bad.timer === get(`TURN_TIME`));
}

/* S5: следующий ход снова ждёт действия. */
{
  const g = get(`mkGame({ timerStarted: true })`);
  g.nextTurn(false);
  step(g, 60);
  t('S5: nextTurn сбрасывает флаг, новый ход не сгорает без действия',
    g.timerStarted === false && g.timer === get(`TURN_TIME`));
}

/* S6: бот действует автоматически и не ждёт игрока. */
{
  const g = get(`mkGame({ mode: 'ai', turnTeam: 1 })`);
  g.aiT = 100;
  g.aiGoalX = g.activeCat().x;
  g.update(1 / 60);
  t('S6: ход бота запускает собственный таймер', g.timerStarted === true && g.timer < get(`TURN_TIME`));
}

/* S7: fallback ввода гостя без жетона тоже запускает таймер на хосте. */
{
  const g = get(`mkGame({ mode: 'host', turnTeam: 1 })`);
  g.net.guestDir = 1;
  g.update(1 / 60);
  t('S7: движение гостя через fallback запускает таймер хоста', g.timerStarted === true);
}

/* S8: провод снапшота сохраняет флаг и переживает старый формат. */
{
  const host = get(`mkGame({ mode: 'host' })`);
  const guest = get(`mkGame({ mode: 'guest', turnTeam: 1 })`);
  let snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
  guest.applySnapshot(snap);
  t('S8: новый ход приходит с ts=0 — наблюдатель тоже ждёт',
    snap.ts === 0 && guest.timerStarted === false);
  host.startTurnTimer();
  host.timer = 12;
  snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
  guest.applySnapshot(snap);
  t('S8b: ts=1 и остаток приходят наблюдателю', snap.ts === 1 && guest.timerStarted === true && guest.timer === 12);
  delete snap.ts;
  host.timer = get(`TURN_TIME`);
  host.timerStarted = false;
  snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
  delete snap.ts;
  guest.applySnapshot(snap);
  t('S8c: старый снапшот без ts с полным таймером не запускает отсчёт',
    guest.timerStarted === false);
  host.timer = get(`TURN_TIME`) - 1;
  host.timerStarted = true;
  snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
  delete snap.ts;
  guest.applySnapshot(snap);
  t('S8d: старый снапшот без ts с уменьшенным таймером выводит запуск',
    guest.timerStarted === true);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
