/* Headless-проверка тоста «🩸 Первая кровь матча» (идея бэклога
   improvements.md №74, версия 1.0.48):
   - _firstBloodAlert (game.js): ПЕРВОЕ падение матча тостится РОВНО
     ОДИН раз — «🩸 Первая кровь матча: <цвет> <команда>!» + Sfx.lead();
   - проверка стоит в _countDeath и покрывает ВСЕ пути смерти:
     симулятор (смерть в damageCat, падение за карту, утопление в
     updateCats) и наблюдатель MP (событие die снапшота);
   - дедуп: один тост на матч (флаг _firstBloodDone + _deathSeen):
     добивание павшего и повторное событие die тостов не дают;
   - формулировка — о команде ЖЕРТВЫ (виновника _countDeath не знает,
     протокол не тронут): тостятся ОБЕ команды (хот-сит);
   - соседи по chokepoint'у: «первая кровь» и «последний кот» не мешают
     друг другу (первое падение при живых ≥ 2 — только первая кровь);
   - сброс флага в новой партии (startMatch) — тост снова возможен;
   - ПРОТОКОЛ НЕ ТРОНУТ: событие die уже несёт team/idx — новых полей нет,
     старый формат события (без поля причины c) наблюдатель переваривает;
   - смоук: реальный матч (startMatch + 620 кадров) и полное уничтожение
     отряда (endMatch после pendingOver) — без исключений.
   Стенд — игровой harness как test-lastcat.js (vm + DOM-заглушки, звук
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

t('game.js: _countDeath зовёт _firstBloodAlert — проверка стоит ПОСЛЕ guard\'а _deathSeen',
  /_countDeath\(team, idx, cause\) \{[\s\S]{0,300}?_deathSeen\.add\(key\)[\s\S]{0,400}?this\._firstBloodAlert\(team\);/.test(gameSrc));
t('game.js: _firstBloodAlert определён — гейт флага, тост с меткой команды, Sfx.lead',
  /_firstBloodAlert\(team\) \{[\s\S]{0,600}?if \(this\._firstBloodDone\) return;[\s\S]{0,200}?this\._firstBloodDone = true;[\s\S]{0,300}?this\.toast\('🩸 Первая кровь матча: ' \+ \(team === 0 \? '🔴 ' : '🔵 '\) \+ TEAM_NAMES\[team\] \+ '!'\);[\s\S]{0,200}?Sfx\.lead\(\);/.test(gameSrc));
t('game.js: флаг _firstBloodDone инициализируется в конструкторе И сбрасывается в startMatch (2 места)',
  (gameSrc.match(/this\._firstBloodDone = false;/g) || []).length === 2);
t('game.js: в _firstBloodAlert нет сетевых вызовов — протокол не тронут (тост локален)',
  !/_firstBloodAlert\(team\) \{[\s\S]{0,1200}?pushEvent|_firstBloodAlert\(team\) \{[\s\S]{0,1200}?Net\.send/.test(gameSrc));
t('протокол не тронут: события die те же (team/idx/c; water/x у утопления) — без новых полей',
  /pushEvent\(\{ k: 'die', team: c\.team, idx: c\.idx, c: causeKey \}\)/.test(gameSrc) &&
  /pushEvent\(\{ k: 'die', team: c\.team, idx: c\.idx, c: 'fall' \}\)/.test(gameSrc) &&
  /pushEvent\(\{ k: 'die', team: c\.team, idx: c\.idx, water: true, x: c\.x \| 0, c: 'water' \}\)/.test(gameSrc));
t('наблюдатель по-прежнему считает смерть тем же _countDeath (событие die applySnapshot)',
  /this\._countDeath\(e\.team, e\.idx, cause\);/.test(gameSrc));
t('регрессия: «последний кот отряда» на месте (вызов из _countDeath не заменён)',
  /this\._lastCatAlert\(team\);/.test(gameSrc));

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
const FB = '🩸 Первая кровь матча: ';
const FB_RE = /^🩸 Первая кровь матча: (🔴 Домашние|🔵 Дворовые)!$/;

/* S1: ПЕРВОЕ падение матча — тост РОВНО ОДИН раз с меткой команды
   ЖЕРТВЫ + Sfx.lead; последующие смерти — тишина; добивание/повторный
   _countDeath — тишина (_deathSeen + флаг) */
{
  resetLog();
  const g = get(`mkGame({})`);
  const cat = i => g.cats[i];
  g.damageCat(cat(0), 999, 1, 'boom'); // первое падение матча: 🔴 Домашние (3 → 2 живых)
  t('S1: первое падение — тост РОВНО ОДИН с меткой команды жертвы (🔴 Домашние)',
    toasts().length === 1 && toasts()[0] === FB + '🔴 Домашние!');
  t('S1b: тихий акцент Sfx.lead() — ровно один вызов', leadCount() === 1);
  g.damageCat(cat(3), 999, 0, 'boom'); // другая команда (3 → 2 живых): первая кровь уже потрачена, «последнего кота» ещё нет
  t('S1c: последующая смерть другой команды — тишина (тост один на матч)',
    toasts().length === 1 && leadCount() === 1);
  t('S1d: добивание/повторный _countDeath того же кота — тишина (_deathSeen + флаг)',
    (() => { g._countDeath(0, 0, 'boom'); g._countDeath(0, 0, 'boom'); return toasts().length === 1; })());
}

