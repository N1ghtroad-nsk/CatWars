/* Headless-проверка «памяти арсенала» — любимых орудий за матчи (идея
   бэклога DEVLOG.md №63, версия 1.0.47):
   - wstatsLoad/wstatsBump (game.js): счётчик выстрелов в localStorage
     (catz-wstats — массив по индексу оружия); пустое/битое/мусорное значение
     → нули (молчаливый сброс, как у рекорда); таблица выровнена по длине
     ТЕКУЩЕЙ WEAPONS (новое оружие — хвост нулями);
   - точки роста: tryFire (ЛЮБАЯ ветка выстрела — единственная точка после
     stats.shots) и placeBeam (балка — та же трата заряда); ГЕЙТ — только
     свои выстрелы (localTeam()): бот в ai-режиме и чужая команда не считаются,
     в хот-сите считаются обе (общая клавиатура);
   - показ (main.js): favoriteWeaponsHtml — топ-3 по убыванию (иконка iconHTML
     + имя из таблицы + «×N»), нули → пустая строка; onOver наполняет
     #go-weapons и скрывает блок без выстрелов (приём секрета/MVP);
   - ПРОТОКОЛ НЕ ТРОНУТ: счётчик локален — в снапшоты/события не идёт
     (массив кота по-прежнему 9 полей, сетевых вызовов в wstats-коде нет);
   - приватный режим (localStorage бросает) — бой не падает, выстрелы живут;
   - смоук: матч + кадры + выстрел — без исключений.
   Стенд — полный harness как test-mute-persist.js (ВСЕ скрипты включая
   main.js, DOM-заглушки, Map-localStorage). Доступ к новым символам — через
   safeGet (на HEAD без фичи проверки честно FAIL, без крашей). Каждый
   многооперационный eval — в IIFE: top-level const в vm разделяет глобальную
   лексическую область между вызовами. */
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
const mainSrc = src('js/main.js');
const htmlSrc = src('index.html');
const cssSrc = src('css/style.css');

t('game.js: WSTATS_KEY = catz-wstats; wstatsLoad/wstatsBump определены',
  /const WSTATS_KEY = 'catz-wstats';/.test(gameSrc) &&
  /function wstatsLoad\(\)/.test(gameSrc) &&
  /function wstatsBump\(wi\)/.test(gameSrc));
t('game.js: tryFire считает только свои выстрелы — гейт localTeam после stats.shots',
  /this\.stats\.shots\[team\]\+\+;[\s\S]{0,400}?if \(team === this\.localTeam\(\)\) wstatsBump\(weaponIdx\);/.test(gameSrc));
t('game.js: placeBeam считает установку балки (тот же гейт localTeam)',
  /c\.ammo\[BEAM_WI\]--;[\s\S]{0,400}?if \(c\.team === this\.localTeam\(\)\) wstatsBump\(BEAM_WI\);/.test(gameSrc));
t('game.js: в wstats-коде нет сетевых вызовов — протокол не тронут',
  (() => {
    const m1 = gameSrc.match(/function wstatsLoad\(\) \{[\s\S]*?\n\}/);
    const m2 = gameSrc.match(/function wstatsBump\(wi\) \{[\s\S]*?\n\}/);
    return !!m1 && !!m2 && !/Net\.|pushEvent|pendingOps|pendingAmmo/.test(m1[0] + m2[0]);
  })());
