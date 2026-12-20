/* Headless-проверка тиканья последних секунд хода (идеи бэклога
   DEVLOG.md №49/№11, версия 1.0.39):
   - Sfx.tick (util.js): короткий тихий «деревянный» щелчок, ТИШЕ писка
     мины (mineTick); под мьютом — no-op (голосовой бюджет oneShot);
   - _updateTimerTick (game.js): щелчок на СМЕНУ целой секунды, пока остаток
     ≤ TIMER_TICK_FROM (5); идёт у ОБЕИХ сторон (симулятор — по своему timer,
     наблюдатель — по целым секундам снапшота tl); вне фазы aim (полёт/отход/
     развозка/указка) тиков нет; на паузе update с ранним возвратом — таймер
     замирает, тиков нет; на новом ходу (таймер вырос) и на той же секунде
     (пауза/возврат в aim после двустволки/дубль снапшота) — без дублей;
     на истечении (timer 0) тика нет — skipTurn уводит фазу из aim;
   - протокол НЕ тронут: остаток уже едет полем tl снапшота (регрессия).
   Два стенда: (A) только util.js с фейковым AudioContext (гейт мьютa);
   (B) игровой harness как test-ai-retreat.js (vm + DOM-заглушки; звук
   заглушён по конвенции отладки — Sfx.ensure → false, Sfx.tick заменён
   счётчиком) — сторож прогоняется ЧЕРЕЗ настоящий update(). */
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
const utilSrc = src('js/util.js');
const gameSrc = src('js/game.js');

t('util.js: Sfx.tick существует и идёт через голосовой бюджет (ensure(true) + muted)',
  /  tick\(n\) \{\s*if \(!this\.ensure\(true\) \|\| this\.muted\) return;/.test(utilSrc));
t('util.js: tick тише писка мины (пики 0.04/0.045 против 0.07 у mineTick)',
  /_env\(f, t0, 0\.002, 0\.04, 0\.045\)/.test(utilSrc) &&
  /_env\(o, t0, 0\.003, 0\.045, 0\.055\)/.test(utilSrc));
t('game.js: константа TIMER_TICK_FROM = 5 (последние пять секунд хода)',
  /const TIMER_TICK_FROM = 5;/.test(gameSrc));
t('game.js: _updateTimerTick — Math.ceil таймера и Sfx.tick на смене секунды',
  /_updateTimerTick\(\) \{[\s\S]{0,400}?Math\.ceil\(this\.timer\)[\s\S]{0,200}?Sfx\.tick\(t\)/.test(gameSrc));
{
  const iMine = gameSrc.indexOf('this._updateMineBeeps();');
  const iTick = gameSrc.indexOf('this._updateTimerTick();');
  t('game.js: сторож зовётся из update() сразу после _updateMineBeeps (тот же блок — обе стороны)',
    iMine > 0 && iTick > iMine && iTick - iMine < 220);
}
t('game.js: _tickLast инициализируется в конструкторе и сбрасывается в startMatch',
  (gameSrc.match(/this\._tickLast = -1;/g) || []).length >= 2);
t('game.js: протокол не тронут — остаток по-прежнему едет полем tl снапшота',
  /tl: Math\.max\(0, Math\.ceil\(this\.timer\)\)/.test(gameSrc));

/* ==================================================================
   Стенд A: только util.js + фейковый AudioContext — мьют-гейт тика
   ================================================================== */
function mkFakeAudio() {
  const stats = { gains: 0, oscs: 0, filters: 0, bufs: 0 };
  const param = () => ({
    value: 0,
    setValueAtTime() { return this; },
    linearRampToValueAtTime() { return this; },
    exponentialRampToValueAtTime() { return this; },
    setTargetAtTime() { return this; },
    cancelScheduledValues() { return this; },
  });
  const node = () => ({
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    playbackRate: param(),
    type: '',
    buffer: null,
    loop: false,
    onended: null,
  });
  class FakeAC {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 8000;
      this.destination = node();
    }
    createGain() { stats.gains++; return node(); }
    createBiquadFilter() { stats.filters++; return node(); }
    createOscillator() { stats.oscs++; return node(); }
    createBufferSource() { return node(); }
    createStereoPanner() { return node(); }
    createBuffer(ch, len) {
      stats.bufs++;
      const data = new Float32Array(len);
      return { getChannelData: () => data, length: len };
    }
    resume() { this.state = 'running'; }
  }
  return { FakeAC, stats };
}

function bootA() {
  const { FakeAC, stats } = mkFakeAudio();
  const store = new Map();
  const ctx = vm.createContext({
    console,
    window: { AudioContext: FakeAC },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); },
    },
  });
  vm.runInContext(utilSrc, ctx, { filename: 'util.js' });
  /* сброс синглтона Sfx между сценариями (ctx/master/лупы/бюджет голосов) */
  const reset = () => vm.runInContext(
    `Sfx.ctx = null; Sfx.master = null; Sfx.filter = null; Sfx.muted = false;
     Sfx._wind = null; Sfx._noiseBuf = null; Sfx._voices = [];
     Sfx._muffOsc = null; Sfx._muffDepth = null;`, ctx);
  const run = expr => vm.runInContext(expr, ctx);
  return { run, reset, stats, store };
}

