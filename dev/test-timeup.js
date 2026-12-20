/* Headless-проверка тоста «⏳ Время вышло!» при сгорании таймера хода
   (идея бэклога DEVLOG.md №43, версия 1.0.43):
   - skipTurn(byTimer) (game.js): при сгорании таймера тост отличается от
     ручного пропуска — «⏳ Время вышло! <имя> пропускает ход»; ручной
     пропуск (Enter/кнопка, ИИ, ввод гостя, sk от гостя с жетоном) оставляет
     прежний текст «<имя> пропускает ход» (регрессия);
   - единственная точка вызова с byTimer — истечение таймера в updateSim;
   - guard фазы/состояния не тронут: вне фазы aim тоста нет;
   - гость с жетоном: свой сгоревший таймер тостит сам гость, жетон
     возвращается тем же {k:'ret', sk:1} — ПРОТОКОЛ НЕ ТРОНУТ (ни новых
     полей, ни новых видов сообщений);
   - наблюдатель MP: его таймер локально НЕ сгорает (updateGuest не тикает
     this.timer — остаток едет полем tl снапшота), тост остаётся
     simulator-local — смену хода наблюдатель видит снапшотом;
   - смоук: реальный матч (startMatch, turnTime 10) — ровно один тост
     «Время вышло» на сгоревший ход команды 0, без исключений.
   Стенд — игровой harness как test-timer-tick.js (vm + DOM-заглушки, звук
   заглушён по конвенции отладки); net.js грузится, Net.send — счётчик
   сообщений (сценарий гостя с жетоном). */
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
const aiSrc = src('js/ai.js');
const mainSrc = src('js/main.js');

t('game.js: skipTurn принимает byTimer — причина пропуска различается',
  /skipTurn\(byTimer\) \{/.test(gameSrc));
t('game.js: тост ветвится по byTimer — префикс «⏳ Время вышло! » у сгоревшего таймера',
  /skipTurn\(byTimer\) \{[\s\S]{0,900}?byTimer \? '⏳ Время вышло! '/.test(gameSrc));
t('game.js: ЕДИНСТВЕННЫЙ вызов с byTimer — истечение таймера в updateSim',
  /if \(this\.timer <= 0\) \{ this\.timer = 0; this\.skipTurn\(true\); \}/.test(gameSrc) &&
  (gameSrc.match(/skipTurn\(true\)/g) || []).length === 1);
t('game.js: ручной вызов хоста (ввод гостя k:skip и ret sk) прежний — без аргумента',
  /m\.k === 'skip'\) \{ if \(this\.phase === 'aim' && this\.turnTeam === 1\) this\.skipTurn\(\); \}/.test(gameSrc) &&
  /if \(m\.sk\) this\.skipTurn\(\); else this\.passTurn\(\);/.test(gameSrc));
t('ai.js: пропуск бота (нет оружия) прежний — без аргумента',
  /this\.skipTurn\(\); return;/.test(aiSrc));
t('main.js: ручной пропуск (Enter) прежний — без аргумента',
  /game\.skipTurn\(\);/.test(mainSrc));
t('протокол не тронут: ret-сообщение то же {s:i, k:ret, sk} — без новых полей',
  /Net\.send\(\{ s: 'i', k: 'ret', sk: sk \? 1 : 0 \}\)/.test(gameSrc));
t('протокол не тронут: остаток таймера по-прежнему едет полем tl снапшота',
  /tl: Math\.max\(0, Math\.ceil\(this\.timer\)\)/.test(gameSrc));

/* ==================================================================
   Стенд: игровой harness (vm + DOM-заглушки) + net.js со счётчиком send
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
for (const f of ['util.js', 'props.js', 'weapons.js', 'terrain.js', 'net.js',
  'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
  vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
}
/* звук заглушён (конвенция отладки); Net.send — счётчик сообщений */
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__sent = [];
  Net.send = function (m) { globalThis.__sent.push(m); };
  Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };
`, ctx);

const get = expr => vm.runInContext(expr, ctx);

vm.runInContext(`
  /* РОВНАЯ земля (грунт 600) — как в test-timer-tick.js */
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
    g.turnTeam = opts.turnTeam !== undefined ? opts.turnTeam : 0;
    g.turnIdx = 0;
    g.terrain = mkFlat();
    g.onToast = (msg) => { globalThis.__toasts.push(msg); };
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999;
    g.guestHasToken = !!opts.guestHasToken;
    mkRoster(g);
    g.timer = opts.timer !== undefined ? opts.timer : TURN_TIME;
    /* Сценарии сгорания проверяют уже ЗАПУЩЕННЫЙ таймер. Отдельный тест
       timer-start проверяет, что до действия он стоит. */
    g.timerStarted = opts.timerStarted !== undefined ? opts.timerStarted : true;
    return g;
  };
  globalThis.__toasts = [];
  globalThis.resetLog = function () { globalThis.__toasts.length = 0; globalThis.__sent.length = 0; };