t('main.js: favoriteWeaponsHtml — топ-3, иконка iconHTML, имя, «×N», нули → пустая строка',
  /function favoriteWeaponsHtml\(\) \{[\s\S]{0,900}?idx\.sort\(\(a, b\) => arr\[b\] - arr\[a\]\)[\s\S]{0,700}?k < 3[\s\S]{0,400}?iconHTML\(w, 'ic'\)[\s\S]{0,300}?×' \+ arr\[i\]/.test(mainSrc) &&
  /if \(!idx\.length\) return '';/.test(mainSrc));
t('main.js: onOver наполняет #go-weapons и скрывает пустой блок',
  /const fav = favoriteWeaponsHtml\(\);[\s\S]{0,200}?els\.goWeapons\.innerHTML = fav;[\s\S]{0,120}?els\.goWeapons\.classList\.toggle\('hidden', !fav\);/.test(mainSrc));
t('main.js: els.goWeapons = $(go-weapons)',
  /goWeapons: \$\('go-weapons'\)/.test(mainSrc));
t('index.html: блок #go-weapons есть (стартово скрыт)',
  /<div id="go-weapons" class="go-weapons hidden"><\/div>/.test(htmlSrc));
t('css: .go-weapons / .fav-row / compact-вариант',
  /\.go-weapons \{ margin-bottom: 14px; \}/.test(cssSrc) &&
  /\.fav-row \.ic/.test(cssSrc) &&
  /body\.compact \.go-weapons/.test(cssSrc));

/* ==================================================================
   Стенд: полный harness (все скрипты, DOM-заглушки) — как test-mute-persist.js
   ================================================================== */
function mkClassList() {
  const s = new Set();
  return {
    add(...c) { for (const x of c) s.add(x); },
    remove(...c) { for (const x of c) s.delete(x); },
    toggle(c, force) {
      const want = force === undefined ? !s.has(c) : !!force;
      if (want) s.add(c); else s.delete(c);
      return want;
    },
    contains(c) { return s.has(c); },
  };
}

function mkCtx2() {
  const target = {};
  return new Proxy(target, {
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
      return (...args) => args;
    },
    set(tg, p, v) { tg[p] = v; return true; },
  });
}

function mkEl(tag, id) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    id: id || '',
    className: '',
    type: '',
    title: '',
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    disabled: false,
    width: 300,
    height: 150,
    offsetWidth: 120,
    offsetHeight: 40,
    clientWidth: 1280,
    clientHeight: 720,
    scrollTop: 0,
    scrollHeight: 100,
    classList: mkClassList(),
    _ls: {},
    addEventListener(type, fn) { (this._ls[type] = this._ls[type] || []).push(fn); },
    removeEventListener() {},
    appendChild(c) { this.children.push(c); if (c) c.parentNode = this; return c; },
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      if (c) c.parentNode = null;
      return c;
    },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    setAttribute() {},
    getAttribute() { return null; },
    getBoundingClientRect() {
      return { left: 100, top: 100, right: 220, bottom: 140, width: 120, height: 40, x: 100, y: 100 };
    },
    querySelector() { return mkEl('div'); },
    querySelectorAll() { return []; },
    contains() { return false; },
    focus() {},
    blur() {},
    click() {},
    select() {},
    scrollIntoView() {},
    setPointerCapture() {},
    releasePointerCapture() {},
    getContext() { return mkCtx2(); },
  };
}

const FILES = ['util.js', 'props.js', 'terrain.js', 'net.js', 'weapons.js', 'game.js',
  'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js', 'main.js'];

/* bootB(seed) — загрузить ВСЕ скрипты со стартовым содержимым localStorage.
   seed: Map (обычный) или {throwing:true} — приватный режим (getItem бросает) */
function bootB(seed) {
  const elsById = new Map();
  const winListeners = {};
  const store = seed instanceof Map ? new Map(seed) : new Map();
  const ls = seed && seed.throwing
    ? {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('SecurityError'); },
        removeItem() {},
      }
    : {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: k => { store.delete(k); },
      };
  const ctx = vm.createContext({
    console,
    document: {
      getElementById(id) {
        if (!elsById.has(id)) elsById.set(id, mkEl(id === 'game' ? 'canvas' : 'div', id));
        return elsById.get(id);
      },
      createElement(tag) { return mkEl(tag); },
      addEventListener() {},
      removeEventListener() {},
      body: mkEl('body'),
      documentElement: mkEl('html'),
      hidden: false,
    },
    window: {
      innerWidth: 1400,
      innerHeight: 900,
      devicePixelRatio: 1,
      addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
      removeEventListener() {},
    },
    localStorage: ls,
    performance: { now: () => 0 },
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    ImageData: class ImageData {
      constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
    },
    URLSearchParams,
    location: { search: '', href: 'file:///index.html', protocol: 'file:' },
  });
  for (const f of FILES) {
    vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
  }
  const get = expr => vm.runInContext(expr, ctx);
  return { get, store, elsById };
}

/* safeGet — eval без краша (на HEAD без фичи новых символов нет → undefined,
   проверки честно FAIL); wstatsOf — счётчики из хранилища (битое/пустое → []) */