{
  const A = bootA();
  /* безопасный вызов: на HEAD без фичи Sfx.tick отсутствует — проверяем
     падение gracefully (конвенция «ровно N FAIL, без падений») */
  const runA = expr => { try { A.run(expr); return null; } catch (e) { return e; } };

  A.reset();
  A.stats.oscs = 0; A.stats.bufs = 0;
  const e1 = runA(`Sfx.muted = true; Sfx.tick(3)`);
  t('A: тик под мьютом — no-op (ни осциллятора, ни шумового буфера)',
    e1 === null && A.stats.oscs === 0 && A.stats.bufs === 0);
  if (e1) console.log('      ' + e1.message);

  A.reset();
  A.stats.oscs = 0; A.stats.bufs = 0;
  const e2 = runA(`Sfx.tick(3)`);
  t('A: тик без мьютa — звук планируется (осциллятор + шумовой буфер)',
    e2 === null && A.stats.oscs >= 1 && A.stats.bufs >= 1);
  if (e2) console.log('      ' + e2.message);

  A.reset();
  const e3 = runA(`Sfx.tick(5); Sfx.tick(1); Sfx.tick(); Sfx.tick(0); Sfx.tick(9)`);
  t('A: tick(5)/tick(1)/tick() без аргумента/tick(0)/tick(9) — без падений (тон клампится)',
    e3 === null);
  if (e3) console.log('      ' + e3.message);
}

/* ==================================================================
   Стенд B: игровой harness — сторож через настоящий update()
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

function bootB() {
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
      /* terrain.js зовёт и new ImageData(data, w, h), и new ImageData(w, h) */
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
  for (const f of ['util.js', 'props.js', 'weapons.js', 'terrain.js', 'game.js',
    'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
    vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
  }
  /* звук заглушён (конвенция отладки); tick — счётчик логики сторожа */
  vm.runInContext(`
    Sfx.ensure = function () { return false; };
    globalThis.__ticks = [];
    Sfx.tick = function (n) { globalThis.__ticks.push(n); };
    Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };
  `, ctx);
  return ctx;
}

const ctxB = bootB();
const get = expr => vm.runInContext(expr, ctxB);

vm.runInContext(`
  /* РОВНАЯ земля (грунт 600) — как в test-ai-retreat.js */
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
  /* базовая игра: фаза прицела, без ИИ (хот-сит), без развозки */
  globalThis.mkGame = function (opts) {
    opts = opts || {};
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = opts.mode || 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = mkFlat();
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999;
    g.guestHasToken = false;
    mkRoster(g);
    g.timer = opts.timer !== undefined ? opts.timer : TURN_TIME;
    /* Эти сценарии проверяют тиканье уже запущенного отсчёта. */
    g.timerStarted = opts.timerStarted !== undefined ? opts.timerStarted : true;
    return g;
  };
`, ctxB);

const ticks = () => get(`globalThis.__ticks`);
const resetTicks = () => get(`globalThis.__ticks.length = 0`);
const step = (g, n) => { for (let i = 0; i < n; i++) g.update(1 / 60); };

/* S1: полный ход — тик ровно раз на секунду 5/4/3/2/1, выше пяти и на нуле тихо */
{
  resetTicks();
  const g = get(`mkGame({ timer: 6.5 })`);
  step(g, 400); // 6.67 с: таймер сгорает на ~390-м кадре, далее 10 кадров нового хода
  t('S1: полный ход — тиканье ровно [5,4,3,2,1]: раз на секунду, выше пяти и на нуле тихо',
    JSON.stringify(ticks()) === '[5,4,3,2,1]');
  t('S1b: после истечения ход ушёл (таймер сброшен, фаза aim) — и новый ход молчит',
    g.phase === 'aim' && g.timer > 15);
}

