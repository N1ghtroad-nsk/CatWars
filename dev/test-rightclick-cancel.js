/* Headless-проверка отмены заряда правым кликом (идея бэклога DEVLOG.md
   №15, слушатель mousedown в main.js):
   - ПРАВЫЙ клик во время зарядки: charging/power сброшены, тост «Выстрел
     отменён» показан; последующее отпускание ЛКМ (pointerup) НЕ стреляет —
     снарядов нет, stats.shots нули, фаза остаётся 'aim';
   - ЛКМ/СКМ зарядку НЕ отменяют; правый клик без заряда — молчаливый no-op;
   - регрессия: обычная связка заряд→отпускание СТРЕЛЯЕТ (снаряд рождён,
     фаза 'flight', stats.shots +1);
   - структура: в main.js есть window-слушатель mousedown с гейтом
     button===2 && charging, контекстное меню канваса подавлено, выстрел
     по pointerup не тронут;
   - смоук: 30 кадров update после отмены и выстрела — без исключений.
   Почему mousedown, а не pointerdown/pointerup: пока ЛКМ зажат, браузер НЕ
   посылает pointer-события на вторую кнопку мыши (chorded-клики — проверено
   в Chrome через CDP: на нажатие ПКМ приходят только mousedown/mouseup/
   contextmenu, pointerup — лишь при отпускании ПОСЛЕДНЕЙ кнопки), поэтому
   mousedown — единственный надёжный catch именно для сценария «зажата ЛКМ
   + клик ПКМ». Заодно проверено: предпосылка №15 про «случайный выстрел
   при отпускании ПКМ» в Chrome НЕ воспроизводится (pointerup не приходит).
   грузит ВСЕ игровые скриенты, включая main.js, в vm (DOM-заглушки) —
   усложнённый образец test-catnames.js/test-rematch.js. */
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

t('main.js: window-слушатель mousedown с гейтом правой кнопки и заряда',
  /window\.addEventListener\('mousedown'/.test(mainSrc) &&
  /e\.button !== 2 \|\| !game\.aim\.charging/.test(mainSrc));
t('main.js: отмена сбрасывает charging/power и тостит «Выстрел отменён»',
  /window\.addEventListener\('mousedown', e => \{[\s\S]{0,220}?game\.aim\.charging = false;[\s\S]{0,120}?game\.aim\.power = 0;[\s\S]{0,120}?toast\('Выстрел отменён'\)/.test(mainSrc));
t('main.js: контекстное меню канваса по-прежнему подавлено',
  /canvas\.addEventListener\('contextmenu', e => e\.preventDefault\(\)\)/.test(mainSrc));
t('main.js: выстрел по pointerup не тронут (регрессия структуры)',
  /game\.tryFire\(game\.turnTeam, angle, shotPower, game\.selectedWeapon\)/.test(mainSrc) &&
  /const shotPower = w && w\.fixedPow \? 100 : Math\.max\(MIN_POWER, power\)/.test(mainSrc));

/* ---------- vm: DOM-заглушки ---------- */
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
  performance: { now: () => 0 },
  /* таймеры не планируем: тост-скелетон и эхо-таймеры тесту не нужны,
     а процесс не должен висеть на них */
  setTimeout: () => 0,
  clearTimeout: () => {},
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

/* глушим звук (конвенция отладки) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
const get = expr => vm.runInContext(expr, ctx);

function fireWin(type, ev) {
  ev = ev || {};
  if (!ev.preventDefault) ev.preventDefault = () => {};
  if (!ev.stopPropagation) ev.stopPropagation = () => {};
  (winListeners[type] || []).forEach(fn => fn(ev));
}

/* ---------- матч: режим ИИ, ход игрока ---------- */
get(`game.startMatch({ mode: 'ai', seed: 424242 }); 'ok'`);
t('матч стартовал: state playing, фаза aim, управление локальное',
  get(`game.state`) === 'playing' && get(`game.phase`) === 'aim' &&
  get(`game.canLocalControl()`) === true && get(`game.turnTeam`) === 0);
/* база: стартовые мины уже лежат в projectiles (st=2) — считаем ПРИРОСТ */
const projBase = get(`game.projectiles.length`);

/* ---------- правый клик отменяет заряд ---------- */
get(`game.aim.charging = true; game.aim.power = 57; 'ok'`);
fireWin('mousedown', { button: 2 });
t('ПКМ во время зарядки: charging сброшен', get(`game.aim.charging`) === false);
t('ПКМ во время зарядки: power сброшен', get(`game.aim.power`) === 0);
const toastEl = elsById.get('toast');
t('ПКМ во время зарядки: тост «Выстрел отменён» показан',
  toastEl.textContent === 'Выстрел отменён' && !toastEl.classList.contains('hidden'));

/* после отмены отпускание ЛКМ НЕ стреляет */
fireWin('pointerup', { pointerType: 'mouse', clientX: 400, clientY: 300 });
t('после отмены: прироста снарядов нет', get(`game.projectiles.length`) === projBase);
t('после отмены: stats.shots нули', get(`game.stats.shots[0]`) === 0);
t('после отмены: фаза осталась aim', get(`game.phase`) === 'aim');

/* ---------- ЛКМ/СКМ зарядку не отменяют ---------- */
get(`game.aim.charging = true; game.aim.power = 30; 'ok'`);
fireWin('mousedown', { button: 0 });
t('ЛКМ зарядку не отменила', get(`game.aim.charging`) === true && get(`game.aim.power`) === 30);
fireWin('mousedown', { button: 1 });
t('СКМ зарядку не отменила', get(`game.aim.charging`) === true && get(`game.aim.power`) === 30);
get(`game.aim.charging = false; game.aim.power = 0; 'ok'`);

/* ---------- правый клик без заряда — молчаливый no-op ---------- */
toastEl.textContent = '';
toastEl.classList.add('hidden');
fireWin('mousedown', { button: 2 });
t('ПКМ без заряда: тишина (тост не показан)',
  toastEl.textContent === '' && toastEl.classList.contains('hidden'));

/* ---------- регрессия: обычная связка заряд→отпускание СТРЕЛЯЕТ ---------- */
get(`game.aim.charging = true; game.aim.power = 80; 'ok'`);
fireWin('pointerup', { pointerType: 'mouse', clientX: 400, clientY: 300 });
t('регрессия: выстрел состоялся (снаряд рождён)',
  get(`game.projectiles.length`) === projBase + 1);
t('регрессия: родившийся снаряд — выбранное оружие (базука)',
  get(`game.projectiles[game.projectiles.length - 1].w`) === get(`game.selectedWeapon`));
t('регрессия: фаза flight', get(`game.phase`) === 'flight');
t('регрессия: stats.shots +1', get(`game.stats.shots[0]`) === 1);

/* ---------- смоук ---------- */
let smokeErr = null;
try {
  get(`for (let i = 0; i < 30; i++) game.update(1 / 60); 'ok'`);
} catch (e) { smokeErr = e; }
t('смоук: 30 кадров update после отмены и выстрела — без исключений', smokeErr === null);
if (smokeErr) console.log('      ' + smokeErr.message);

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