/* S2: первая кровь может быть у ЛЮБОЙ команды (хот-сит) — метка 🔵 */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[3], 999, 0, 'boom'); // первое падение: 🔵 Дворовые
  t('S2: первое падение команды 1 (хот-сит) — тост с меткой 🔵 Дворовые',
    toasts().length === 1 && toasts()[0] === FB + '🔵 Дворовые!');
  g.damageCat(g.cats[0], 999, 1, 'boom'); // теперь очередь команды 0 — тишина
  t('S2b: смерть другой команды после — тишина (тост один на матч)',
    toasts().length === 1 && leadCount() === 1);
}

/* S3: падение за карту — тот же путь _countDeath тостит первую кровь */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.cats[1].y = get(`WORLD_H`) + 100; // Кот0.1 — за карту (первое падение матча)
  step(g, 2);
  t('S3: падение за карту — первая кровь тостится (🔴 Домашние)',
    toasts().length === 1 && toasts()[0] === FB + '🔴 Домашние!' && leadCount() === 1);
  t('S3b: кот мёртв (alive false), deathCause — fall',
    g.cats[1].alive === false && g.cats[1].deathCause === 'fall');
}

/* S4: утопление — тот же путь; тост утопления НЕ сломан (обе строки рядом) */
{
  resetLog();
  const g = get(`mkGame({})`);
  const xx = g.cats[2].x;
  g._inWater = (x, y) => x === xx; // вода только под Кот0.2 (первое падение матча)
  step(g, 2);
  t('S4: утопление — первая кровь тостится ровно один',
    toasts().filter(m => m.startsWith(FB)).length === 1 && toasts()[0] === FB + '🔴 Домашние!');
  t('S4b: тост утопления по-прежнему на месте (регрессия 1.0.x)',
    toasts().some(m => m.includes('под воду')));
}

/* S5: наблюдатель MP — тост из события die снапшота (buildSnapshot → JSON
   round-trip → applySnapshot); симулятор тостит сам (обе стороны локальны) */
{
  resetLog();
  const g1 = get(`mkGame({ mode: 'host' })`);
  const g2 = get(`mkGame({ mode: 'guest' })`);
  g1.damageCat(g1.cats[0], 999, 1, 'boom');
  t('S5: симулятор тостит сам (первое падение его мира)',
    toasts().length === 1 && toasts()[0] === FB + '🔴 Домашние!');
  resetLog();
  const s = JSON.parse(JSON.stringify(g1.buildSnapshot()));
  g2.applySnapshot(s);
  t('S5b: наблюдатель строит тост из события die (та же метка команды)',
    toasts().length === 1 && toasts()[0] === FB + '🔴 Домашние!' && leadCount() === 1);
  t('S5c: повторное применение того же снапшота — тишина (_deathSeen)',
    (() => { g2.applySnapshot(JSON.parse(JSON.stringify(s))); return toasts().length === 1; })());
  t('S5d: сетевых сообщений тост не породил (протокол не тронут)', sent().length === 0);
}

