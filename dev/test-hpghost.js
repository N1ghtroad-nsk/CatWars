/* Headless-проверка «запаздывающей» полоски HP кота (идея №82 бэклога):
   белая полоска-призрак остаётся на СТАРОМ значении hp ~HP_GHOST_HOLD с,
   потом ползёт к текущему hp (HP_GHOST_SPD) — цену попадания видно как
   «до/после». Поле Cat (конвенция hurtT — по сети НЕ едет): симулятор
   ставит в damageCat, наблюдатель — из ПАДЕНИЯ hp в applySnapshot; лечение
   снапит призрак на новом значении (белого сверху нет). Проверки:
   - структура: константы и поля в game.js, тик в updateCats И updateGuest
     (обе MP-роли), установка в damageCat/milkSplash/applySnapshot,
     отрисовка в render.drawCatOverhead;
   - конструктор: новый кот — hpGhost 100, hpGhostT 0;
   - damageCat: призрак = СТАРОЕ hp, выдержка HP_GHOST_HOLD; пачка урона
     не теряет первую полосу (max старого призрака и старого hp); урон после
     проползшего призрака не понижает его ниже старого hp; dmg<=0/мёртвый —
     призрак не тронут;
   - тик: выдержка (стоит), затем ползунь HP_GHOST_SPD, кламп по hp,
     hpGhost ниже hp (после лечения) — подтягивается;
   - интеграция симулятора: updateCats тикает призрак (выдержка/ползунь);
   - лечение (молоко): призрак МГНОВЕННО на новом значении, выдержка 0;
   - наблюдатель (applySnapshot): падение hp ставит призрак (max — пачка),
     лечение снапает, повторный снапшот без изменений не трогает;
     updateGuest тикает его ползуньем;
   - отрисовка: hp 70 + призрак 100 — белая полоса ОТ конца цветного fill
     (x + w·frac, ширина w·(gfrac−frac)); призрак == hp / ниже — полосы нет;
     старый кот без поля (undefined) — как hp, без падений; регрессия
     цветной полоски;
   - протокол НЕ тронут: массив кота снапшота — те же 9 полей, buildSnapshot
     поля hpGhost не читает;
   - смоук: урон + провод + 120 кадров updateCats/updateGuest — без ошибок,
     призрак на обеих сторонах дополз до hp.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-dmgtaken.js + test-hitmarker.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const fakeCtx = new Proxy({}, {
  get(tg, p) {
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (typeof p === 'string' && !(p in tg)) return () => {};
    return tg[p];
  },
  set(tg, p, v) { tg[p] = v; return true; },
});
const fakeCanvas = { width: 1280, height: 720, getContext: () => fakeCtx, style: {} };

const ctx = vm.createContext({
  console,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx, style: {} }),
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

// ---- глушим звук (конвенция отладки) ----
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);

/* Достоверность: на HEAD без фичи метода _tickHpGhost нет — no-op заглушка,
   чтобы тест падал ПРОВЕРКАМИ (FAIL), а не крашем (прецедент
   test-crateedge.js / test-dropmarker-world.js) */
vm.runInContext(`
  if (typeof Game.prototype._tickHpGhost !== 'function') {
    Game.prototype._tickHpGhost = function () {};
  }
`, ctx);

// ---- хелперы в контексте (образец test-dmgtaken.js) ----
vm.runInContext(`
  globalThis.MILK_WI = WEAPONS.findIndex(w => w.heal);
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
  globalThis.wire = function (host, guest) {
    guest.applySnapshot(JSON.parse(JSON.stringify(host.buildSnapshot())));
  };
  /* запись fillRect drawCatOverhead: [заливка, x, y, w, h] */
  globalThis.drawOverhead = function (hp, ghost, withField) {
    const g = mkGame(); g.state = 'menu'; // маркер активного кота не рисуем — проба чище
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    const c = g.catAt(0, 0);
    c.hp = hp;
    if (withField) c.hpGhost = ghost; else delete c.hpGhost;
    const rects = [];
    let style = null;
    const rec = {
      fillRect(x, y, w, h) { rects.push({ style: style, x: x, y: y, w: w, h: h }); },
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
      ellipse() {}, fill() {}, stroke() {}, save() {}, restore() {},
      translate() {}, rotate() {}, scale() {},
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
      fillText() {}, strokeText() {}, measureText: () => ({ width: 10 }),
    };
    const proxy = new Proxy(rec, {
      get(tg, p) { if (p in tg) return tg[p]; if (typeof p === 'string') return () => {}; },
      set(tg, p, v) { if (p === 'fillStyle') style = v; tg[p] = v; return true; },
    });
    Game.prototype.drawCatOverhead.call(g, proxy, c);
    return rects;
  };
`, ctx);

