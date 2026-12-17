/* Headless-проверка суммарной полосы HP отряда в HUD
   (идея бэклога improvements.md №21, версия 1.0.37):
   - index.html: полоса #thp0/#thp1 с внутренним <i id="thp0f"> в каждой
     панели команды;
   - style.css: .team-hp + варианты .mid/.low + compact + прижатие к правому
     краю в правой панели;
   - main.js: setTeamHpBar (ширина = Σ hp ЖИВЫХ / (CATS_PER_TEAM × 100),
     тон ≤60% жёлтый / ≤30% красный, тултип с числами) + накопление суммы
     в цикле чипсов updateHUD (фильтр alive — упавший за карту кот hp НЕ
     обнуляет, в сумму не входит);
   - регрессии: протокол (массив кота — те же 9 полей), 5 котов (знаменатель
     500), ремонт после повторного старта, смоук матча.
   Стенд — полный harness как test-shake-toggle.js (ВСЕ скрипты включая
   main.js, DOM-заглушки); звук не задействован. */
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

t('index.html: полоса #thp0 с внутренним <i id="thp0f"> в панели команды 0',
  /<div class="team-hp" id="thp0" title=""><i id="thp0f"><\/i><\/div>/.test(htmlSrc));
t('index.html: полоса #thp1 с внутренним <i id="thp1f"> в панели команды 1',
  /<div class="team-hp" id="thp1" title=""><i id="thp1f"><\/i><\/div>/.test(htmlSrc));
