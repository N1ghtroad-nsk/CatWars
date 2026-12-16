/* Headless-проверка «складывания пачки урона» (DMG_STACK_DY, game.js):
   осы, дробь двустволки, снежный ком и кластер бьют одного кота пачкой за
   кадр-два — раньше все «-N» рождались в одной точке (c.x, c.y−36) и
   накладывались в нечитаемую кучу. Теперь damageCat помечает флоатер меткой
   кота (tag в addFloater, fx.js) и поднимает новый на DMG_STACK_DY px выше
   за каждый ещё живой флоатер урона ТОГО ЖЕ кота, не более DMG_STACK_MAX
   шагов — пачка читается столбиком, как числа в RPG. Чужие/безметочные
   флоатеры (лечение, «Отход!», смерть) стек не увеличивают.
   Флоатеры рождает ТОЛЬКО симулятор — протокол и applySnapshot не тронуты.
   Проверки:
   - структура: константы в game.js, тег в addFloater (fx.js), damageCat
     считает живые флоатеры кота и кладёт тег;
   - поведение: одиночный удар — базовая позиция (регрессия); два удара в
     одном кадре — разные y (вторым выше на DMG_STACK_DY); потолок стека
     DMG_STACK_MAX; другой кот — свой базовый y; тихий тик яда стекается;
     безметочные флоатеры не влияют; после истечения жизни — снова базовый y;
   - интеграция: пачка из 4 ударов одного кадра — 4 разных y;
   - смоук: 90 кадров update() — без ошибок, флоатеры исчезают;
   - протокол: массив кота снапшота — те же 9 полей (флоатеры по сети не едут).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-dmgfloat-col.js. */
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
  /* ростер ПОЗИЦИОННЫЙ (как в test-dmgfloat-col); list: [team, idx, x, y, hp] */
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
  /* РОВНАЯ земля (грунт 600) — как в test-dmgfloat-col */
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
  /* все флоатеры урона «-N» (в порядке рождения) */
  globalThis.dmgFloaters = function (g) {
    return g.floaters.filter(f => f.text[0] === '-' && /^-\\d+$/.test(f.text));
  };
`, ctx);

/* =====================================================================
   1. Структура: константы, тег в addFloater, damageCat считает стек
   ===================================================================== */
const srcGame = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
const srcFx = fs.readFileSync(path.join(root, 'js', 'fx.js'), 'utf8');
t('структура: в game.js есть константы DMG_STACK_DY и DMG_STACK_MAX',
  srcGame.includes('const DMG_STACK_DY') && srcGame.includes('const DMG_STACK_MAX'));
t('структура: damageCat кладёт тег кота в addFloater и считает живые флоатеры',
  srcGame.includes('if (f.tag === c) stack++') && /addFloater\(c\.x, c\.y - 36 - stack \* DMG_STACK_DY[^\n]*, c\)/.test(srcGame));
t('структура: addFloater (fx.js) принимает тег и возвращает флоатер',
  srcFx.includes('addFloater(x, y, text, color, tag)') && srcFx.includes('return f;'));

/* =====================================================================
   2. Поведение: стек, потолок, чужой кот, тихий яд, безметочные, истечение
   ===================================================================== */
const s2 = ev(`
  globalThis.e2 = (function () {
    const out = {};
    const base = 584 - 36; // c.y - 36 для кота на y=584

    /* одиночный удар — базовая позиция (регрессия) */
    {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(0, 0), 17, 1, 'boom', 0);
      const f = dmgFloaters(g)[0];
      out.single = { x: f.x, y: f.y, tagged: f.tag === g.catAt(0, 0) };
    }
    /* два удара в одном кадре — разные y, второй выше на DMG_STACK_DY */
    {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      const c = g.catAt(0, 0);
      g.damageCat(c, 10, 1, 'boom', 0);
      g.damageCat(c, 7, 1, 'poison', 0);
      const fs = dmgFloaters(g);
      out.pair = { n: fs.length, y0: fs[0].y, y1: fs[1].y, dy: fs[0].y - fs[1].y };
    }
    /* потолок стека: 8 ударов — смещение не больше DMG_STACK_MAX·DMG_STACK_DY
       (на HEAD без фичи констант нет — фолбэк 70, проверка просто провалится) */
    {
      const capDy = (typeof DMG_STACK_MAX !== 'undefined' && typeof DMG_STACK_DY !== 'undefined')
        ? DMG_STACK_MAX * DMG_STACK_DY : 70;
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 1000], [1, 0, 3200, 584, 100]]);
      const c = g.catAt(0, 0);
      for (let i = 0; i < 8; i++) g.damageCat(c, 1, 1, 'boom', 0);
      const fs = dmgFloaters(g);
      out.cap = { n: fs.length, topDy: fs[0].y - fs[fs.length - 1].y,
                  maxDy: capDy };
    }
    /* другой кот — свой базовый y (чужой флоатер не стекается) */
    {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(0, 0), 10, 1, 'boom', 0);
      g.damageCat(g.catAt(1, 0), 10, 0, 'boom', 0);
      const fs = dmgFloaters(g);
      out.other = { y0: fs[0].y, y1: fs[1].y, same: fs[0].y === fs[1].y };
    }
    /* тихий тик яда стекается с обычным уроном (тот же кот) */
    {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      const c = g.catAt(0, 0);
      g.damageCat(c, 10, 1, 'boom', 0);
      g.damageCat(c, 2, 1, 'poison', 0, true);
      const fs = dmgFloaters(g);
      out.quiet = { dy: fs[0].y - fs[1].y, col: fs[1].color };
    }
    /* безметочные флоатеры (лечение и пр.) стек НЕ увеличивают */
    {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      const c = g.catAt(0, 0);
      g.addFloater(c.x, c.y - 34, '+30', '#bfffe0');       // лечение — без тега
      g.damageCat(c, 10, 1, 'boom', 0);
      g.damageCat(c, 5, 1, 'boom', 0);
      const fs = dmgFloaters(g);
      out.untagged = { dy: fs[0].y - fs[1].y };
    }
    /* после истечения жизни старых флоатеров — снова базовый y */
    {
      const g = mkGame(); g.terrain = mkFlat();
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      const c = g.catAt(0, 0);
      g.damageCat(c, 10, 1, 'boom', 0);
      g.updateParticles(1.4); // все отжили (max 1.3)
      g.damageCat(c, 10, 1, 'boom', 0);
      const fs = dmgFloaters(g);
      out.expired = { n: fs.length, y: fs[0].y, base };
    }
    return out;
  })();