const ev = (expr) => vm.runInContext(expr, ctx);

/* =====================================================================
   1. Структура (исходники)
   ===================================================================== */
const srcGame = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
const srcRender = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
t('game.js: константы HP_GHOST_HOLD/HP_GHOST_SPD',
  srcGame.includes('const HP_GHOST_HOLD = 0.4;') && srcGame.includes('const HP_GHOST_SPD = 60;'));
t('game.js: поля Cat hpGhost/hpGhostT в конструкторе',
  srcGame.includes('this.hpGhost = 100;') && srcGame.includes('this.hpGhostT = 0;'));
t('game.js: _tickHpGhost зовётся ДВАЖДЫ (updateCats + updateGuest — обе MP-роли)',
  (srcGame.match(/this\._tickHpGhost\(c, dt\);/g) || []).length === 2);
t('game.js: damageCat ставит призрак ДО списания hp',
  /c\.hpGhost = Math\.max\(c\.hpGhost, c\.hp\);\s*\n\s*c\.hpGhostT = HP_GHOST_HOLD;\s*\n\s*c\.hp -= dmg;/.test(srcGame));
t('game.js: milkSplash снапает призрак на новом значении',
  srcGame.includes('c.hpGhost = c.hp; c.hpGhostT = 0;'));
t('game.js: applySnapshot — падение hp ставит, рост снапает',
  srcGame.includes('c.hpGhost = Math.max(c.hpGhost, c.hp); c.hpGhostT = HP_GHOST_HOLD; }') &&
  srcGame.includes('else if (a[4] > c.hp) { c.hpGhost = a[4]; c.hpGhostT = 0; }'));
t('render.js: drawCatOverhead рисует полосу призрака по hpGhost',
  (() => {
    const i = srcRender.indexOf('Game.prototype.drawCatOverhead');
    const j = srcRender.indexOf('Game.prototype.drawProjectiles');
    return i >= 0 && j > i && srcRender.slice(i, j).includes('hpGhost') &&
      srcRender.slice(i, j).includes('rgba(255,255,255,0.85)');
  })());
t('протокол: buildSnapshot НЕ читает hpGhost (по сети не едёт)',
  (() => {
    const i = srcGame.indexOf('buildSnapshot(');
    return i >= 0 && !srcGame.slice(i, i + 2500).includes('hpGhost');
  })());

/* =====================================================================
   2. Конструктор
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    const c = g.catAt(0, 0);
    return { ghost: c.hpGhost, hold: c.hpGhostT };
  })();
`);
const s2 = ev('e2');
t('конструктор: новый кот — hpGhost 100, hpGhostT 0', s2.ghost === 100 && s2.hold === 0);

/* =====================================================================
   3. damageCat: установка призрака
   ===================================================================== */
ev(`
  globalThis.e3 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 30, 0, undefined, 0);                 // 100 → 70
    const first = { ghost: c.hpGhost, hold: c.hpGhostT, hp: c.hp };
    g.damageCat(c, 20, 0, undefined, 0);                 // 70 → 50 (вторая в выдержку)
    const second = { ghost: c.hpGhost, hold: c.hpGhostT, hp: c.hp };
    // призрак «прополз» до 80 (стоит ниже 100), новый урон 20 (50→30):
    // max(80, 50) = 80 — старая полоса не теряется
    c.hpGhost = 80; c.hpGhostT = 0;
    g.damageCat(c, 20, 0, undefined, 0);
    const afterSlide = { ghost: c.hpGhost, hp: c.hp };
    // нулевой урон и мёртвый кот — призрак не тронут (ранний return)
    const ghostBefore = c.hpGhost, holdBefore = c.hpGhostT;
    g.damageCat(c, 0, 0, undefined, 0);
    const zero = { ghost: c.hpGhost, hold: c.hpGhostT };
    const dead = g.catAt(1, 0);
    dead.alive = false;
    g.damageCat(dead, 30, 0, undefined, 0);
    const deadRes = { ghost: dead.hpGhost, hold: dead.hpGhostT };
    return { first, second, afterSlide, zero, deadRes, ghostBefore, holdBefore };
  })();
`);
const s3 = ev('e3');
t('damageCat: призрак = СТАРОЕ hp (100), выдержка HP_GHOST_HOLD',
  s3.first.ghost === 100 && Math.abs(s3.first.hold - 0.4) < 1e-9 && s3.first.hp === 70);