t('css: .team-hp с вариантами .mid/.low и прижатием правой панели',
  /\.team-hp \{/.test(cssSrc) && /\.team-hp i\.mid \{/.test(cssSrc) &&
  /\.team-hp i\.low \{/.test(cssSrc) &&
  /\.team-panel\.right \.team-hp i \{ margin-left: auto; \}/.test(cssSrc));
t('css: compact-вариант полосы', /body\.compact \.team-hp \{/.test(cssSrc));
t('main.js: setTeamHpBar определён и зовётся из updateHUD после сборки чипсов',
  /function setTeamHpBar\(t, sum\) \{/.test(mainSrc) &&
  /row\.innerHTML = html;\s*\n\s*setTeamHpBar\(t, hpSum\);/.test(mainSrc));
t('main.js: сумма копится с фильтром alive (мёртвые не «лечатся» в знаменателе)',
  /if \(c\.alive\) hpSum \+= clamp\(c\.hp, 0, 100\);/.test(mainSrc));

/* ==================================================================
   Harness: все скрипты + DOM-заглушки (образец test-shake-toggle.js)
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
/* состояние полос: width/класс/тултип обеих команд. На HEAD без фичи у els
   нет thp*-полей (main.js их не запрашивал) — заглушки, чтобы проверки честно
   посчитались FAIL вместо краша (прецедент test-shake-toggle.js) */
function bars() {
  return g(`[
    [els.thp0f ? els.thp0f.style.width : '—', els.thp0f ? els.thp0f.className : '—', els.thp0 ? els.thp0.title : '—'],
    [els.thp1f ? els.thp1f.style.width : '—', els.thp1f ? els.thp1f.className : '—', els.thp1 ? els.thp1.title : '—'],
  ]`);
}

/* --- старт матча: обе полосы полные --- */
{
  let err = null;
  try { g(`game.startMatch({ mode: 'ai', seed: 4242 }); updateHUD();`); }
  catch (e) { err = e; }
  t('старт: updateHUD без исключений', err === null);
  if (err) console.log('      ' + err.message);
  const [b0, b1] = bars();
  t('старт: обе полосы 100% и тултип 300 / 300 (3 кота)',
    b0[0] === '100.0%' && b1[0] === '100.0%' &&
    b0[2] === 'HP отряда: 300 / 300' && b1[2] === 'HP отряда: 300 / 300');
  t('старт: тон зелёный (без .mid/.low)', b0[1] === '' && b1[1] === '');
}

/* --- урон: сумма убывает, тон меняется на порогах --- */
{
  g(`game.damageCat(game.catAt(0, 0), 30, -1, 'boom'); updateHUD();`);
  let [b0, b1] = bars();
  t('урон 30: команда 0 — 270/300, ширина 90.0%, тон зелёный (>60%)',
    b0[2] === 'HP отряда: 270 / 300' && b0[0] === '90.0%' && b0[1] === '');
  t('урон 30: команда 1 не тронута (100%)', b1[0] === '100.0%' && b1[2] === 'HP отряда: 300 / 300');

  // добивание: мёртвый кот из суммы выпадает (hp при смерти — не аргумент)
  g(`game.damageCat(game.catAt(0, 0), 100, -1, 'boom'); updateHUD();`);
  [b0] = bars();
  t('добитие: мёртвый отсеян — 200/300 (66.7%, зелёный)',
    b0[2] === 'HP отряда: 200 / 300' && b0[0] === '66.7%' && b0[1] === '');

  g(`game.catAt(0, 1).hp = 50; updateHUD();`);
  [b0] = bars();
  t('сумма 150/300 (50%): тон жёлтый (.mid)', b0[1] === 'mid' && b0[2] === 'HP отряда: 150 / 300');

  g(`game.catAt(0, 1).hp = 20; game.catAt(0, 2).hp = 10; updateHUD();`);
  [b0] = bars();
  t('сумма 30/300 (10%): тон красный (.low)', b0[1] === 'low' && b0[2] === 'HP отряда: 30 / 300');

  g(`game.catAt(0, 1).hp = 100; game.catAt(0, 2).hp = 100; updateHUD();`);
  [b0] = bars();
  t('лечение возвращает полосу (200/300, зелёный — добитый не воскрес)',
    b0[0] === '66.7%' && b0[1] === '' && b0[2] === 'HP отряда: 200 / 300');
}

/* --- мёртвый кот с hp > 0 (падение за карту) в сумму НЕ входит --- */
{
  g(`const fc = game.catAt(0, 0); fc.alive = false; fc.hp = 50; updateHUD();`);
  const [b0] = bars();
  t('падение за карту (alive=false, hp=50): сумма 200/300 — мёртвый отсеян',
    b0[2] === 'HP отряда: 200 / 300' && b0[0] === '66.7%');
  g(`game.catAt(0, 0).alive = true; game.catAt(0, 0).hp = 100; updateHUD();`);
}

/* --- 5 котов: знаменатель 500 и порог ≤60% --- */
{
  let err = null;
  try { g(`game.startMatch({ mode: 'ai', seed: 7, catsPerTeam: 5 }); updateHUD();`); }
  catch (e) { err = e; }
  t('5 котов: startMatch + updateHUD без исключений', err === null);
  if (err) console.log('      ' + err.message);
  let [b0, b1] = bars();
  t('5 котов: полосы 500/500 (знаменатель CATS_PER_TEAM × 100)',
    b0[0] === '100.0%' && b1[0] === '100.0%' &&
    b0[2] === 'HP отряда: 500 / 500' && b1[2] === 'HP отряда: 500 / 500');
  g(`for (let i = 0; i < 5; i++) game.catAt(0, i).hp = 60; updateHUD();`);
  [b0] = bars();
  t('5 котов: сумма 300/500 (60%) — тон жёлтый (порог ≤60%)',
    b0[2] === 'HP отряда: 300 / 500' && b0[0] === '60.0%' && b0[1] === 'mid');
}

/* --- повторный старт (реванш/новая партия): полосы снова полные --- */
{
  g(`game.startMatch({ mode: 'ai', seed: 99, catsPerTeam: 3 }); updateHUD();`);
  const [b0, b1] = bars();
  t('новый матч: полосы сброшены до 100% (3 кота — 300/300)',
    b0[0] === '100.0%' && b1[0] === '100.0%' && b0[2] === 'HP отряда: 300 / 300');
}

/* --- регрессия протокола: массив кота — те же 9 полей --- */
{
  const len = g(`game.buildSnapshot().c[0].length`);
  t('протокол: массив кота снапшота — 9 полей (не тронут)', len === 9);
}

/* --- смоук: матч + кадры + updateHUD --- */
{
  let err = null;
  try {
    g(`for (let i = 0; i < 60; i++) { game.update(1 / 60); updateHUD(); }`);
  } catch (e) { err = e; }
  t('смоук: 60 кадров update + updateHUD — без исключений', err === null);
  if (err) console.log('      ' + err.message);
  const [b0, b1] = bars();
  const okWidth = s => /^\d+(\.\d)?%$/.test(s);
  t('смоук: полосы остаются валидными (width %, тултип с числами)',
    okWidth(b0[0]) && okWidth(b1[0]) &&
    /HP отряда: \d+ \/ \d+/.test(b0[2]) && /HP отряда: \d+ \/ \d+/.test(b1[2]));
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
