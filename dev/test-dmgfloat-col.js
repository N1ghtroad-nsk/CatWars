/* Headless-проверка «окраски флоатеров урона по причине» (DMG_FLOAT_COL,
   game.js): флоатер «-N» над котом красится по ПРИЧИНЕ урона — игрок
   считывает с одного взгляда «чем попало» (горит — оранжевый, яд —
   фиолетовый, мимик — бурые, приземление — серое, взрыв — красный, как
   было). damageCat берёт цвет из таблицы по `cause` (нет/неизвестна —
   'boom' красный); quiet больше НЕ управляет цветом (единственный тихий
   вызов — тики яда, 'poison' фиолетовый через таблицу — регрессия).
   Флоатеры рождает ТОЛЬКО симулятор — протокол и applySnapshot не тронуты.
   Проверки:
   - структура: таблица DMG_FLOAT_COL со всеми семью причинами; damageCat
     читает цвет из неё;
   - поведение: каждая причина → ожидаемый цвет; undefined/неизвестная →
     красный ('boom'); текст по-прежнему «-N»; позиция (c.x, c.y−36);
     тихий тик яда — фиолетовый (регрессия quiet);
   - интеграция: mimicBite → бурые; жёсткое приземление (updateCats,
     vy > 820 при касании) → серые;
   - смоук: 90 кадров update() — флоатеры старятся и исчезают, без ошибок;
   - протокол: массив кота снапшота — те же 9 полей (флоатеры по сети не
     едут — регрессия).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-dmgtaken.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

// ---- DOM-заглушки ----
const fakeCtx = new Proxy({}, {
  get(t, p) {
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (p === 'canvas') return { width: 1280, height: 720 };
    if (typeof p === 'string' && !(p in t)) return () => {};
    return t[p];
  },
  set(t, p, v) { t[p] = v; return true; },
});
const fakeCanvas = { width: 1280, height: 720, getContext: () => fakeCtx, style: {} };
const ctx = vm.createContext({
  console,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => fakeCanvas,
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}
const ev = (expr) => vm.runInContext(expr, ctx);

// ---- глушим звук (конвенция отладки) ----
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
// worldFromScreen живёт в render.js (стенд его не грузит): заглушка для updateCamera
vm.runInContext(`Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999; g.turnCount = 0;
    return g;
  };
  /* ростер ПОЗИЦИОННЫЙ (как в test-dmgtaken); list: [team, idx, x, y, hp] */
  globalThis.mkRoster = function (g, list) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const dummy = new Cat(team, i % CATS_PER_TEAM, -9999, -9999, 'dummy', g.teamAmmo[team]);
      dummy.alive = false;
      cats.push(dummy);
    }
    for (const [team, idx, x, y, hp] of list) {
      const c = new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, g.teamAmmo[team]);
      if (hp !== undefined) c.hp = hp;
      cats[team * CATS_PER_TEAM + idx] = c;
    }
    g.cats = cats;
    return cats;
  };
  /* РОВНАЯ земля (грунт 600) — как в test-dmgtaken */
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
      slipProfile: () => ({ hw: 10, cols: [] }),
      explode: () => ({ removed: 0, floods: [] }),
    };
  };
  /* последний флоатер урона «-N» (цвет + текст + позиция) */
  globalThis.lastDmgFloater = function (g) {
    for (let i = g.floaters.length - 1; i >= 0; i--) {
      const f = g.floaters[i];
      if (f.text[0] === '-' && /^-\\d+$/.test(f.text)) return f;
    }
    return null;
  };