/* S2: частые кадры внутри одной секунды — без дублей */
{
  resetTicks();
  const g = get(`mkGame({ timer: 5.5 })`);
  step(g, 70); // 1.17 с: «пятая» секунда живёт целых 60 кадров
  t('S2: плотные кадры внутри одной секунды — единственный tick(5), без дублей',
    JSON.stringify(ticks()) === '[5]');
}

/* S3: пауза — таймер замирает, тиков нет; после снятия — тик возобновляется */
{
  resetTicks();
  const g = get(`mkGame({ timer: 4.5 })`);
  g.paused = true;
  step(g, 60);
  const frozen = g.timer === 4.5 && ticks().length === 0;
  g.paused = false;
  step(g, 40); // 0.67 с — переход «четыре»
  t('S3: пауза — таймер замирает и тиков нет; после снятия — tick(4)',
    frozen && JSON.stringify(ticks()) === '[4]');
}

/* S4: полёт (отход) — тиков нет; возврат в aim на той же секунде — без дубля */
{
  resetTicks();
  const g = get(`mkGame({ timer: 5.4 })`);
  step(g, 26); // 0.43 с — переход «пять»: tick(5)
  g.phase = 'flight'; g.retreatT = 3; // окно отхода (как после выстрела)
  step(g, 60); // 1 с в полёте: таймер заморожен (тикает только фаза aim)
  const duringFlight = JSON.stringify(ticks());
  g.phase = 'aim'; // двустволка: первый выстрел был — ход продолжается
  step(g, 5); // та же секунда заново — дубля нет
  t('S4: полёт (отход) — тихо; возврат в aim на той же секунде — без дубля тика',
    duringFlight === '[5]' && JSON.stringify(ticks()) === '[5]');
}

/* S5: фаза развозки — таймер стоит, тиков нет (гейт фазы) */
{
  resetTicks();
  const g = get(`mkGame({ timer: 4.3 })`);
  g.phase = 'supply'; g.supplyPhaseT = 0; g.supplyEndT = 0;
  step(g, 30);
  t('S5: фаза развозки — таймер заморожен, тиков нет',
    ticks().length === 0 && g.timer === 4.3 && g.phase === 'supply');
}

/* S6: наблюдатель (гость) — тики из целых секунд снапшота tl; дубли молчат */
{
  resetTicks();
  const g = get(`mkGame({ mode: 'guest', timer: 5 })`);
  step(g, 10); // первая «пятая» — запоминается молча (как вход наблюдателя посреди хода)
  g.timer = 4; // следующий снапшот (tl — целая секунда)
  step(g, 10);
  g.timer = 4; // дубль снапшота — та же секунда
  step(g, 10);
  g.timer = 3;
  step(g, 10);
  t('S6: наблюдатель — тики из целых секунд снапшота [4,3], дубли молчат',
    JSON.stringify(ticks()) === '[4,3]');
}

/* Смоук: реальный матч (startMatch, turnTime 10, бот) — без исключений,
   полный отсчёт прозвучал; _tickLast сброшен стартом матча.
   620 кадров: ход команды 0 (без ввода) сгорает на 600-м; бот на ходу 2
   успевает пройти ≤50 px (мины раскиданы ≥150 px от котов) — детерминизм. */
{
  resetTicks();
  let err = null;
  let g = null;
  let tickLastAtStart = null;
  try {
    g = get(`new Game()`);
    g.onToast = () => {};
    g.startMatch({ mode: 'ai', seed: 777, turnTime: 10 });
    tickLastAtStart = g._tickLast;
    /* Первое действие игрока запускает новый таймер; на старом коде
       это просто один кадр ходьбы, поведение сгорания не меняется. */
    g.keyDir = 1;
    g.update(1 / 60);
    g.keyDir = 0;
    step(g, 620);
  } catch (e) { err = e; }
  t('Смоук: startMatch (turnTime 10, бот) + 620 кадров — без исключений', err === null);
  if (err) console.log('      ' + err.message);
  t('Смоук: в реальном матче прозвучал полный отсчёт [5,4,3,2,1] и больше ничего',
    JSON.stringify(ticks()) === '[5,4,3,2,1]');
  t('Смоук: startMatch сбрасывает _tickLast (тиканье прошлой партии не переезжает)',
    tickLastAtStart === -1);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
