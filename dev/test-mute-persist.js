/* Headless-проверка персистентности мьют между перезагрузками страницы
   (идея бэклога improvements.md №5, версия 1.0.35):
   - toggleMuteUI (main.js): кнопка 🔇/🔊 + запись catz-mute ('1'/'0') в
     localStorage; ЕДИНЫЙ путь для клика по кнопке и клавиши M;
   - чтение при старте main.js: '1' → Sfx.muted=true + иконка 🔇; пустое/
     битое значение → звук включён (дефолт); битый localStorage (приватный
     режим — getItem/setItem бросают) → загрузка и переключение не падают;
   - ensure() (util.js): мастер-гейн создаётся СОГЛАСНО флагу muted — иначе
     восстановленный до создания контекста мьют молчал бы лишь для разовых
     звуков, а лупы (ветер/дождь/гулы — флагом НЕ гейтятся, полагаются на
     нулевой гейн) звучали бы поверх «🔇»;
   - регрессии: разовый звук под мьютом по-прежнему no-op, без мьютa —
     планируется; toggleMute двигает гейн живого контекста 0 ↔ 0.5.
   Два стенда: (A) только util.js с фейковым AudioContext (гейты/лупы);
   (B) полный harness как test-toast-queue.js (ВСЕ скриенты включая main.js,
   DOM-заглушки) — загрузка с посевом localStorage, клик, KeyM, смоук. */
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
const mainSrc = src('js/main.js');

t('util.js: ensure() создаёт мастер-гейн СОГЛАСНО muted (0 при мьюте)',
  /this\.master\.gain\.value = this\.muted \? 0 : 0\.5;/.test(utilSrc));
t('main.js: toggleMuteUI — единый путь (иконка + запись catz-mute)',
  /function toggleMuteUI\(\) \{[\s\S]{0,300}?localStorage\.setItem\('catz-mute', m \? '1' : '0'\)/.test(mainSrc));
t('main.js: чтение при старте (catz-mute === \'1\' → muted + 🔇)',
  /localStorage\.getItem\('catz-mute'\) === '1'[\s\S]{0,200}?Sfx\.muted = true;[\s\S]{0,120}?🔇/.test(mainSrc));
t('main.js: кнопка и KeyM ведут через toggleMuteUI',
  /els\.btnMute\.addEventListener\('click', toggleMuteUI\)/.test(mainSrc) &&
  /if \(isNew && c === 'KeyM'\) toggleMuteUI\(\);/.test(mainSrc));

/* ==================================================================
   Стенд A: только util.js + фейковый AudioContext + счётчики узлов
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
  A.reset();
  t('A: без мьютa ensure() создаёт гейн 0.5 (регрессия)',
    A.run(`Sfx.ensure(); Sfx.master.gain.value`) === 0.5);

  A.reset();
  A.run(`Sfx.muted = true`); // восстановление ДО создания контекста (перезагрузка)
  const gainMuted = A.run(`Sfx.ensure(); Sfx.master.gain.value`);
  t('A: восстановленный мьют — ensure() создаёт гейн 0 (fix; на HEAD был бы 0.5)',
    gainMuted === 0);

  A.reset();
  t('A: луп ветра под восстановленным мьютом — луп есть, гейн мастерa 0 (тишина)',
    A.run(`Sfx.muted = true; Sfx.wind(0.5); Sfx.master.gain.value`) === 0 &&
    A.run(`!!Sfx._wind`) === true);

  A.reset();
  A.run(`Sfx.ensure()`);
  t('A: toggleMute живого контекста двигает гейн 0 ↔ 0.5 (регрессия)',
    A.run(`Sfx.toggleMute(); Sfx.master.gain.value`) === 0 &&
    A.run(`Sfx.toggleMute(); Sfx.master.gain.value`) === 0.5);

  A.reset();
  A.stats.oscs = 0;
  A.run(`Sfx.muted = true; Sfx.meow()`);
  t('A: разовый звук под мьютом — no-op, осцилляторов не создано (регрессия)',
    A.stats.oscs === 0);

  A.reset();
  A.stats.oscs = 0;
  A.run(`Sfx.meow()`);
  t('A: без мьютa разовый звук планируется (осциллятор создан, регрессия)',
    A.stats.oscs > 0);
}

/* ==================================================================
   Стенд B: полный harness (все скриенты, DOM-заглушки) — загрузка
   с посевом localStorage, клик, KeyM, приватный режим, смоук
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
  /* заглушка НЕ парсит index.html — даём кнопке стартовый текст как на
     реальной странице (🔊), иначе проверка дефолта «звук включён»
     сравнивала бы пустую строку заглушки с иконкой */
  const btnEl = mkEl('button', 'btn-mute');
  btnEl.textContent = '🔊';
  elsById.set('btn-mute', btnEl);
  for (const f of FILES) {
    vm.runInContext(src(path.join('js', f)), ctx, { filename: f });
  }
  const get = expr => vm.runInContext(expr, ctx);
  const btn = elsById.get('btn-mute');
  const clickMute = () => btn._ls.click[0]();
  const keyM = () => {
    const e = { code: 'KeyM', repeat: false, preventDefault() {}, target: { tagName: 'BODY' } };
    for (const fn of winListeners.keydown || []) fn(e);
  };
  return { get, clickMute, keyM, store, btn };
}