const safeGet = (B, expr) => { try { return B.get(expr); } catch (e) { return undefined; } };
const wstatsOf = B => { try { return JSON.parse(B.store.get('catz-wstats')) || []; } catch (e) { return []; } };

/* ==================================================================
   S1: wstatsLoad/wstatsBump — базовые операции
   ================================================================== */
{
  const B = bootB(new Map());
  t('S1: пустое хранилище — wstatsLoad даёт нули длины таблицы',
    safeGet(B, `(() => { const a = wstatsLoad(); return a.length === WEAPONS.length && a.every(x => x === 0); })()`) === true);
  safeGet(B, `wstatsBump(2); wstatsBump(2); wstatsBump(0)`);
  const arr = wstatsOf(B);
  t('S1b: bump\'ы пишутся в catz-wstats (индекс → счёт: 0×1, 2×2)',
    arr[0] === 1 && arr[2] === 2 && arr.length === safeGet(B, `WEAPONS.length`));
  safeGet(B, `wstatsBump(-1); wstatsBump(WEAPONS.length)`);
  const arr2 = wstatsOf(B);
  t('S1c: wstatsBump(-1) и wstatsBump(длина) — без записи и без падения',
    arr2[0] === 1 && arr2[2] === 2);
}

/* ==================================================================
   S2: битое/мусорное значение — молчаливый сброс в нули
   ================================================================== */
{
  const B = bootB(new Map([['catz-wstats', '{oops']]));
  t('S2: битый JSON — wstatsLoad даёт нули, без падения',
    safeGet(B, `wstatsLoad().every(x => x === 0)`) === true);
  safeGet(B, `wstatsBump(1)`);
  t('S2b: bump после битого — в хранилище валидный массив',
    wstatsOf(B)[1] === 1);
}
{
  const B = bootB(new Map([['catz-wstats', '{"a":1}']]));
  t('S2c: не массив — нули', safeGet(B, `wstatsLoad().every(x => x === 0)`) === true);
}
{
  const B = bootB(new Map([['catz-wstats', '[5,"x",-3,null,2.9]']]));
  t('S2d: мусор санитизируется — 5 и 2 (дробное вниз), остальное нули',
    (() => {
      const a = safeGet(B, `wstatsLoad()`);
      return Array.isArray(a) && a[0] === 5 && a[1] === 0 && a[2] === 0 && a[3] === 0 && a[4] === 2;
    })());
}

/* ==================================================================
   S3: таблица weapons выросла новой версией — хвост дополняется
   ================================================================== */
{
  const B = bootB(new Map([['catz-wstats', '[1]']]));
  safeGet(B, `setWeaponsTable(WEAPONS_DATA.concat([{ key: 'zztest', name: 'Зз-тест', icon: 'Z', ammo: 2 }]))`);
  t('S3: таблица выросла — wstatsLoad выровнен по новой длине',
    safeGet(B, `wstatsLoad().length`) === safeGet(B, `WEAPONS.length`) &&
    safeGet(B, `wstatsLoad()[0]`) === 1);
  safeGet(B, `wstatsBump(WEAPONS.length - 1)`);
  const arr = wstatsOf(B);
  t('S3b: bump по новому индексу — хранилище расширено, старый счёт цел',
    arr.length === safeGet(B, `WEAPONS.length`) && arr[0] === 1 && arr[arr.length - 1] === 1);
}

/* Старый 36-элементный массив: без маркера переносим по key (shotgun был
   в хвосте старой таблицы), с маркером — читаем как текущий порядок и
   дополняем новые хвосты травмата и флака нулём. */
{
  const old = new Array(36).fill(0);
  old[0] = 7; old[10] = 4; old[35] = 5;
  const B = bootB(new Map([['catz-wstats', JSON.stringify(old)]]));
  const a = safeGet(B, `wstatsLoad()`);
  t('S3c: старый массив без маркера переносится по key, новый хвост — нули',
    Array.isArray(a) && a.length === 39 && a[0] === 7 && a[10] === 4 && a[11] === 5 && a[36] === 0 && a[37] === 0 && a[38] === 0);
}
{
  const current = new Array(36).fill(0);
  current[0] = 3; current[35] = 6;
  const B = bootB(new Map([['catz-wstats', JSON.stringify(current)], ['catz-wstats-v', '2']]));
  const a = safeGet(B, `wstatsLoad()`);
  t('S3d: старый массив с маркером сохраняет индексы, новый хвост — нули',
    Array.isArray(a) && a.length === 39 && a[0] === 3 && a[35] === 6 && a[36] === 0 && a[37] === 0 && a[38] === 0);
}