t('damageCat: пачка (вторая в выдержку) не теряет первую полосу (max)',
  s3.second.ghost === 100 && s3.second.hp === 50);
t('damageCat: урон после проползшего призрака — max(прополз, старое hp)',
  s3.afterSlide.ghost === 80 && s3.afterSlide.hp === 30);
t('damageCat: dmg<=0 — призрак и выдержка НЕ тронуты',
  s3.zero.ghost === s3.ghostBefore && s3.zero.hold === s3.holdBefore);
t('damageCat: мёртвый кот — призрак не тронут (ранний return)',
  s3.deadRes.ghost === 100 && s3.deadRes.hold === 0);

/* =====================================================================
   4. Тик призрака: выдержка → ползунь → кламп
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 40, 0, undefined, 0);                 // hp 60, призрак 100
    // выдержка: за HP_GHOST_HOLD призрак стоит (25 тиков — с запасом на FP-хвост)
    for (let i = 0; i < 25; i++) g._tickHpGhost(c, 1 / 60);
    const held = c.hpGhost;
    // ползунь: 0.5 с × 60 hp/с = 30
    for (let i = 0; i < 30; i++) g._tickHpGhost(c, 1 / 60);  // 0.5 с
    const slid = c.hpGhost;
    // кламп по hp: ещё секунда — призрак == hp
    for (let i = 0; i < 60; i++) g._tickHpGhost(c, 1 / 60);
    const clamped = { ghost: c.hpGhost, hold: c.hpGhostT, hp: c.hp };
    // призрак НИЖЕ hp (искусственно — после лечения без снапа): подтягивается
    c.hpGhost = c.hp - 10; c.hpGhostT = 5;
    g._tickHpGhost(c, 1 / 60);
    const snapped = { ghost: c.hpGhost, hold: c.hpGhostT, hp: c.hp };
    return { held, slid, clamped, snapped };
  })();
`);
const s4 = ev('e4');
t('тик: за выдержку HP_GHOST_HOLD призрак стоит на старом значении', s4.held === 100);
t('тик: после выдержки ползёт со скоростью HP_GHOST_SPD (0.5 с → −30)',
  Math.abs(s4.slid - 70) < 1e-6, 'slid=' + s4.slid);
t('тик: кламп по hp (призрак == hp, выдержка 0)',
  s4.clamped.ghost === s4.clamped.hp && s4.clamped.hold === 0);
t('тик: призрак ниже hp (после лечения) — подтягивается к hp',
  s4.snapped.ghost === s4.snapped.hp && s4.snapped.hold === 0);

/* =====================================================================
   5. Интеграция симулятора: updateCats тикает призрак
   ===================================================================== */
ev(`
  globalThis.e5 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 40, 0, undefined, 0);                 // hp 60, призрак 100
    for (let i = 0; i < 25; i++) g.updateCats(1 / 60);   // выдержка — 0.4 с (+FP-хвост)
    const held = c.hpGhost;
    for (let i = 0; i < 30; i++) g.updateCats(1 / 60);   // ползунь — 0.5 с
    const slid = c.hpGhost;
    return { held, slid, hp: c.hp };
  })();
`);
const s5 = ev('e5');
t('updateCats (симулятор): за выдержку призрак стоит', s5.held === 100);
t('updateCats (симулятор): после выдержки ползёт к hp', Math.abs(s5.slid - 70) < 1e-6,
  'slid=' + s5.slid);

/* =====================================================================
   6. Лечение (молоко): призрак МГНОВЕННО на новом значении
   ===================================================================== */
