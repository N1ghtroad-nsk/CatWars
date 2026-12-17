/* Headless-проверка тоста «🐾 Последний кот отряда!» (идея бэклога
   improvements.md №57, версия 1.0.45):
   - _lastCatAlert (game.js): когда у команды остаётся ЕДИНСТВЕННЫЙ кот —
     тост «🐾 Последний кот отряда: <имя>!» РОВНО ОДИН раз + Sfx.lead();
   - проверка стоит в _countDeath и покрывает ВСЕ четыре точки смерти:
     симулятор (смерть в damageCat, падение за карту, утопление в
     updateCats) и наблюдатель MP (событие die снапшота);
   - дедуп: один тост на команду за матч (флаг _lastCatDone + _deathSeen):
     добивание павшего и повторное событие die тостов не дают;
   - ноль живых — тоста нет (матч заканчивается, checkWipe/endMatch);
   - первая смерть (живых ≥ 2) — тишина про «последнего кота» (с 1.0.48 на
     первом падении матча тостится «первая кровь» — журнал чистится в
     сценариях); тостятся ОБЕ команды (хот-сит);
   - сброс флага в новой партии (startMatch) — тост снова возможен;
   - ПРОТОКОЛ НЕ ТРОНУТ: событие die уже несёт team/idx — новых полей нет,
     старый формат события (без поля причины c) наблюдатель переваривает;
   - смоук: реальный матч (startMatch + 620 кадров) и полное уничтожение
     отряда (endMatch после pendingOver) — без исключений.
   Стенд — игровой harness как test-timeup.js (vm + DOM-заглушки, звук
   заглушён по конвенции отладки); Sfx.lead — счётчик вызовов. */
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