`);
t('одиночный удар — базовая позиция (c.x, c.y−36), тег = кот (регрессия)',
  s2.single.x === 500 && s2.single.y === 584 - 36 && s2.single.tagged === true);
t('два удара в одном кадре — два флоатера, второй выше на DMG_STACK_DY',
  s2.pair.n === 2 && s2.pair.dy === 14);
t('потолок стека: 8 ударов — макс. смещение DMG_STACK_MAX·DMG_STACK_DY (70 px)',
  s2.cap.n === 8 && s2.cap.topDy === s2.cap.maxDy && s2.cap.maxDy === 70);
t('другой кот — свой базовый y (чужие флоатеры не стекаются)', s2.other.same === true);
t('тихий тик яда стекается с обычным уроном (фиолетовый, dy = DMG_STACK_DY)',
  s2.quiet.dy === 14 && s2.quiet.col === '#c9a6ff');
t('безметочные флоатеры (лечение) стек не увеличивают (dy = DMG_STACK_DY)',
  s2.untagged.dy === 14);
t('после истечения жизни старых флоатеров — снова базовый y',
  s2.expired.n === 1 && s2.expired.y === s2.expired.base);

/* =====================================================================
   3. Интеграция: пачка из 4 ударов одного кадра (как дробь/осы) — столбик
   ===================================================================== */
const s3 = ev(`
  globalThis.e3 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 1000], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    /* 4 попадания в одном кадре: дробь (boom), укус яда (poison тихий),
       огнемёт (fire), тик лавы (lava) — каждый со своей причиной */
    g.damageCat(c, 7, 1, 'boom', 0);
    g.damageCat(c, 2, 1, 'poison', 0, true);
    g.damageCat(c, 7, 1, 'fire', 0);
    g.damageCat(c, 11, 1, 'lava', 0);
    const fs = dmgFloaters(g);
    const ys = fs.map(f => Math.round(f.y));
    const cols = fs.map(f => f.color);
    /* все y различны и убывают по рождению (столбик снизу вверх) */
    let distinct = true, rising = true;
    for (let i = 1; i < ys.length; i++) {
      if (ys[i] === ys[i - 1]) distinct = false;
      if (ys[i] >= ys[i - 1]) rising = false;
    }
    return { n: fs.length, distinct, rising, ys, cols, hp: c.hp };
  })();
`);
t('интеграция: 4 удара одного кадра — 4 разных y (столбик, не куча)',
  s3.n === 4 && s3.distinct === true);
t('интеграция: столбик растёт вверх (каждый следующий выше)', s3.rising === true);
t('интеграция: причины красятся по-прежнему (fire/lava — оранжевый, poison — фиолетовый)',
  s3.cols[2] === '#ffab5e' && s3.cols[3] === '#ffab5e' && s3.cols[1] === '#c9a6ff');

/* =====================================================================
   4. Смоук: update() не падает, флоатеры старятся и исчезают
   ===================================================================== */
const s4 = ev(`
  globalThis.e4 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 1000], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    for (let i = 0; i < 5; i++) g.damageCat(c, 10, 1, 'boom', 0);
    const before = g.floaters.length;
    let err = null;
    try { for (let i = 0; i < 90; i++) g.update(1 / 60); } catch (e) { err = String(e); }
    return { before, after: g.floaters.length, err };
  })();
`);
t('смоук: 90 кадров update() — без ошибок', s4.err === null, s4.err === null ? '' : '— ' + s4.err);
t('смоук: 5 флоатеров отжили и исчезли (max 1.3 с < 90 кадров = 1.5 с)',
  s4.before === 5 && s4.after === 0);

/* =====================================================================
   5. Протокол: массив кота — те же 9 полей (флоатеры по сети не едут)
   ===================================================================== */
const s5 = ev(`
  globalThis.e5 = (function () {
    const g = mkGame('host'); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 10, 1, 'boom', 0);
    g.damageCat(c, 5, 1, 'boom', 0);
    const snap = g.buildSnapshot();
    return { len: snap.c[0].length };
  })();
`);
t('протокол: массив кота снапшота — 9 полей (стек флоатеров локален)', s5.len === 9);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