/* ==================================================================
   S4: интеграция tryFire/placeBeam (ai-режим) — гейт localTeam
   ================================================================== */
{
  const B = bootB(new Map());
  safeGet(B, `game.startMatch({ mode: 'ai', seed: 4242 })`);
  t('S4: после startMatch — фаза прицела, ход команды 0 (регрессия)',
    safeGet(B, `game.phase === 'aim' && game.turnTeam === 0`) === true);
  const ok = safeGet(B, `game.tryFire(0, -0.7, 80, 0)`);
  t('S4b: свой выстрел (ai) — wstats[0]+1 (базука)',
    ok === true && wstatsOf(B)[0] === 1);
  /* ход бота: тот же выстрел, но команда 1 — НЕ считается (гейт localTeam) */
  safeGet(B, `game.turnTeam = 1; game.turnIdx = 0; game.phase = 'aim'`);
  const okBot = safeGet(B, `game.tryFire(1, -0.7, 80, 0)`);
  t('S4c: выстрел бота (ai) — НЕ считан (gate localTeam)',
    okBot === true && wstatsOf(B)[0] === 1);
  /* балка: установка — трата заряда, считается */
  safeGet(B, `game.turnTeam = 0; game.turnIdx = 0; game.phase = 'aim'`);
  const okB = safeGet(B, `game.placeBeam(WORLD_W / 2, 60, 0)`);
  t('S4d: установка балки — wstats[BEAM_WI]+1',
    okB === true && wstatsOf(B)[safeGet(B, `BEAM_WI`)] === 1);
}

/* ==================================================================
   S5: хот-сит — считаются обе команды (общая клавиатура)
   ================================================================== */
{
  const B = bootB(new Map());
  safeGet(B, `game.startMatch({ mode: 'hotseat', seed: 777 })`);
  safeGet(B, `game.tryFire(0, -0.7, 80, 0)`);
  safeGet(B, `game.turnTeam = 1; game.turnIdx = 0; game.phase = 'aim'`);
  safeGet(B, `game.tryFire(1, -0.7, 80, 0)`);
  t('S5: хот-сит — выстрелы обеих команд считаются (localTeam = turnTeam)',
    wstatsOf(B)[0] === 2);
}

/* ==================================================================
   S6: персистентность — счётчик переживает «перезагрузку страницы»
   ================================================================== */
{
  const B1 = bootB(new Map());
  safeGet(B1, `game.startMatch({ mode: 'ai', seed: 4242 })`);
  safeGet(B1, `game.tryFire(0, -0.7, 80, 0)`);
  safeGet(B1, `game.phase = 'aim'; game.tryFire(0, -0.7, 80, 0)`);
  t('S6: два выстрела — счётчик 2', wstatsOf(B1)[0] === 2);
  /* «перезагрузка»: новая загрузка с тем же хранилищем */
  const B2 = bootB(new Map(B1.store));
  safeGet(B2, `game.startMatch({ mode: 'ai', seed: 9 })`);
  safeGet(B2, `game.tryFire(0, -0.7, 80, 0)`);
  t('S6b: после «перезагрузки» счётчик продолжил копить (2 → 3)',
    wstatsOf(B2)[0] === 3);
}

/* ==================================================================
   S7: favoriteWeaponsHtml — топ-3, порядок, имена, нули
   ================================================================== */
{
  /* seed: [7,5,3,1,9] — топ-3 = индексы 4 (×9), 0 (×7), 1 (×5) */
  const B = bootB(new Map([['catz-wstats', '[7,5,3,1,9]']]));
  const html = safeGet(B, `favoriteWeaponsHtml()`) || '';
  t('S7: топ-3 — ровно три строки fav-row', (html.match(/fav-row/g) || []).length === 3);
  t('S7b: порядок по убыванию (×9 → ×7 → ×5)',
    html.indexOf('×9') < html.indexOf('×7') && html.indexOf('×7') < html.indexOf('×5'));
  t('S7c: имена из ТЕКУЩЕЙ таблицы (лидер — WEAPONS[4], заголовок на месте)',
    html.includes('Любимое оружие') &&
    html.indexOf(safeGet(B, `WEAPONS[4].name`)) < html.indexOf(safeGet(B, `WEAPONS[0].name`)));
  t('S7d: 4-е и дальше — не попали в блок (×3/×1 нет)',
    !html.includes('×3') && !html.includes('×1'));
}
{
  const B = bootB(new Map());
  t('S8: выстрелов не было — favoriteWeaponsHtml пуста (блок скроется)',
    safeGet(B, `favoriteWeaponsHtml()`) === '');
  const B3 = bootB(new Map([['catz-wstats', '[0,0,0]']]));
  t('S8b: все нули — пуста', safeGet(B3, `favoriteWeaponsHtml()`) === '');
}