ev(`
  globalThis.e6 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 40, 0, undefined, 0);                 // hp 60, призрак 100
    const before = { hp: c.hp, ghost: c.hpGhost };
    g.milkSplash(c.x, c.y, WEAPONS[MILK_WI]);            // +heal (30)
    return { before, after: { hp: c.hp, ghost: c.hpGhost, hold: c.hpGhostT } };
  })();
`);
const s6 = ev('e6');
t('лечение (молоко): hp вырос, призрак МГНОВЕННО на новом hp, выдержка 0',
  s6.after.hp > s6.before.hp && s6.after.ghost === s6.after.hp && s6.after.hold === 0);

/* =====================================================================
   7. Наблюдатель (applySnapshot + updateGuest)
   ===================================================================== */
ev(`
  globalThis.e7 = (function () {
    const host = mkGame('host'); host.terrain = mkFlat();
    mkRoster(host, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const guest = mkGame('guest'); guest.terrain = mkFlat();
    mkRoster(guest, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const gc = guest.catAt(0, 0);
    host.damageCat(host.catAt(0, 0), 30, 0, undefined, 0);  // 100 → 70
    wire(host, guest);
    const d1 = { ghost: gc.hpGhost, hold: gc.hpGhostT, hp: gc.hp };
    host.damageCat(host.catAt(0, 0), 20, 0, undefined, 0);  // 70 → 50 (пачка)
    wire(host, guest);
    const d2 = { ghost: gc.hpGhost, hold: gc.hpGhostT, hp: gc.hp };
    // повторный снапшот БЕЗ изменений — призрак не тронут
    const gBefore = gc.hpGhost, hBefore = gc.hpGhostT;
    wire(host, guest);
    const same = { ghost: gc.hpGhost, hold: gc.hpGhostT };
    // лечение на хосте — у наблюдателя призрак снапается
    host.milkSplash(host.catAt(0, 0).x, host.catAt(0, 0).y, WEAPONS[MILK_WI]);
    wire(host, guest);
    const healed = { ghost: gc.hpGhost, hold: gc.hpGhostT, hp: gc.hp };
    // updateGuest тикает ползунь наблюдателя
    host.damageCat(host.catAt(0, 0), 40, 0, undefined, 0);  // hp −40
    wire(host, guest);
    const hitGhost = gc.hpGhost, hitHold = gc.hpGhostT;
    for (let i = 0; i < 90; i++) guest.updateGuest(1 / 60); // 1.5 с — выдержка+ползунь
    const slid = gc.hpGhost;
    return { d1, d2, same, gBefore, hBefore, healed, hitGhost, hitHold, slid, hp: gc.hp };
  })();
`);
const s7 = ev('e7');
t('наблюдатель: падение hp 100→70 ставит призрак 100 + выдержку',
  s7.d1.ghost === 100 && s7.d1.hold > 0 && s7.d1.hp === 70);
t('наблюдатель: пачка (второе падение) — призрак остаётся 100 (max)',
  s7.d2.ghost === 100 && s7.d2.hp === 50);
t('наблюдатель: повторный снапшот без изменений призрак НЕ трогает',
  s7.same.ghost === s7.gBefore && s7.same.hold === s7.hBefore);
t('наблюдатель: лечение снапает призрак на новом hp (белого сверху нет)',
  s7.healed.ghost === s7.healed.hp && s7.healed.hold === 0);
t('наблюдатель: updateGuest тикает ползунь к текущему hp',
  s7.hitGhost > s7.hp && Math.abs(s7.slid - s7.hp) < 1e-6 && s7.hitHold > 0,
  'slid=' + s7.slid + ' hp=' + s7.hp);

/* =====================================================================
   8. Отрисовка (drawCatOverhead): белая полоса «до/после»
   ===================================================================== */
const W = 34, H = 5;
const WHITE = 'rgba(255,255,255,0.85)';
// A: hp 70, призрак 100 — зелёный fill 0.7·w + БЕЛАЯ полоса от x+0.7w шириной 0.3w
const rA = ev(`drawOverhead(70, 100, true)`);
const whiteA = rA.filter(r => r.style === WHITE);
t('отрисовка: hp 70 + призрак 100 — белая полоса ОТ конца цветного fill',
  whiteA.length === 1 &&
  Math.abs(whiteA[0].x - (500 - W / 2 + W * 0.7)) < 1e-9 &&
  Math.abs(whiteA[0].w - W * 0.3) < 1e-9 &&
  whiteA[0].y === 584 - 32 && whiteA[0].h === H,
  JSON.stringify(whiteA));
