/* Headless-проверка реактивного ранца.
 * S1 — таблица/арсеналы; S2–S10 — поведение, сеть и провод снапшота.
 * На HEAD без фичи падают поведенческие проверки S2–S10.
 * Стенд — vm + DOM-заглушки, звук и сеть заглушены. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.join(__dirname, '..');
const src = f => fs.readFileSync(path.join(root, f), 'utf8');
const mainSrc = src('js/main.js');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const fakeCtx = new Proxy({}, {
  get(tg, p) {
    if (p in tg) return tg[p];
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (p === 'getImageData')
      return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(0, w | 0) * Math.max(0, h | 0) * 4) });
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
      lavaProfile: () => ({ hw: 12, heights: new Array(25).fill(3) }),
      slipProfile: () => ({ hw: 10, heights: [] }),
    };
  };
  globalThis.mkJetGame = function (opts) {
    opts = opts || {};
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = opts.mode || 'hotseat';
    g.turnTeam = opts.turnTeam || 0; g.turnIdx = 0;
    g.terrain = mkFlat(); g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.cats = [];
    for (let tm = 0; tm < 2; tm++) for (let i = 0; i < CATS_PER_TEAM; i++) {
      g.cats.push(new Cat(tm, i, 300 + tm * 400 + i * 60, 584, 'Кот' + tm + '.' + i, g.teamAmmo[tm]));
    }
    for (const c of g.cats) c.onGround = true;
    g.selectedWeapon = JETPACK_WI;
    g.crateWait = 999; g.timer = TURN_TIME; g.timerStarted = false;
    g.guestHasToken = !!opts.guestHasToken;
    g.net.tokenToGuest = !!opts.tokenToGuest;
    return g;
  };
`, ctx);
const get = expr => vm.runInContext(expr, ctx);
const step = (g, n) => { for (let i = 0; i < n; i++) g.update(1 / 60); };

/* S1: запись в конце таблицы, ряд и стартовые заряды 0-1-2-inf. */
{
  const r = get(`(() => {
    const wi = WEAPONS.findIndex(w => w.jetpack);
    return {
      last: WEAPONS[WEAPONS.length - 1].key === 'jetpack',
      group: WEAPON_GROUPS.find(g => g.key === 'mobility').weapons.includes('jetpack'),
      ammo: ['min', 'std', 'rich', 'unlim'].map(k => arsenalAmmo(k)[wi]),
    };
  })()`);
  t('S1: ранец в конце WEAPONS_DATA и в ряду «Мобильность»', r.last && r.group);
  t('S1: стартовые заряды min/std/rich/unlim — 0/1/2/∞',
    r.ammo[0] === 0 && r.ammo[1] === 1 && r.ammo[2] === 2 && r.ammo[3] === Infinity);
}

