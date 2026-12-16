/* Headless-проверка очереди тостов (идея бэклога improvements.md №26,
   main.js):
   - ОДИНОЧНЫЙ тост: показан сразу, скрыт через TOAST_MS (2200) — как раньше;
   - ПАЧКА: пока текущий тост на экране, новый СТАНОВИТСЯ В ОЧЕРЕДЬ (не
     перетирает); по истечении окна показывается следующий, КОРОЧЕ
     (TOAST_Q_MS 1500 — пачку не растягиваем);
   - ёмкость TOAST_Q_MAX (3): переполнение сбрасывает САМЫЙ СТАРЫЙ (свежее
     важнее);
   - устаревание: прождавшие дольше TOAST_STALE_MS (4000) выбрасываются (эхо
     старого боя не копим);
   - game.toast идёт через ту же очередь (onToast);
   - hudNewMatch/backToMenu сбрасывают очередь (тосты прошлой партии не тащим);
   - смоук: startMatch + 30 кадров update + тосты — без исключений.
   Грузит ВСЕ игровые скриенты, ВКЛЮЧАЯ main.js, в vm (DOM-заглушки), но с
   УПРАВЛЯЕМЫМИ ЧАСАМИ (setTimeout/performance.now; advance(ms) исполняет
   таймеры в хронологическом порядке, колбэки могут планировать новые):
   вариант стенда test-rightclick-cancel.js. */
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
const mainSrc = src('js/main.js');

t('main.js: константы очереди (TOAST_MS/TOAST_Q_MS/TOAST_Q_MAX/TOAST_STALE_MS)',
  /const TOAST_MS = 2200/.test(mainSrc) && /const TOAST_Q_MS = 1500/.test(mainSrc) &&
  /const TOAST_Q_MAX = 3/.test(mainSrc) && /const TOAST_STALE_MS = 4000/.test(mainSrc));