// B: призрак прополз (hp 60, призрак 75) — полоса уже́
const rB = ev(`drawOverhead(60, 75, true)`);
const whiteB = rB.filter(r => r.style === WHITE);
t('отрисовка: проползший призрак — полоса соответствует разнице (0.15·w)',
  whiteB.length === 1 && Math.abs(whiteB[0].w - W * 0.15) < 1e-9);
// C: контроль — призрак == hp: белой полосы НЕТ
const rC = ev(`drawOverhead(70, 70, true)`);
t('отрисовка: призрак == hp — белой полосы нет (контроль)',
  rC.filter(r => r.style === WHITE).length === 0);
// D: лечение (призрак ниже hp) — полосы нет
const rD = ev(`drawOverhead(80, 50, true)`);
t('отрисовка: призрак ниже hp (после лечения) — белой полосы нет',
  rD.filter(r => r.style === WHITE).length === 0);
// E: старый кот БЕЗ поля hpGhost (undefined) — как hp, без падений
let errE = null, rE = null;
try { rE = ev(`drawOverhead(70, 0, false)`); } catch (e) { errE = String(e); }
t('отрисовка: кот без поля hpGhost — без падений, полосы нет',
  errE === null && rE !== null && rE.filter(r => r.style === WHITE).length === 0, errE || '');
// F: регрессия цветной полоски: hp 70 — зелёный fill шириной 0.7·w на месте
const greenA = rA.filter(r => r.style === '#6fdc6f');
t('отрисовка: регрессия — цветная полоска hp на месте (0.7·w, зелёная)',
  greenA.length === 1 && Math.abs(greenA[0].w - W * 0.7) < 1e-9);

/* =====================================================================
   9. Протокол: массив кота — те же 9 полей
   ===================================================================== */
ev(`
  globalThis.e9 = (function () {
    const g = mkGame('host'); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    g.damageCat(g.catAt(0, 0), 10, 1, undefined, 0);
    const snap = g.buildSnapshot();
    return { len: snap.c[0].length };
  })();
`);
const s9 = ev('e9');
t('протокол: массив кота снапшота — 9 полей (hpGhost по сети НЕ едет)', s9.len === 9);

/* =====================================================================
   10. Смоук: урон + провод + 120 кадров — призрак дополз на обеих сторонах
   ===================================================================== */
ev(`
  globalThis.e10 = (function () {
    const host = mkGame('host'); host.terrain = mkFlat();
    const guest = mkGame('guest'); guest.terrain = mkFlat();
    const roster = [[0, 0, 500, 584, 100], [0, 1, 700, 584, 100], [1, 0, 3200, 584, 100], [1, 1, 3400, 584, 100]];
    mkRoster(host, roster); mkRoster(guest, roster);
    let err = null;
    try {
      host.damageCat(host.catAt(1, 0), 45, 0, undefined, 0);
      host.damageCat(host.catAt(0, 0), 12, 1, 'poison', 0, true);
      wire(host, guest);
      for (let f = 0; f < 120; f++) { host.updateCats(1 / 60); guest.updateGuest(1 / 60); }
      wire(host, guest);
    } catch (e) { err = String(e); }
    const hc = host.catAt(1, 0), gcst = guest.catAt(1, 0);
    return {
      err,
      hostDone: Math.abs(hc.hpGhost - hc.hp) < 1e-6,
      guestDone: Math.abs(gcst.hpGhost - gcst.hp) < 1e-6,
      hpEq: hc.hp === gcst.hp && hc.alive === gcst.alive,
    };
  })();
`);
const s10 = ev('e10');
t('смоук: 120 кадров updateCats/updateGuest + провод — без ошибок', s10.err === null, s10.err || '');
t('смоук: призрак дополз до hp на обеих сторонах', s10.hostDone && s10.guestDone);
t('смоук: hp/alive сторон равны (протокол не тронут — расхождений нет)', s10.hpEq === true);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