/* S2: включение — не выстрел, заряд списывается один раз. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  const wi = get(`JETPACK_WI`);
  const shots = g.stats.shots[0];
  const inputFn = mainSrc.match(/function applyJetpackInput\(\) \{[\s\S]*?\n\}/);
  t('S2: направление не включает ранец — только синхронизирует тягу',
    !!inputFn && !/activateJetpack|k: 'jet'/.test(inputFn[0]));
  t('S2: первичное включение привязано к нажатию выстрела (pointerdown)',
    /canvas\.addEventListener\('pointerdown'[\s\S]*?if \(WEAPONS\[game\.selectedWeapon\]\.jetpack\) \{[\s\S]*?game\.activateJetpack\(c, 0, 0\)/.test(mainSrc));
  const fired = g.tryFire(0, 0, 50, wi);
  t('S2: включение возвращает true, но stats.shots не растёт',
    fired === true && g.stats.shots[0] === shots && g.phase === 'aim');
  t('S2: полный бак, один заряд и запрет повторного включения',
    c.jetActive && c.jetUsed && c.jetFuel === 100 && c.ammo[wi] === 1 &&
    g.activateJetpack(c, 0, 0) === false && c.ammo[wi] === 1);
}

/* S3: тяга расходует топливо, без тяги бак стоит. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 0, 0);
  const fuel0 = c.jetFuel;
  g.keyThrustY = -1;
  step(g, 1);
  const fuel1 = c.jetFuel;
  g.keyThrustY = 0;
  step(g, 1);
  t('S3: нажатие направления даёт тягу и тратит топливо',
    fuel1 < fuel0 && c.jetThrustY === 0 && c.jetFuel === fuel1);
  t('S3: без тяги остаток бака не уменьшается', c.jetFuel === fuel1);
}

/* S4: пустой бак выключает режим, обычное управление возвращается. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 0, 0);
  c.jetFuel = 0.01;
  g.keyThrustY = -1;
  step(g, 1);
  const stopped = !c.jetActive && c.jetUsed && c.jetFuel === 0;
  g.keyThrustY = 0; g.keyDir = 1;
  step(g, 1);
  t('S4: пустой бак останавливает ранец, но не даёт второй бак', stopped && c.ammo[get(`JETPACK_WI`)] === 1);
  t('S4: после пустого бака обычная ходьба снова доступна', c.vx > 0);
}

/* S5: конец хода сбрасывает режим и не сохраняет остаток бака. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 0, 0);
  c.jetFuel = 37;
  g.passTurn();
  t('S5: passTurn сбрасывает полёт и остаток топлива',
    g.cats.every(q => !q.jetActive && !q.jetUsed && q.jetFuel === 0));
}

/* S6: снапшот везёт состояние отдельным jp, массив кота остаётся 9-полевым. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 0, -1);
  const snap = g.buildSnapshot();
  const other = get(`mkJetGame()`);
  other.applySnapshot(JSON.parse(JSON.stringify(snap)));
  const oc = other.activeCat();
  t('S6: jp синхронизирует активный режим и топливо наблюдателю',
    snap.c[0].length === 9 && Array.isArray(snap.jp) && oc.jetActive && oc.jetUsed && oc.jetFuel > 0);
  const old = JSON.parse(JSON.stringify(snap));
  delete old.jp;
  other.applySnapshot(old);
  t('S6: старый снапшот без jp обрабатывается без ошибки', !!other.activeCat());
}

/* S7: гость без жетона включает ранец через fallback хоста. */
{
  const g = get(`mkJetGame({ mode: 'host', turnTeam: 1 })`);
  const c = g.activeCat();
  const wi = get(`JETPACK_WI`);
  const shots = g.stats.shots[1];
  g.handleNetMsg({ s: 'i', k: 'jet', x: 0, y: -1 });
  g.handleNetMsg({ s: 'i', k: 'jetMove', x: 1, y: 0 });
  step(g, 1);
  t('S7: fallback хоста включает ранец гостя без выстрела',
    c.jetActive && c.jetUsed && c.ammo[wi] === 1 && g.stats.shots[1] === shots);
  t('S7: fallback передаёт непрерывную тягу гостя', c.jetThrustX === 1 && c.jetFuel < 100);
}

/* S8: Enter/пропуск хода завершает полёт через обычный passTurn. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 0, 0);
  g.skipTurn();
  t('S8: skipTurn завершает полёт и сбрасывает состояние',
    !c.jetActive && !c.jetUsed && g.phase === 'aim');
}

/* S9: ограничение скорости и нормализация диагональной тяги. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 1, 1);
  const diagonal = Math.abs(Math.hypot(c.jetThrustX, c.jetThrustY) - 1) < 1e-9;
  c.jetThrustX = 1; c.jetThrustY = 0;
  c.vx = 900; c.vy = 0; c.onGround = false; c.y = 100;
  g.updateCats(1 / 60);
  t('S9: диагональ нормализована, а скорость не превышает maxSpeed',
    diagonal && Math.hypot(c.vx, c.vy) <= 700.001);
}

/* S10: переход хода в flight останавливает тягу; fallback хоста не путает
   выбранный ранец хоста с выбором гостя. */
{
  const g = get(`mkJetGame()`);
  const c = g.activeCat();
  g.activateJetpack(c, 0, -1);
  g.endTurnOnSettle(c);
  t('S10: endTurnOnSettle сбрасывает полёт и остаток бака',
    g.phase === 'flight' && !c.jetActive && !c.jetUsed && c.jetFuel === 0);

  const host = get(`mkJetGame({ mode: 'host', turnTeam: 1 })`);
  const hc = host.activeCat();
  host.selectedWeapon = get(`JETPACK_WI`); // выбор хоста не должен блокировать гостя
  host.net.guestDir = 1;
  step(host, 1);
  t('S10: fallback хоста сохраняет обычную ходьбу гостя до включения ранца',
    !hc.jetActive && hc.vx > 0);

  const observer = get(`mkJetGame({ mode: 'host', turnTeam: 1, tokenToGuest: true })`);
  const oc = observer.activeCat();
  const ammo = oc.ammo[get(`JETPACK_WI`)];
  observer.handleNetMsg({ s: 'i', k: 'jet', x: 0, y: -1 });
  t('S10: fallback игнорируется, пока хост наблюдает за гостем',
    !oc.jetActive && oc.ammo[get(`JETPACK_WI`)] === ammo);
}

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