/* S6: старый симулятор — событие die БЕЗ поля причины c (старый формат):
   наблюдатель не падает, тост работает */
{
  resetLog();
  const g1 = get(`mkGame({ mode: 'host' })`);
  g1.damageCat(g1.cats[0], 999, 1, 'boom');
  const s = JSON.parse(JSON.stringify(g1.buildSnapshot()));
  s.e.forEach(e => { if (e.k === 'die') delete e.c; }); // старый формат
  resetLog(); // тост симулятора g1 уже засчитан — чистим журнал для наблюдателя
  const g2 = get(`mkGame({ mode: 'guest' })`);
  let err = null;
  try { g2.applySnapshot(s); } catch (e) { err = e; }
  t('S6: старый формат события die (без c) — без падений, тост тот же',
    err === null && toasts().length === 1 && toasts()[0] === FB + '🔴 Домашние!');
  if (err) console.log('      ' + (err.stack || err.message));
}

/* S7: соседи по chokepoint'у — первое падение при живых ≥ 2 тостит ТОЛЬКО
   первую кровь; добивание до последнего кота добавляет тост «последнего
   кота» (регрессия 1.0.45), первая кровь при этом не повторяется */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[0], 999, 1, 'boom'); // 3 → 2 живых
  t('S7: первое падение (живых ≥ 2) — только первая кровь, «последнего кота» НЕТ',
    toasts().length === 1 && toasts()[0] === FB + '🔴 Домашние!' &&
    !toasts().some(m => m.startsWith('🐾')));
  g.damageCat(g.cats[1], 999, 1, 'boom'); // 2 → 1 живой
  t('S7b: добивание до последнего — тост «последнего кота» на месте, первая кровь НЕ повторилась',
    toasts().length === 2 && toasts()[0] === FB + '🔴 Домашние!' &&
    toasts()[1] === '🐾 Последний кот отряда: Кот0.2!' && leadCount() === 2);
}

/* S8: новая партия сбрасывает флаг — тост снова возможен */
{
  resetLog();
  const g = get(`mkGame({})`);
  g.damageCat(g.cats[0], 999, 1, 'boom');
  t('S8: до startMatch тост был', toasts().some(m => m.startsWith(FB)));
  get(`
    __smoke2 = new Game();
    __smoke2.onToast = (m) => { globalThis.__toasts.push(m); };
    __smoke2.startMatch({ mode: 'ai', seed: 42, turnTime: 10 });
  `);
  const g2 = get(`__smoke2`);
  t('S8b: startMatch сбросил флаг _firstBloodDone (новая партия — чистый лист)',
    g2._firstBloodDone === false);
  resetLog();
  g2.damageCat(g2.cats.find(c => c.team === 0 && c.alive), 999, 1, 'boom');
  t('S8c: в новой партии тост снова срабатывает (ровно один)',
    toasts().filter(m => m.startsWith(FB)).length === 1 && leadCount() === 1);
}

/* Смоук A: реальный матч (startMatch, turnTime 10, бот) + 620 кадров —
   без исключений; первая кровь — не более ОДНОГО тоста за матч, формат
   строгий (смерти в окне могут не случиться — проверяем живучесть) */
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
  t('Смоук A: тостов «первая кровь» в окне — не более одного, формат строгий',
    toasts().filter(m => m.startsWith(FB)).length <= 1 &&
    toasts().filter(m => m.startsWith(FB)).every(m => FB_RE.test(m)));
}

/* Смоук B: полное уничтожение отряда — первая кровь ровно ОДИН раз,
   матч завершается (pendingOver → endMatch через ~1.1 с) */
{
  resetLog();
  let err = null;
  const g = get(`mkGame({})`);
  try {
    g.damageCat(g.cats[3], 999, 0, 'boom'); // первое падение: 🔵 Дворовые
    g.damageCat(g.cats[4], 999, 0, 'boom');
    g.damageCat(g.cats[5], 999, 0, 'boom'); // отряд команды 1 уничтожен
  } catch (e) { err = e; }
  t('Смоук B1: уничтожение отряда — первая кровь РОВНО ОДИН раз (🔵 Дворовые)',
    err === null && toasts().filter(m => m.startsWith(FB)).length === 1 &&
    toasts().find(m => m.startsWith(FB)) === FB + '🔵 Дворовые!');
  try { step(g, 150); } catch (e) { err = e; }
  t('Смоук B2: pendingOver → endMatch (state over) через 150 кадров, без исключений',
    err === null && g.state === 'over');
  t('Смоук B3: после конца матча тост «первая кровь» не добавился',
    toasts().filter(m => m.startsWith(FB)).length === 1);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
