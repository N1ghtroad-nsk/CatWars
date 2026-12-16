/* Headless-проверка тумблера «Тряска камеры» в меню
   (идея бэклога improvements.md №17, версия 1.0.36):
   - game.js: поле shakeOn (конструктор, дефолт true) + множитель в
     ЕДИНСТВЕННОЙ точке присвоения shakeX/shakeY (update) — render.js читает
     те же смещения и не тронут; величина shake тает как раньше;
   - index.html: чекбокс #chk-shake в настройках меню;
   - main.js: чтение catz-shake при старте ('0' — выключена; пустое/битое —
     дефолт «включена»), change-обработчик: флаг + запись (тот же паттерн,
     что у catz-mute); приватный режим (localStorage бросает) не роняет
     загрузку и переключение;
   - регрессии: при включённой тряске смещения nonzero и ограничены shaken;
     матч + кадры + переключения в бою — без исключений.
   Стенд — полный harness как test-mute-persist.js (ВСЕ скриенты включая
   main.js, DOM-заглушки, посев localStorage); звук не задействован. */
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
const htmlSrc = src('index.html');
const gameSrc = src('js/game.js');
const mainSrc = src('js/main.js');

t('index.html: чекбокс #chk-shake в настройках меню',
  /<input type="checkbox" id="chk-shake" checked>/.test(htmlSrc));
t('game.js: поле shakeOn в конструкторе (дефолт true)',
  /this\.shakeOn = true;/.test(gameSrc));
t('game.js: множитель shakeOn в точке присвоения shakeX/shakeY (update)',
  /const shk = this\.shakeOn \? this\.shake : 0;[\s\S]{0,200}?this\.shakeX = rand\(-1, 1\) \* shk;[\s\S]{0,120}?this\.shakeY = rand\(-1, 1\) \* shk;/.test(gameSrc));
t('game.js: ЕДИНСТВЕННАЯ точка присвоения shakeX/shakeY (множитель не дублируется)',
  (gameSrc.match(/this\.shakeX = rand/g) || []).length === 1 &&
  (gameSrc.match(/this\.shakeY = rand/g) || []).length === 1);
t('main.js: чтение при старте (catz-shake === \'0\' → shakeOn=false)',
  /localStorage\.getItem\('catz-shake'\) === '0'[\s\S]{0,120}?game\.shakeOn = false;/.test(mainSrc));
t('main.js: change-обработчик — флаг + запись catz-shake',
  /els\.chkShake\.addEventListener\('change'[\s\S]{0,300}?localStorage\.setItem\('catz-shake', game\.shakeOn \? '1' : '0'\)/.test(mainSrc));

/* ==================================================================
   Harness: все скрипты + DOM-заглушки (образец test-mute-persist.js)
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

/* boot(seed) — загрузить ВСЕ скрипты со стартовым содержимым localStorage.
   seed: Map (обычный) или {throwing:true} — приватный режим */
function boot(seed) {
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
  /* на HEAD без фичи чекбокс не создаётся (main.js его не запрашивает) —
     запасная заглушка, чтобы тест дошёл до всех проверок и честно
     посчитал FAIL вместо краша */
  const chk = elsById.get('chk-shake') || mkEl('input', 'chk-shake');
  /* снять/поставить галку как в браузере: checked + событие change */
  const setCheck = on => {
    chk.checked = on;
    for (const fn of chk._ls.change || []) fn({});
  };
  return { get, setCheck, store, chk };
}

/* --- загрузка с выключенной тряской ('0') --- */
{
  const B = boot(new Map([['catz-shake', '0']]));
  t('B: старт с catz-shake=0 → game.shakeOn=false и галка снята',
    B.get(`game.shakeOn`) === false && B.chk.checked === false);

  /* поведение: shake=5, кадр — смещения НУЛИ, величина тает как раньше */
  B.get(`game.shake = 5; game.update(1 / 60)`);
  const off = B.get(`[game.shakeX, game.shakeY, game.shake]`);
  t('B: тряска выключена — shakeX/shakeY строго 0, shake тает (фикс; на HEAD были бы nonzero)',
    off[0] === 0 && off[1] === 0 && off[2] < 5);

  B.setCheck(true);
  t('B: галка снова включена — флаг true и запись catz-shake=1',
    B.get(`game.shakeOn`) === true && B.store.get('catz-shake') === '1');
}

/* --- пустое хранилище: дефолт «включена» (регрессия прежнего поведения) --- */
{
  const B = boot(new Map());
  t('B: пустое хранилище → тряска включена (дефолт, регрессия)',
    B.get(`game.shakeOn`) === true && B.chk.checked === true);

  /* за 30 кадров хотя бы одно смещение nonzero (rand(-1,1)·shake) и все ≤ shaken */
  let anyNonzero = false, bounded = true;
  for (let i = 0; i < 30; i++) {
    const v = B.get(`game.shake = 5; game.update(1 / 60); [game.shakeX, game.shakeY]`);
    if (v[0] !== 0 || v[1] !== 0) anyNonzero = true;
    if (Math.abs(v[0]) > 5 || Math.abs(v[1]) > 5) bounded = false;
  }
  t('B: тряска включена — смещения nonzero и ограничены shaken (регрессия)',
    anyNonzero && bounded);
}

/* --- битое значение → дефолт «включена» --- */
{
  const B = boot(new Map([['catz-shake', 'тряска???']]));
  t('B: битое значение catz-shake → дефолт «включена»',
    B.get(`game.shakeOn`) === true && B.chk.checked === true);
}

/* --- переключение из дефолта пишет значение --- */
{
  const B = boot(new Map());
  B.setCheck(false);
  t('B: снятие галки из дефолта пишет catz-shake=0',
    B.store.get('catz-shake') === '0' && B.get(`game.shakeOn`) === false);
  B.setCheck(true);
  t('B: возврат галки пишет catz-shake=1',
    B.store.get('catz-shake') === '1' && B.get(`game.shakeOn`) === true);
}

/* --- приватный режим: localStorage бросает --- */
{
  let err = null;
  let B = null;
  try { B = boot({ throwing: true }); } catch (e) { err = e; }
  t('B: приватный режим — загрузка с бросающим localStorage не падает', err === null);
  if (err) console.log('      ' + err.message);
  if (B) {
    let err2 = null;
    try { B.setCheck(false); B.setCheck(true); } catch (e) { err2 = e; }
    t('B: приватный режим — переключение не падает (флаг живой, запись не сохраняется)',
      err2 === null && B.get(`game.shakeOn`) === true);
    if (err2) console.log('      ' + err2.message);
  }
}

/* --- смоук: матч + кадры + переключения в бою --- */
{
  const B = boot(new Map());
  let err = null;
  try {
    B.get(`game.startMatch({ mode: 'ai', seed: 4242 })`);
    B.get(`for (let i = 0; i < 10; i++) game.update(1 / 60)`);
    B.setCheck(false);
    B.get(`game.shake = 8; for (let i = 0; i < 10; i++) game.update(1 / 60)`);
    B.setCheck(true);
    B.get(`for (let i = 0; i < 10; i++) game.update(1 / 60)`);
  } catch (e) { err = e; }
  t('B: смоук — startMatch + 30 кадров + переключения в бою — без исключений', err === null);
  if (err) console.log('      ' + err.message);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