t('main.js: toast станет в очередь, пока окно занято (не перетирает)',
  /function toast\(msg\) \{\s*if \(toastShown\) \{[\s\S]{0,300}?toastQueue\.push/.test(mainSrc));
t('main.js: переполнение очереди сбрасывает самый старый (shift)',
  /toastQueue\.length > TOAST_Q_MAX\) toastQueue\.shift\(\)/.test(mainSrc));
t('main.js: toastNext выбрасывает устаревшие и показывает следующий на TOAST_Q_MS',
  /function toastNext\(\) \{[\s\S]{0,400}?TOAST_STALE_MS[\s\S]{0,300}?_showToast\(it\.msg, TOAST_Q_MS\)/.test(mainSrc));
t('main.js: hudNewMatch сбрасывает очередь',
  /function hudNewMatch\(\) \{[\s\S]{0,600}?toastReset\(\);/.test(mainSrc));
t('main.js: backToMenu сбрасывает очередь',
  /function backToMenu\(\) \{[\s\S]{0,2500}?toastReset\(\);/.test(mainSrc));
t('main.js: game.onToast = toast (тосты игры идут через очередь)',
  /game\.onToast = toast;/.test(mainSrc));

/* ---------- vm: DOM-заглушки + управляемые часы ---------- */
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

function mkCtx() {
  const target = {};
  return new Proxy(target, {
    get(tg, p) {
      if (p in tg) return tg[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient')
        return () => ({ addColorStop() {} });
      /*getImageData в штампам (terrain._stampShape): растеризации в стабе
        нет — прозрачные пиксели; генерация остаётся детерминированной от seed */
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
    getContext() { return mkCtx(); },
  };
}

let nowMs = 0;
let timers = [];
let timerSeq = 1;

const elsById = new Map();
const winListeners = {};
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
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  performance: { now: () => nowMs },
  /* управляемые часы: setTimeout лишь записывает таймер (id, fn, момент),
     advance(ms) исполняет наступившие в хронологическом порядке; колбэк может
     запланировать новый — цикл продолжается, процесс не висит */
  setTimeout: (fn, ms) => {
    const id = timerSeq++;
    timers.push({ id, fn, at: nowMs + Math.max(0, ms | 0) });
    return id;
  },
  clearTimeout: (id) => { timers = timers.filter(x => x.id !== id); },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  /* ImageData — конструктор с .data (слои океана в generate его зовут) */
  ImageData: class ImageData {
    constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
  },
  URLSearchParams,
  location: { search: '', href: 'file:///index.html', protocol: 'file:' },
});

const files = ['util.js', 'props.js', 'terrain.js', 'net.js', 'weapons.js', 'game.js',
  'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js', 'main.js'];
for (const f of files) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

/* глушим звук (конвенция отладки) и сбрасываем таймеры загрузки
   (цепь «золотого следа» scheduleTitleTrail — 40–60 с, тесту не нужна) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
timers = [];

const get = expr => vm.runInContext(expr, ctx);

/* продвинуть часы на ms, исполнив все наступившие таймеры (по порядку) */
function advance(ms) {
  const target = nowMs + ms;
  for (;;) {
    let next = null;
    for (const x of timers) if (x.at <= target && (!next || x.at < next.at)) next = x;
    if (!next) break;
    timers = timers.filter(x => x !== next);
    nowMs = next.at;
    next.fn();
  }
  nowMs = target;
}

const toastEl = elsById.get('toast');
t('стенд: элемент #toast создан заглушкой', !!toastEl);
const vis = () => !toastEl.classList.contains('hidden');
const txt = () => toastEl.textContent;
/* защитные обёртки: на HEAD без фичи toastQueue/toastReset не существуют —
   проверка достоверности требует FAIL, а не крах стенда */
const qLen = () => { try { return get('toastQueue.length'); } catch (e) { return -1; } };
const qMsgs = () => { try { return get('toastQueue.map(i => i.msg).join(",")'); } catch (e) { return '?'; } };
const reset = () => { try { get('toastReset()'); } catch (e) {} };

/* ---------- 1. одиночный тост — как раньше ---------- */
reset();
get(`toast('Одиночный')`);
t('одиночный: показан сразу', vis() && txt() === 'Одиночный');
advance(2199);
t('одиночный: всё ещё виден за ms до истечения', vis());
advance(1);
t('одиночный: скрыт ровно через TOAST_MS (2200)', !vis());
get(`toast('Второй')`);
t('одиночный: следующий показан сразу (окно свободно)', vis() && txt() === 'Второй');
advance(2200);
reset();

/* ---------- 2. пачка: очередь и короткий показ ---------- */
reset();
get(`toast('А')`);
advance(500);
get(`toast('Б')`);
t('пачка: новый тост НЕ перетёр текущий (А на экране)', vis() && txt() === 'А');
t('пачка: Б в очереди', qLen() === 1 && qMsgs() === 'Б');
advance(1700); // t=2200 — окно А истекло
t('пачка: по истечении окна показан Б', vis() && txt() === 'Б');
advance(1499);
t('пачка: Б виден за ms до истечения своего окна', vis());
advance(1); // t=3700 — окно Б (1500) истекло
t('пачка: Б скрыт через TOAST_Q_MS (1500, короче одиночного)', !vis());
reset();

/* ---------- 3. ёмкость очереди: переполнение сбрасывает самый старый ---------- */
reset();
get(`toast('А')`);
advance(100);
get(`toast('Б'); toast('В'); toast('Г'); toast('Д')`);
t('ёмкость: в очереди не больше TOAST_Q_MAX (3)', qLen() === 3);
t('ёмкость: переполнение сбросило самый старый (Б выпал, В/Г/Д на месте)',
  qMsgs() === 'В,Г,Д');
t('ёмкость: текущий тост не тронут (А на экране)', vis() && txt() === 'А');
advance(2100); // t=2200 — окно А истекло
t('ёмкость: после А показан самый старый оставшийся (В)', vis() && txt() === 'В');
reset();

/* ---------- 4. устаревание: прождавшие > TOAST_STALE_MS выбрасываются ---------- */
reset();
get(`toast('А')`);
advance(100);
get(`toast('Б'); toast('В'); toast('Г')`); // очередь [Б,В,Г], все на t=100
advance(2100); // t=2200: Б прождал 2100 < 4000 — показан
t('устаревание: Б (прождал 2100) показан', vis() && txt() === 'Б');
advance(1500); // t=3700: В прождал 3600 < 4000 — показан
t('устаревание: В (прождал 3600) показан', vis() && txt() === 'В');
advance(1500); // t=5200: Г прождал 5100 > 4000 — выброшен, очередь пуста → скрыто
t('устаревание: Г (прождал 5100) выброшен, тост скрыт', !vis() && txt() === 'В');
t('устаревание: очередь пуста', qLen() === 0);
reset();

/* ---------- 5. game.toast идёт через ту же очередь ---------- */
reset();
get(`game.toast('Икс'); game.toast('Игрек')`);
t('onToast: Икс показан сразу', vis() && txt() === 'Икс');
t('onToast: Игрек в очереди', qLen() === 1 && qMsgs() === 'Игрек');
advance(2200);
t('onToast: Игрек показан по истечении окна', vis() && txt() === 'Игрек');
advance(1500);
t('onToast: окно закрыто', !vis());
reset();

/* ---------- 6. hudNewMatch сбрасывает очередь ---------- */
reset();
get(`toast('Старый бой')`);
advance(300);
get(`toast('Хвост очереди')`);
get(`hudNewMatch()`);
t('hudNewMatch: тост скрыт и очередь пуста', !vis() && qLen() === 0);
get(`toast('Новый бой!')`);
t('hudNewMatch: новый тост показан сразу (окно свободно)', vis() && txt() === 'Новый бой!');
advance(2200);
reset();

/* ---------- 7. backToMenu сбрасывает очередь ---------- */
reset();
get(`toast('Боевой тост')`);
advance(300);
get(`toast('Хвост очереди')`);
get(`backToMenu()`);
t('backToMenu: тост скрыт и очередь пуста', !vis() && qLen() === 0);
t('backToMenu: состояние menu (побочный эффект)', get(`game.state`) === 'menu');
reset();

/* ---------- 8. смоук: матч + кадры + тосты ---------- */
reset();
let smokeErr = null;
try {
  get(`game.startMatch({ mode: 'ai', seed: 777 }); 'ok'`);
  get(`toast('Смоук-тост один')`);
  get(`for (let i = 0; i < 30; i++) game.update(1 / 60); 'ok'`);
  get(`game.toast('Смоук-тост два'); game.toast('Смоук-тост три')`);
  advance(6000);
} catch (e) { smokeErr = e; }
t('смоук: startMatch + 30 кадров update + пачка тостов — без исключений', smokeErr === null);
if (smokeErr) console.log('      ' + smokeErr.message);

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
