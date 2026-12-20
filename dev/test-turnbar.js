/* Headless-проверка полосы убывания таймера хода в HUD
   (идея бэклога DEVLOG.md №20, версия 1.0.40):
   - index.html: полоса #turn-tbar с внутренним <i id="turn-tbarf"> в #turn-box;
   - style.css: #turn-tbar + #turn-tbar i + compact-вариант;
   - main.js: setTurnBar (ширина = timer/TURN_TIME в фазе aim, retreatT/RETREAT_T
     в окне отхода, скрыта в фазах без живого отсчёта) + вызов КАЖДЫЙ кадр
     ДО sig-проверки updateHUD (в сигнатуре только целые секунды);
   - регрессии: sig-проверка и таймер хода не тронуты, протокол (массив кота —
     9 полей, поле tl), смоук матча.
   Стенд — полный harness как test-teamhp.js (ВСЕ скрипты включая main.js,
   DOM-заглушки); звук не задействован. */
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
const cssSrc = src('css/style.css');
const mainSrc = src('js/main.js');

t('index.html: полоса #turn-tbar с внутренним <i id="turn-tbarf"> в #turn-box',
  /<div id="turn-tbar" title="[^"]*"><i id="turn-tbarf"><\/i><\/div>/.test(htmlSrc) &&
  htmlSrc.indexOf('turn-tbar') > htmlSrc.indexOf('turn-timer'));