t('game.js: _countDeath зовёт _lastCatAlert — проверка живых после КАЖДОЙ смерти',
  /_countDeath\(team, idx, cause\) \{[\s\S]{0,500}?this\._lastCatAlert\(team\);/.test(gameSrc));
t('game.js: _lastCatAlert определён — гейт флага, фильтр alive, тост с именем, Sfx.lead',
  /_lastCatAlert\(team\) \{[\s\S]{0,900}?this\._lastCatDone\[team\] && |if \(this\._lastCatDone\[team\]\) return;[\s\S]{0,300}?this\.cats\.filter\(c => c\.team === team && c\.alive\)[\s\S]{0,200}?alive\.length !== 1[\s\S]{0,400}?this\.toast\('🐾 Последний кот отряда: ' \+ alive\[0\]\.name \+ '!'\);[\s\S]{0,200}?Sfx\.lead\(\);/.test(gameSrc));
t('game.js: флаг _lastCatDone инициализируется в конструкторе И сбрасывается в startMatch (2 места)',
  (gameSrc.match(/this\._lastCatDone = \[false, false\];/g) || []).length === 2);
t('game.js: в _lastCatAlert нет сетевых вызовов — протокол не тронут (тост локален)',
  !/_lastCatAlert\(team\) \{[\s\S]{0,1200}?pushEvent|_lastCatAlert\(team\) \{[\s\S]{0,1200}?Net\.send/.test(gameSrc));
t('протокол не тронут: события die те же (team/idx/c; water/x у утопления) — без новых полей',
  /pushEvent\(\{ k: 'die', team: c\.team, idx: c\.idx, c: causeKey \}\)/.test(gameSrc) &&
  /pushEvent\(\{ k: 'die', team: c\.team, idx: c\.idx, c: 'fall' \}\)/.test(gameSrc) &&
  /pushEvent\(\{ k: 'die', team: c\.team, idx: c\.idx, water: true, x: c\.x \| 0, c: 'water' \}\)/.test(gameSrc));
t('наблюдатель по-прежнему считает смерть тем же _countDeath (событие die applySnapshot)',
  /this\._countDeath\(e\.team, e\.idx, cause\);/.test(gameSrc));

/* ==================================================================
   Стенд: игровой harness (vm + DOM-заглушки) + Sfx.lead — счётчик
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
/* звук заглушён (конвенция отладки); Sfx.lead — счётчик; Net.send — счётчик */
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__leadCount = 0;
  Sfx.lead = function () { globalThis.__leadCount++; };
  globalThis.__sent = [];
  Net.send = function (m) { globalThis.__sent.push(m); };
  Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };
`, ctx);

const get = expr => vm.runInContext(expr, ctx);

vm.runInContext(`
  /* РОВНАЯ земля (грунт 600) — как в test-timeup.js */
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
    return g;
  };
  globalThis.__toasts = [];
  globalThis.resetLog = function () { globalThis.__toasts.length = 0; globalThis.__sent.length = 0; globalThis.__leadCount = 0; };
`, ctx);

const toasts = () => get(`globalThis.__toasts`);
const sent = () => get(`globalThis.__sent`);
const leadCount = () => get(`globalThis.__leadCount`);
const resetLog = () => get(`resetLog()`);
const step = (g, n) => { for (let i = 0; i < n; i++) g.update(1 / 60); };
const LAST = '🐾 Последний кот отряда: ';

/* S1: смерть в damageCat — первая (живых ≥ 2) молчит про «последнего кота»
   (первая кровь матча тостится — 1.0.48; журнал чистим), вторая (остался
   ОДИН) тостит РОВНО ОДИН раз с именем выжившего + Sfx.lead; третья
   (ноль живых) — тишина (матч закончится через checkWipe/endMatch) */
{
  resetLog();
  const g = get(`mkGame({})`);
  const cat = i => g.cats[i];
  g.damageCat(cat(0), 999, 1, 'boom'); // 3 → 2 живых (первая кровь матча — 1.0.48)
  t('S1: первая смерть (живых ≥ 2) — тоста «последний кот» нет',
    !toasts().some(m => m.startsWith(LAST)));
  resetLog(); // первая кровь засчитана — сценарий «последнего кота» с чистого журнала
  g.damageCat(cat(1), 999, 1, 'boom'); // 2 → 1 живой
  t('S1b: остался ОДИН кот — тост РОВНО ОДИН с именем выжившего (Кот0.2)',
    toasts().length === 1 && toasts()[0] === LAST + 'Кот0.2!');
  t('S1c: тихий акцент Sfx.lead() — ровно один вызов', leadCount() === 1);
  g.damageCat(cat(2), 999, 1, 'boom'); // 1 → 0 живых
  t('S1d: ноль живых — повторного тоста нет (победителя скажет финальный экран)',
    toasts().length === 1 && leadCount() === 1);
  t('S1e: добивание/повторный _countDeath того же кота — тишина (_deathSeen + флаг)',
    (() => { g._countDeath(0, 2, 'boom'); g._countDeath(0, 2, 'boom'); return toasts().length === 1; })());
}

/* S2: падение за карту — та же проверка живых срабатывает (кот teleport'нут
   за нижний край: окно поиска грунта уходит за карту — приземления нет) */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[1], 999, 1, 'boom'); // Кот0.1 — 3 → 2 живых (первая кровь — 1.0.48)
  resetLog(); // журнал чистим — сценарий «последнего кота»
  g.cats[2].y = get(`WORLD_H`) + 100;     // Кот0.2 — за карту
  step(g, 2);
  t('S2: падение за карту до последнего кота — тост с именем выжившего (Кот0.0)',
    toasts().length === 1 && toasts()[0] === LAST + 'Кот0.0!' && leadCount() === 1);
  t('S2b: кот мёртв (alive false), deathCause — fall',
    g.cats[2].alive === false && g.cats[2].deathCause === 'fall');
}

/* S3: утопление — тот же путь; тост утопления НЕ сломан (обе строки рядом) */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[1], 999, 1, 'boom'); // 3 → 2 живых (первая кровь — 1.0.48)
  resetLog(); // журнал чистим — сценарий «последнего кота»
  const xx = g.cats[2].x;
  g._inWater = (x, y) => x === xx;        // вода только под Кот0.2
  step(g, 2);
  const last = toasts().filter(m => m.startsWith(LAST));
  t('S3: утопление до последнего кота — тост «Последний кот отряда» ровно один',
    last.length === 1 && last[0] === LAST + 'Кот0.0!' && leadCount() === 1);
  t('S3b: тост утопления по-прежнему на месте (регрессия 1.0.x)',
    toasts().some(m => m.includes('под воду')));
}

/* S4: наблюдатель MP — тост из события die снапшота (buildSnapshot → JSON
   round-trip → applySnapshot); симулятор тостит сам (обе стороны локальны) */
{
  resetLog();
  const g1 = get(`mkGame({ mode: 'host' })`);
  const g2 = get(`mkGame({ mode: 'guest' })`);
  g1.damageCat(g1.cats[0], 999, 1, 'boom'); // первая кровь матча (1.0.48)
  resetLog(); // журнал чистим — сценарий «последнего кота»
  g1.damageCat(g1.cats[1], 999, 1, 'boom');
  t('S4: симулятор тостит сам (хост — смерть своего кота до последнего)',
    toasts().length === 1 && toasts()[0] === LAST + 'Кот0.2!');
  resetLog();
  const s = JSON.parse(JSON.stringify(g1.buildSnapshot()));
  g2.applySnapshot(s);
  /* наблюдатель переигрывает ОБА события die: первая кровь (1.0.48) +
     последний кот — два тоста и два акцента */
  t('S4b: наблюдатель строит тост из события die (то же имя выжившего)',
    toasts().filter(m => m.startsWith(LAST)).length === 1 &&
    toasts().find(m => m.startsWith(LAST)) === LAST + 'Кот0.2!' && leadCount() === 2);
  t('S4c: повторное применение того же снапшота — тишина (_deathSeen)',
    (() => { g2.applySnapshot(JSON.parse(JSON.stringify(s))); return toasts().filter(m => m.startsWith(LAST)).length === 1; })());
  t('S4d: сетевых сообщений тост не породил (протокол не тронут)', sent().length === 0);
}

/* S5: старый симулятор — событие die БЕЗ поля причины c (старый формат):
   наблюдатель не падает, тост работает */
{
  resetLog();
  const g1 = get(`mkGame({ mode: 'host' })`);
  g1.damageCat(g1.cats[0], 999, 1, 'boom');
  g1.damageCat(g1.cats[1], 999, 1, 'boom');
  const s = JSON.parse(JSON.stringify(g1.buildSnapshot()));
  s.e.forEach(e => { if (e.k === 'die') delete e.c; }); // старый формат
  resetLog(); // тост симулятора g1 уже засчитан — чистим журнал для наблюдателя
  const g2 = get(`mkGame({ mode: 'guest' })`);
  let err = null;
  try { g2.applySnapshot(s); } catch (e) { err = e; }
  t('S5: старый формат события die (без c) — без падений, тост тот же',
    err === null && toasts().filter(m => m.startsWith(LAST)).length === 1 &&
    toasts().find(m => m.startsWith(LAST)) === LAST + 'Кот0.2!');
  if (err) console.log('      ' + (err.stack || err.message));
}

/* S6: хот-сит — тостится и команда 1 (тост не гейтится по стороне) */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[3], 999, 0, 'boom'); // первое падение матча — 🔵 Дворовые (1.0.48)
  resetLog(); // журнал чистим — сценарий «последнего кота»
  g.damageCat(g.cats[4], 999, 0, 'boom');
  t('S6: команда 1 (хот-сит) — тост с именем её выжившего (Кот1.2)',
    toasts().length === 1 && toasts()[0] === LAST + 'Кот1.2!');
}

/* S7: новая партия сбрасывает флаг — тост снова возможен */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[0], 999, 1, 'boom');
  g.damageCat(g.cats[1], 999, 1, 'boom');
  t('S7: до startMatch тост был', toasts().some(m => m.startsWith(LAST)));
  get(`
    __smoke2 = new Game();
    __smoke2.onToast = (m) => { globalThis.__toasts.push(m); };
    __smoke2.startMatch({ mode: 'ai', seed: 42, turnTime: 10 });
  `);
  const g2 = get(`__smoke2`);
  t('S7b: startMatch сбросил флаг _lastCatDone (новая партия — чистый лист)',
    JSON.stringify(g2._lastCatDone) === '[false,false]');
  resetLog();
  let guard = 0;
  while (g2.cats.filter(c => c.team === 0 && c.alive).length > 1 && guard++ < 10) {
    g2.damageCat(g2.cats.find(c => c.team === 0 && c.alive), 999, 1, 'boom');
  }
  const nm = g2.cats.find(c => c.team === 0 && c.alive).name;
  /* в новой партии срабатывают ОБА тоста chokepoint'а: первая кровь
     (первое падение, 1.0.48) и последний кот (добивание до одного) */
  t('S7c: в новой партии тост снова срабатывает (имя выжившего новое)',
    toasts().filter(m => m.startsWith(LAST)).length === 1 &&
    toasts().find(m => m.startsWith(LAST)) === LAST + nm + '!');
}

/* Смоук A: реальный матч (startMatch, turnTime 10, бот) + 620 кадров —
   без исключений (смерти в окне могут не случиться — проверяем только
   живучесть и форматных тостов) */
{
  resetLog();
  let err = null;
  try {
    get(`
      globalThis.__smoke = new Game();
      __smoke.onToast = (m) => { globalThis.__toasts.push(m); };
      __smoke.startMatch({ mode: 'ai', seed: 777, turnTime: 10 });
    `);
    step(get(`__smoke`), 620);
  } catch (e) { err = e; }
  t('Смоук A: startMatch (bot, turnTime 10) + 620 кадров — без исключений', err === null);
  if (err) console.log('      ' + (err.stack || err.message));
  t('Смоук A: тосты «Последний кот отряда» в окне — не более одного на команду и с именем',
    toasts().filter(m => m.startsWith(LAST)).length <= 2 &&
    toasts().filter(m => m.startsWith(LAST)).every(m => /^🐾 Последний кот отряда: .+!$/.test(m)));
}

/* Смоук B: полное уничтожение отряда — тост один, матч завершается
   (pendingOver → endMatch через ~1.1 с), добивание тост не дублирует */
{
  resetLog();
  let err = null;
  const g = get(`mkGame({})`);
  try {
    g.damageCat(g.cats[3], 999, 0, 'boom');
    g.damageCat(g.cats[4], 999, 0, 'boom');
    g.damageCat(g.cats[5], 999, 0, 'boom'); // отряд команды 1 уничтожен
  } catch (e) { err = e; }
  t('Смоук B1: уничтожение отряда — тост «последний кот» РОВНО ОДИН (Кот1.2 — выживший до третьего удара); первая кровь (1.0.48) тоже сработала ровно раз',
    err === null && toasts().filter(m => m.startsWith(LAST)).length === 1 &&
    toasts().find(m => m.startsWith(LAST)) === LAST + 'Кот1.2!' &&
    toasts().filter(m => m.startsWith('🩸')).length === 1);
  try { step(g, 150); } catch (e) { err = e; }
  t('Смоук B2: pendingOver → endMatch (state over) через 150 кадров, без исключений',
    err === null && g.state === 'over');
  t('Смоук B3: после конца матча тостов «Последний кот» не добавилось',
    toasts().filter(m => m.startsWith(LAST)).length === 1);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