`, ctx);

/* =====================================================================
   1. Структура: таблица всех причин, damageCat читает цвет из неё
   ===================================================================== */
const srcGame = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
t('структура: в game.js есть таблица DMG_FLOAT_COL', srcGame.includes('const DMG_FLOAT_COL'));
t('структура: таблица покрывает все семь причин (boom/lava/fire/water/mimic/fall/poison)',
  ['boom', 'lava', 'fire', 'water', 'mimic', 'fall', 'poison'].every(k =>
    new RegExp('^\\s*' + k + ':', 'm').test(srcGame.slice(srcGame.indexOf('const DMG_FLOAT_COL'), srcGame.indexOf('const DMG_FLOAT_COL') + 700))));
t('структура: damageCat берёт цвет флоатера из таблицы по cause',
  srcGame.includes('DMG_FLOAT_COL[cause] || DMG_FLOAT_COL.boom'));

/* =====================================================================
   2. Поведение: каждая причина → свой цвет
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const out = {};
    const cases = [
      ['undef',   undefined, '#ff8f8f'],
      ['boom',    'boom',    '#ff8f8f'],
      ['lava',    'lava',    '#ffab5e'],
      ['fire',    'fire',    '#ffab5e'],
      ['poisonQ', 'poison',  '#c9a6ff'], // тихий тик яда — quiet-регрессия
      ['mimic',   'mimic',   '#c9915e'],
      ['fall',    'fall',    '#c9c9c9'],
      ['water',   'water',   '#9fd8ff'],
      ['unknown', 'zzz',     '#ff8f8f'], // неизвестная причина — фолбэк 'boom'
    ];
    for (const [key, cause, want] of cases) {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      const c = g.catAt(0, 0);
      g.damageCat(c, 17, 1, cause, 0, cause === 'poison');
      const f = lastDmgFloater(g);
      out[key] = { want, got: f ? f.color : null, text: f ? f.text : null,
                   x: f ? Math.round(f.x) : null, y: f ? Math.round(f.y) : null };
    }
    return out;
  })();
`);
const s2 = ev('e2');
const EXPECT = {
  undef: '#ff8f8f', boom: '#ff8f8f', lava: '#ffab5e', fire: '#ffab5e',
  poisonQ: '#c9a6ff', mimic: '#c9915e', fall: '#c9c9c9', water: '#9fd8ff', unknown: '#ff8f8f',
};
for (const k of Object.keys(EXPECT)) {
  const name = k === 'poisonQ' ? 'тихий тик яда (quiet) — фиолетовый (регрессия)'
    : k === 'undef' ? 'cause undefined — красный (boom по умолчанию)'
    : k === 'unknown' ? 'неизвестная причина — фолбэк на красный (boom)'
    : 'cause «' + k + '» — ожидаемый цвет';
  t(name, s2[k].got === EXPECT[k]);
}
t('текст флоатера по-прежнему «-N» (регрессия: 17 урона → «-17»)', s2.boom.text === '-17');
t('позиция флоатера прежняя: (c.x, c.y − 36)', s2.boom.x === 500 && s2.boom.y === 548);

/* =====================================================================
   3. Интеграция: укус мимика и жёсткое приземление
   ===================================================================== */
ev(`
  globalThis.e3 = (function () {
    /* мимик: mimicBite зовёт damageCat с cause 'mimic' */
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.mimicBite(c, { x: c.x, y: c.y });
    const bite = lastDmgFloater(g);
    /* жёсткое приземление: кот падает с vy 900 (> 820 — порог урона 'fall'),
       gravity докручивает — на касании урон серым флоатером */
    const g2 = mkGame(); g2.terrain = mkFlat();
    mkRoster(g2, [[0, 0, 500, 200, 100], [1, 0, 3200, 584, 100]]);
    const f = g2.catAt(0, 0);
    f.vy = 900; f.onGround = false;
    let landed = false;
    for (let i = 0; i < 200 && !landed; i++) { g2.updateCats(1 / 60); landed = f.onGround; }
    const fall = lastDmgFloater(g2);
    return {
      bite: bite ? { color: bite.color, hp: c.hp } : null,
      fall: fall ? { color: fall.color, hp: f.hp, landed, cause: f.deathCause } : null,
    };
  })();
`);
const s3 = ev('e3');
t('интеграция: укус мимика — бурые флоатеры (cause mimic)', s3.bite && s3.bite.color === '#c9915e');
t('интеграция: укус мимиком 25 урона (hp 100 → 75)', s3.bite && s3.bite.hp === 75);
t('интеграция: жёсткое приземление — серые флоатеры (cause fall)', s3.fall && s3.fall.color === '#c9c9c9' && s3.fall.landed === true);

/* =====================================================================
   4. Смоук: флоатеры старятся и исчезают, update() не падает
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 10, 1, 'lava', 0);
    g.damageCat(c, 10, 1, 'poison', 0, true);
    const before = g.floaters.length;
    let err = null;
    try { for (let i = 0; i < 90; i++) g.update(1 / 60); } catch (e) { err = String(e); }
    return { before, after: g.floaters.length, err };
  })();
`);
const s4 = ev('e4');
t('смоук: 90 кадров update() — без ошибок', s4.err === null, s4.err === null ? '' : '— ' + s4.err);
t('смоук: оба флоатера отжили и исчезли (max 1.3 с < 90 кадров = 1.5 с)',
  s4.before === 2 && s4.after === 0);

/* =====================================================================
   5. Протокол: массив кота — те же 9 полей (флоатеры по сети не едут)
   ===================================================================== */
ev(`
  globalThis.e5 = (function () {
    const g = mkGame('host'); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    g.damageCat(g.catAt(0, 0), 10, 1, 'lava', 0);
    const snap = g.buildSnapshot();
    return { len: snap.c[0].length };
  })();
`);
const s5 = ev('e5');
t('протокол: массив кота снапшота — 9 полей (цвет флоатера локален)', s5.len === 9);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