/* ==================================================================
   S9: onOver — блок наполняется и скрывается по факту выстрелов
   ================================================================== */
{
  const B = bootB(new Map([['catz-wstats', '[7,5,3,1,9]']]));
  safeGet(B, `game.startMatch({ mode: 'ai', seed: 4242 })`);
  safeGet(B, `game.onOver(0)`);
  const el = B.elsById.get('go-weapons');
  t('S9: onOver — #go-weapons наполнен и видим (без hidden)',
    !!el && el.innerHTML.includes('×9') && el.innerHTML.includes('fav-row') && !el.classList.contains('hidden'));
  const B2 = bootB(new Map());
  safeGet(B2, `game.startMatch({ mode: 'ai', seed: 4242 })`);
  safeGet(B2, `game.onOver(1)`);
  const el2 = B2.elsById.get('go-weapons');
  t('S9b: onOver без выстрелов — блок скрыт (приём секрета/MVP)',
    !!el2 && el2.classList.contains('hidden') && el2.innerHTML === '');
}

/* ==================================================================
   S10: приватный режим — localStorage бросает: бой жив, счётчик не ломает
   ================================================================== */
{
  let err = null, ok = false;
  try {
    const B = bootB({ throwing: true });
    safeGet(B, `game.startMatch({ mode: 'ai', seed: 4242 })`);
    ok = safeGet(B, `game.tryFire(0, -0.7, 80, 0)`) === true;
  } catch (e) { err = e; }
  t('S10: приватный режим — матч и выстрел без падений (запись не сохраняется)',
    err === null && ok === true);
  if (err) console.log('      ' + err.message);
}

/* ==================================================================
   S11: ПРОТОКОЛ НЕ ТРОНУТ — снапшот цел (массив кота 9 полей),
   сетевых сообщений счётчик не породил
   ================================================================== */
{
  const B = bootB(new Map());
  safeGet(B, `game.startMatch({ mode: 'ai', seed: 4242 })`);
  safeGet(B, `Net.__sent = []; Net.send = function (m) { Net.__sent.push(m); }`);
  safeGet(B, `game.tryFire(0, -0.7, 80, 0)`);
  const s = safeGet(B, `JSON.parse(JSON.stringify(game.buildSnapshot()))`);
  t('S11: снапшот — массив кота те же 9 полей (wstats в протокол не попал)',
    !!s && Array.isArray(s.c) && s.c.length > 0 && s.c[0].length === 9);
  t('S11b: выстрел не породил сетевых сообщений из-за счётчика (протокол не тронут)',
    safeGet(B, `Net.__sent.length`) === 0);
}

/* ==================================================================
   S12: смоук — матч + кадры + выстрелы — без исключений
   ================================================================== */
{
  const B = bootB(new Map());
  let err = null;
  try {
    B.get(`game.startMatch({ mode: 'ai', seed: 4242 })`);
    B.get(`for (let i = 0; i < 60; i++) game.update(1 / 60)`);
    B.get(`game.phase = 'aim'; game.tryFire(0, -0.7, 80, 0)`);
    B.get(`game.phase = 'aim'; game.turnTeam = 1; game.tryFire(1, -0.7, 80, 0)`);
    B.get(`for (let i = 0; i < 60; i++) game.update(1 / 60)`);
    B.get(`game.onOver(0)`);
  } catch (e) { err = e; }
  t('S12: смоук — матч + 120 кадров + выстрелы + onOver — без исключений', err === null);
  if (err) console.log('      ' + err.message);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);