/* --- загрузка с сохранённым мьютом ('1') --- */
{
  const B = bootB(new Map([['catz-mute', '1']]));
  t('B: старт с catz-mute=1 → Sfx.muted=true и иконка 🔇',
    B.get(`Sfx.muted`) === true && B.btn.textContent === '🔇');

  B.clickMute();
  t('B: клик по кнопке снимает мьют — флаг, иконка 🔊 и запись catz-mute=0',
    B.get(`Sfx.muted`) === false && B.btn.textContent === '🔊' &&
    B.store.get('catz-mute') === '0');

  B.keyM();
  t('B: клавиша M — тот же путь (запись catz-mute=1, флаг, иконка 🔇)',
    B.get(`Sfx.muted`) === true && B.btn.textContent === '🔇' &&
    B.store.get('catz-mute') === '1');

  /* смоук: матч + кадры + переключения мьютa — без исключений */
  let err = null;
  try {
    B.get(`game.startMatch({ mode: 'ai', seed: 4242 })`);
    B.get(`for (let i = 0; i < 10; i++) game.update(1 / 60)`);
    B.clickMute();
    B.keyM();
    B.get(`for (let i = 0; i < 10; i++) game.update(1 / 60)`);
  } catch (e) { err = e; }
  t('B: смоук — startMatch + 20 кадров + клик/KeyM в бою — без исключений', err === null);
  if (err) console.log('      ' + err.message);
}

/* --- загрузка с пустым хранилищем (дефолт — звук включён) --- */
{
  const B = bootB(new Map());
  t('B: пустое хранилище → звук включён (регрессия дефолта)',
    B.get(`Sfx.muted`) === false && B.btn.textContent === '🔊');
  B.clickMute();
  t('B: первое переключение из дефолта пишет catz-mute=1',
    B.store.get('catz-mute') === '1' && B.get(`Sfx.muted`) === true);
}

/* --- битое значение в хранилище → дефолт --- */
{
  const B = bootB(new Map([['catz-mute', 'мьют???']]));
  t('B: битое значение catz-mute → дефолт «звук включён»',
    B.get(`Sfx.muted`) === false && B.btn.textContent === '🔊');
}

/* --- приватный режим: localStorage бросает — загрузка и переключение живы --- */
{
  let err = null;
  let B = null;
  try { B = bootB({ throwing: true }); } catch (e) { err = e; }
  t('B: приватный режим — загрузка с бросающим localStorage не падает', err === null);
  if (err) console.log('      ' + err.message);
  if (B) {
    let err2 = null;
    try { B.clickMute(); B.keyM(); } catch (e) { err2 = e; }
    t('B: приватный режим — клик и KeyM не падают ( флаг мьютa жив, запись не сохраняется)',
      err2 === null && B.get(`Sfx.muted`) === false);
    if (err2) console.log('      ' + err2.message);
  }
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