t('css: #turn-tbar + заполнение #turn-tbar i (золото, без transition)',
  /#turn-tbar \{/.test(cssSrc) && /#turn-tbar i \{/.test(cssSrc) &&
  /#turn-tbar i \{[^}]*background: #ffd479;/.test(cssSrc) &&
  !/#turn-tbar[^}]*transition/.test(cssSrc));
t('css: compact-вариант полосы', /body\.compact #turn-tbar \{/.test(cssSrc));
t('main.js: setTurnBar определён и зовётся из updateHUD ДО sig-проверки',
  /function setTurnBar\(\) \{/.test(mainSrc) &&
  /function updateHUD\(\) \{\s*\n\s*if \(!game\.terrain\) return;\s*\n\s*setTurnBar\(\);/.test(mainSrc) &&
  mainSrc.indexOf('setTurnBar();') < mainSrc.indexOf('if (sig === hudSig) return;'));
t('main.js: updateHUD зовётся каждый кадр из frame() (полоса живёт дробями)',
  /if \(game\.state !== 'menu'\) updateHUD\(\);/.test(mainSrc));

/* ==================================================================
   Harness: все скрипты + DOM-заглушки (образец test-teamhp.js)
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

function boot() {
  const elsById = new Map();
  const store = new Map();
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
      addEventListener() {},
      removeEventListener() {},
    },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => { store.delete(k); },
    },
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
  return { get, elsById };
}

const B = boot();
const g = B.get;
/* состояние полосы: [видима (нет .hidden), ширина]. На HEAD без фичи у els
   нет turnTbar*-полей (main.js их не запрашивал) — заглушки, чтобы проверки
   честно посчитались FAIL вместо краша (прецедент test-teamhp.js) */
function bar() {
  return g(`[
    els.turnTbar ? !els.turnTbar.classList.contains('hidden') : null,
    els.turnTbarf ? els.turnTbarf.style.width : '—',
  ]`);
}

/* --- старт матча: фаза aim, полоса видима и полная --- */
{
  let err = null;
  try { g(`game.startMatch({ mode: 'ai', seed: 4242, turnTime: 20 }); updateHUD();`); }
  catch (e) { err = e; }
  t('старт: updateHUD без исключений', err === null);
  if (err) console.log('      ' + err.message);
  const [vis, w] = bar();
  t('старт: фаза aim — полоса видима и полная (timer = TURN_TIME)',
    g(`game.phase`) === 'aim' && vis === true && w === '100.0%');
}

/* --- дробное убывание: ширина следует за timer/TURN_TIME --- */
{
  g(`game.timer = 10; updateHUD();`);
  let [vis, w] = bar();
  t('timer 10/20: ширина 50.0%', vis === true && w === '50.0%');
  g(`game.timer = 5; updateHUD();`);
  [, w] = bar();
  t('timer 5/20: ширина 25.0%', w === '25.0%');
  g(`game.timer = 0.5; updateHUD();`);
  [, w] = bar();
  t('timer 0.5/20: ширина 2.5% (дробная часть — смысл покадрового обновления)',
    w === '2.5%');
}

/* --- полоса обновляется и при совпавшей сигнатуре (sig — только целые) --- */
{
  g(`game.timer = 10.4; updateHUD();`);
  let [, w1] = bar();
  g(`game.timer = 10.2; updateHUD();`); // Math.ceil оба = 11 — sig не меняется
  const [, w2] = bar();
  t('та же целая секунда (ceil 11): sig совпала, но ширина обновились (52.0% → 51.0%)',
    w1 === '52.0%' && w2 === '51.0%');
}

/* --- окно отхода: полоса следует за retreatT/RETREAT_T --- */
{
  g(`game.phase = 'flight'; game.retreatT = 1.5; updateHUD();`);
  const [vis, w] = bar();
  t('отход (flight, retreatT 1.5/3.0): видима, ширина 50.0%',
    vis === true && w === '50.0%');
  g(`game.retreatT = 0; updateHUD();`);
  const [vis2] = bar();
  t('полёт без отхода (retreatT 0): полоса скрыта (число — «—»)', vis2 === false);
}

/* --- фазы без живого отсчёта: supply/pointer — скрыта --- */
{
  g(`game.phase = 'supply'; game.retreatT = 0; updateHUD();`);
  const [v1] = bar();
  g(`game.phase = 'pointer'; updateHUD();`);
  const [v2] = bar();
  t('развозка и указка: полоса скрыта (таймер стоит)', v1 === false && v2 === false);
}

/* --- конец матча: скрыта --- */
{
  g(`game.phase = 'aim'; game.state = 'over'; updateHUD();`);
  const [vis] = bar();
  t('state over: полоса скрыта (гейт state playing)', vis === false);
  g(`game.state = 'playing'; updateHUD();`);
}

/* --- возврат в aim нового хода: полоса снова полная (состояние производно) --- */
{
  g(`game.timer = TURN_TIME; game.phase = 'aim'; updateHUD();`);
  const [vis, w] = bar();
  t('новый ход: полоса снова 100% (сброс не нужен — ширина производна от таймера)',
    vis === true && w === '100.0%');
}

/* --- регрессия: sig-проверка и текст таймера не тронуты --- */
{
  const urgent = /els\.turnTimer\.classList\.toggle\('urgent', game\.phase === 'aim' && game\.timerStarted && tl <= 10\);/.test(mainSrc);
  const sigTimer = /Math\.ceil\(game\.timer\), game\.retreatT > 0 \? Math\.ceil\(game\.retreatT\) : 0,/.test(mainSrc);
  t('регрессия: .urgent-число и сигнатура (целые секунды) не тронуты', urgent && sigTimer);
}

/* --- регрессия протокола: массив кота — 9 полей, tl едет как был --- */
{
  const len = g(`game.buildSnapshot().c[0].length`);
  const tl = g(`typeof game.buildSnapshot().tl`);
  t('протокол: массив кота — 9 полей, tl — на месте (не тронуты)', len === 9 && tl === 'number');
}

/* --- смоук: матч + кадры + updateHUD --- */
{
  let err = null;
  try {
    g(`game.startMatch({ mode: 'ai', seed: 7, turnTime: 10 });
       for (let i = 0; i < 240; i++) { game.update(1 / 60); updateHUD(); }`);
  } catch (e) { err = e; }
  t('смоук: 240 кадров update + updateHUD — без исключений', err === null);
  if (err) console.log('      ' + err.message);
  const [vis, w] = bar();
  const ok = vis === null || vis === false || /^\d+(\.\d)?%$/.test(w);
  t('смоук: полоса в валидном состоянии (видима с width % или скрыта)', ok);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);