`, ctx);

const toasts = () => get(`globalThis.__toasts`);
const sent = () => get(`globalThis.__sent`);
const resetLog = () => get(`resetLog()`);
const step = (g, n) => { for (let i = 0; i < n; i++) g.update(1 / 60); };

/* S1: сгоревший таймер (хот-сит) — тост «⏳ Время вышло! …» РОВНО ОДИН раз,
   ход ушёл команде соперника, таймер сброшен */
{
  resetLog();
  const g = get(`mkGame({ timer: 0.4 })`);
  step(g, 40); // 0.67 с: таймер сгорает на ~24-м кадре, далее кадры нового хода
  t('S1: сгорание таймера — тост «⏳ Время вышло! <имя> пропускает ход» ровно один',
    toasts().length === 1 && /^⏳ Время вышло! .+ пропускает ход$/.test(toasts()[0]));
  t('S1b: имя в тосте — пропустивший кот (команда 0, Кот0.0)',
    toasts()[0] === '⏳ Время вышло! Кот0.0 пропускает ход');
  t('S1c: ход ушёл сопернику (turnTeam 1, фаза aim, таймер сброшен и тикает заново)',
    g.turnTeam === 1 && g.phase === 'aim' && g.timer > 15 && g.timer <= get(`TURN_TIME`));
}

/* S2: ручной пропуск — прежний текст БЕЗ префикса (регрессия) */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.skipTurn();
  t('S2: ручной пропуск skipTurn() — прежний текст «<имя> пропускает ход» без префикса',
    toasts().length === 1 && toasts()[0] === 'Кот0.0 пропускает ход');
  t('S2b: ручной пропуск тоже уводит ход (turnTeam 1)', g.turnTeam === 1);
}

/* S3: guard фазы/состояния — вне фазы aim тоста НЕТ (даже с byTimer) */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.phase = 'flight';
  g.skipTurn(true);
  g.phase = 'aim'; g.state = 'over';
  g.skipTurn(true);
  t('S3: вне фазы aim и не в игре — ни тоста, ни смены хода (guard не тронут)',
    toasts().length === 0 && g.turnTeam === 0);
}

/* S4: гость С жетоном — свой сгоревший таймер тостит сам гость (префикс есть),
   жетон возвращается тем же {k:'ret', sk:1} — протокол не тронут */
{
  resetLog();
  get(`Net.connected = true`);
  const g = get(`mkGame({ mode: 'guest', guestHasToken: true, timer: 0.4, turnTeam: 1 })`);
  step(g, 40);
  const rets = sent().filter(m => m.k === 'ret');
  t('S4: гость с жетоном — тост сгоревшего таймера со ВСЕМ префиксом (симулирует сам гость)',
    toasts().length === 1 && toasts()[0] === '⏳ Время вышло! Кот1.0 пропускает ход');
  t('S4b: жетон возвращён тем же сообщением {s:i, k:ret, sk:1} — новых полей нет',
    rets.length === 1 && rets[0].s === 'i' && rets[0].k === 'ret' && rets[0].sk === 1 &&
    Object.keys(rets[0]).length === 3);
  t('S4c: жетон снят (guestHasToken false), ход НЕ пересчитан локально (turnTeam тот же)',
    g.guestHasToken === false && g.turnTeam === 1);
  get(`Net.connected = false`);
}

/* S5: наблюдатель MP (гость БЕЗ жетона) — таймер локально НЕ сгорает:
   updateGuest не тикает this.timer, тостов нет (смену хода он видит
   снапшотом — деградация мягкая, пометка в коде game.js) */
{
  resetLog();
  const g = get(`mkGame({ mode: 'guest', guestHasToken: false, timer: 0.5 })`);
  step(g, 90); // 1.5 с наблюдением: таймер 0.5 не тикает и не сгорает
  t('S5: наблюдатель — таймер не тикает локально (0.5), тостов нет',
    g.timer === 0.5 && toasts().length === 0);
}

/* Смоук: реальный матч (startMatch, turnTime 10, бот) — ровно один тост
   «Время вышло» на сгоревший ход команды 0 (ход бота за 620 кадров не
   успевает ни сгореть, ни пропустить), без исключений. */
{
  resetLog();
  let err = null;
  try {
    /* игра и её onToast создаются ВНУТРИ vm: замыкание тоста должно пушить
       в globalThis КОНТЕКСТА (Node-global без __toasts — грабля crossed-
       контекстных замыканий) */
    get(`
      globalThis.__smoke = new Game();
      __smoke.onToast = (m) => { globalThis.__toasts.push(m); };
      __smoke.startMatch({ mode: 'ai', seed: 777, turnTime: 10 });
      /* Новая механика: для сгорания нужно первое действие игрока.
         Один кадр ходьбы запускает таймер; на старом коде это просто движение. */
      __smoke.keyDir = 1;
      __smoke.update(1 / 60);
      __smoke.keyDir = 0;
    `);
    const g = get(`__smoke`);
    step(g, 620);
  } catch (e) { err = e; }
  t('Смоук: startMatch (turnTime 10, бот) + 620 кадров — без исключений', err === null);
  if (err) console.log('      ' + (err.stack || err.message));
  const timeup = toasts().filter(m => m.includes('Время вышло'));
  t('Смоук: в реальном матче ровно один тост «Время вышло» (сгоревший ход команды 0)',
    timeup.length === 1);
  t('Смоук: прочих тостов «пропускает ход» в матче нет (бот не пропускал)',
    !toasts().some(m => m.includes('пропускает ход') && !m.includes('Время вышло')));
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
